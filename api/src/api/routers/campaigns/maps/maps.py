from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import MISSING, ConfigDict, JsonValue, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from api.config import settings
from api.database import get_db
from api.models import CampaignMember, Map
from api.routers._openapi import CONFLICT, FORBIDDEN, INVALID_IMAGE, NOT_FOUND, UNAUTHENTICATED
from api.routers.campaigns.dependencies import require_campaign_member
from api.routers.common.campaign_entity import (
    CampaignEntityCreateModel,
    CampaignEntityPatchModel,
    CampaignEntityResponse,
)
from api.routers.common.map_pin import MapPinResponse, map_pin_response
from api.services import map_pins as map_pin_service
from api.services import maps as map_service
from api.services.common import audience as audience_service
from api.services.common.audience import AudienceValidationError
from api.services.maps import MapSlugConflictError
from api.storage import ALLOWED_IMAGE_CONTENT_TYPES, ImageStorage, get_image_storage

router = APIRouter(prefix="/maps", tags=["Maps"])

_NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
_MAP_EXAMPLE: dict[str, JsonValue] = {
    "id": "a4c2b1d0-e3f5-4789-abcd-ef0123456789",
    "slug": "whisperwood-region",
    "name": "Whisperwood Region",
    "description": "A map of the Whisperwood and surrounding settlements.",
    "restricted": False,
    "tags": ["region", "forest"],
    "audience_user_ids": [],
    "image_url": "/media/6b1f0c2d-2c8f-4d3a-8a1e-1a2b3c4d5e6f.png",
    "created_at": "2024-01-15T10:00:00Z",
    "updated_at": "2024-01-15T10:00:00Z",
}


class MapResponse(CampaignEntityResponse):
    model_config = ConfigDict(json_schema_extra={"example": _MAP_EXAMPLE})

    name: str
    description: str | None
    image_url: str | None


class MapDetailResponse(MapResponse):
    """A map with pins filtered by the requester's location visibility."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                **_MAP_EXAMPLE,
                "pins": [
                    {
                        "id": "b5d3c2e1-f406-489a-bcde-f01234567890",
                        "x": 0.25,
                        "y": 0.75,
                        "label": "Meet here",
                        "color": "#a83232",
                        "icon": "castle",
                        "location": {"slug": "moonlit-tavern", "name": "Moonlit Tavern"},
                        "created_at": "2024-01-15T10:00:00Z",
                        "updated_at": "2024-01-15T10:00:00Z",
                    }
                ],
            }
        }
    )

    pins: list[MapPinResponse]


class CreateMapRequest(CampaignEntityCreateModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "slug": "whisperwood-region",
                "name": "Whisperwood Region",
                "description": "A map of the Whisperwood and surrounding settlements.",
                "tags": ["region", "forest"],
                "audience_user_ids": [],
            }
        }
    )

    name: _NonEmptyStr
    description: str | None = None


class PatchMapRequest(CampaignEntityPatchModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "name": "Whisperwood Region, Updated",
                "description": "Updated with the northern trail.",
                "tags": ["region", "forest"],
                "audience_user_ids": [],
            }
        }
    )

    name: _NonEmptyStr | MISSING = MISSING
    description: str | MISSING | None = MISSING


def _to_response(campaign_map: Map, image_storage: ImageStorage) -> MapResponse:
    return MapResponse(
        id=campaign_map.id,
        slug=campaign_map.slug,
        name=campaign_map.name,
        description=campaign_map.description,
        restricted=campaign_map.restricted,
        audience_user_ids=campaign_map.audience_user_ids,
        tags=campaign_map.tags,
        image_url=image_storage.url_for(campaign_map.image_key) if campaign_map.image_key else None,
        created_at=campaign_map.created_at,
        updated_at=campaign_map.updated_at,
    )


@router.get("", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def list_maps(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
    image_storage: Annotated[ImageStorage, Depends(get_image_storage)],
) -> list[MapResponse]:
    maps = await map_service.list_maps(database_session, member.campaign_id, member)
    return [_to_response(campaign_map, image_storage) for campaign_map in maps]


@router.post("", status_code=201, responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | CONFLICT)
async def create_map(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    body: CreateMapRequest,
    database_session: Annotated[AsyncSession, Depends(get_db)],
    image_storage: Annotated[ImageStorage, Depends(get_image_storage)],
) -> MapResponse:
    try:
        audience_user_ids = await audience_service.prepare_create_audience(
            database_session, member, restricted=body.restricted, audience_user_ids=body.audience_user_ids
        )
        campaign_map = await map_service.create_map(
            database_session,
            campaign_id=member.campaign_id,
            slug=body.slug,
            name=body.name,
            description=body.description,
            restricted=body.restricted,
            audience_user_ids=audience_user_ids,
            tags=body.tags,
        )
    except AudienceValidationError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    except MapSlugConflictError:
        raise HTTPException(
            status_code=409,
            detail="A map with that slug already exists in this campaign",
        ) from None
    return _to_response(campaign_map, image_storage)


@router.get("/{map_slug}", summary="Get a map with visible pins", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def get_map(
    map_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
    image_storage: Annotated[ImageStorage, Depends(get_image_storage)],
) -> MapDetailResponse:
    """Return a visible map and its pins, omitting pins linked to locations hidden from the requester."""
    campaign_map = await map_service.get_map_by_slug(database_session, member.campaign_id, map_slug, member)
    if campaign_map is None:
        raise HTTPException(status_code=404, detail="Map not found")
    pins = await map_pin_service.list_map_pins(database_session, campaign_map.id, member)
    return MapDetailResponse(
        **_to_response(campaign_map, image_storage).model_dump(), pins=[map_pin_response(pin) for pin in pins]
    )


@router.patch("/{map_slug}", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def patch_map(
    map_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    body: PatchMapRequest,
    database_session: Annotated[AsyncSession, Depends(get_db)],
    image_storage: Annotated[ImageStorage, Depends(get_image_storage)],
) -> MapResponse:
    campaign_map = await map_service.get_map_by_slug(
        database_session, member.campaign_id, map_slug, member, for_update=True
    )
    if campaign_map is None:
        raise HTTPException(status_code=404, detail="Map not found")
    try:
        audience_user_ids = await audience_service.prepare_patch_audience(
            database_session,
            member,
            restricted=body.restricted,
            audience_user_ids=body.audience_user_ids,
            current_restricted=campaign_map.restricted,
            current_audience_user_ids=campaign_map.audience_user_ids,
        )
        updated = await map_service.update_map(
            database_session,
            campaign_map,
            name=body.name,
            description=body.description,
            restricted=body.restricted,
            audience_user_ids=audience_user_ids,
            tags=body.tags,
        )
    except AudienceValidationError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return _to_response(updated, image_storage)


@router.delete("/{map_slug}", status_code=204, responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def delete_map(
    map_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
    image_storage: Annotated[ImageStorage, Depends(get_image_storage)],
) -> None:
    campaign_map = await map_service.get_map_by_slug(
        database_session, member.campaign_id, map_slug, member, for_update=True
    )
    if campaign_map is None:
        raise HTTPException(status_code=404, detail="Map not found")
    await map_service.delete_map(database_session, campaign_map, image_storage)


@router.put("/{map_slug}/image", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | INVALID_IMAGE)
async def upload_map_image(
    map_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
    image_storage: Annotated[ImageStorage, Depends(get_image_storage)],
    file: Annotated[UploadFile, File()],
) -> MapResponse:
    campaign_map = await map_service.get_map_by_slug(
        database_session, member.campaign_id, map_slug, member, for_update=True
    )
    if campaign_map is None:
        raise HTTPException(status_code=404, detail="Map not found")
    if file.content_type not in ALLOWED_IMAGE_CONTENT_TYPES:
        raise HTTPException(status_code=400, detail="Unsupported image type")
    content = await file.read(settings.map_image_max_size_bytes + 1)
    if len(content) > settings.map_image_max_size_bytes:
        raise HTTPException(status_code=400, detail="Image exceeds maximum size")
    new_image_key = await image_storage.save(content, file.content_type)
    try:
        updated = await map_service.set_map_image(database_session, campaign_map, new_image_key, image_storage)
    except Exception:
        await image_storage.delete(new_image_key)
        raise
    return _to_response(updated, image_storage)


@router.delete("/{map_slug}/image", status_code=204, responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def delete_map_image(
    map_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
    image_storage: Annotated[ImageStorage, Depends(get_image_storage)],
) -> None:
    campaign_map = await map_service.get_map_by_slug(
        database_session, member.campaign_id, map_slug, member, for_update=True
    )
    if campaign_map is None:
        raise HTTPException(status_code=404, detail="Map not found")
    await map_service.clear_map_image(database_session, campaign_map, image_storage)

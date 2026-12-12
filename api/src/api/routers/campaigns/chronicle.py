import uuid
from datetime import datetime
from typing import Annotated, cast

from fastapi import APIRouter, Depends, HTTPException
from pydantic import MISSING, AwareDatetime, BaseModel, ConfigDict, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from api.auth import get_current_user
from api.database import get_db
from api.models import CampaignMember, ChronicleEntry, User
from api.routers._openapi import (
    CONFLICT,
    FORBIDDEN,
    INVALID_AUDIENCE_OR_IN_WORLD_DATE,
    NOT_FOUND,
    UNAUTHENTICATED,
)
from api.routers.campaigns.dependencies import require_campaign_member
from api.routers.common.campaign_entity import (
    CampaignEntityCreateModel,
    CampaignEntityPatchModel,
    CampaignEntityResponse,
)
from api.services import chronicle as chronicle_service
from api.services.chronicle import EntrySlugConflictError, InvalidInWorldDateError
from api.services.common import audience as audience_service
from api.services.common.audience import AudienceValidationError
from api.services.common.in_world_date import InWorldDate, build_in_world_date

router = APIRouter(prefix="/chronicle/entries", tags=["Chronicle"])

_NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class AuthorResponse(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                "display_name": "The Dungeon Master",
            }
        }
    )

    id: uuid.UUID
    display_name: str


class ChronicleEntryResponse(CampaignEntityResponse):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "a4c2b1d0-e3f5-4789-abcd-ef0123456789",
                "slug": "the-fall-of-blackspire",
                "title": "The Fall of Blackspire",
                "occurred_at": "2024-01-15T19:00:00Z",
                "in_world_date": {"start_day": 12345, "end_day": 12347},
                "body": "The party stormed the keep at dusk.",
                "restricted": False,
                "tags": ["battle", "turning-point"],
                "audience_user_ids": [],
                "created_at": "2024-01-16T02:30:00Z",
                "updated_at": "2024-01-16T02:30:00Z",
            }
        }
    )

    title: str
    occurred_at: datetime
    body: str | None
    in_world_date: InWorldDate | None


class ChronicleEntryDetailResponse(ChronicleEntryResponse):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "a4c2b1d0-e3f5-4789-abcd-ef0123456789",
                "slug": "the-fall-of-blackspire",
                "title": "The Fall of Blackspire",
                "occurred_at": "2024-01-15T19:00:00Z",
                "in_world_date": {"start_day": 12345, "end_day": 12347},
                "body": "The party stormed the keep at dusk.",
                "restricted": False,
                "tags": ["battle", "turning-point"],
                "audience_user_ids": [],
                "created_at": "2024-01-16T02:30:00Z",
                "updated_at": "2024-01-16T02:30:00Z",
                "author": {
                    "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                    "display_name": "The Dungeon Master",
                },
            }
        }
    )

    author: AuthorResponse | None


class CreateChronicleEntryRequest(CampaignEntityCreateModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "slug": "the-fall-of-blackspire",
                "title": "The Fall of Blackspire",
                "occurred_at": "2024-01-15T19:00:00Z",
                "in_world_date": {"start_day": 12345, "end_day": 12347},
                "advance_current_date": True,
                "body": "The party stormed the keep at dusk.",
                "tags": ["battle", "victory"],
                "audience_user_ids": [],
            }
        }
    )

    title: _NonEmptyStr
    occurred_at: AwareDatetime
    body: str | None = None
    in_world_date: InWorldDate | None = None
    advance_current_date: bool = False


class PatchChronicleEntryRequest(CampaignEntityPatchModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "title": "The Fall of Blackspire, Revised",
                "in_world_date": {"start_day": 12345, "end_day": 12348},
                "advance_current_date": True,
                "body": "Updated write-up.",
                "tags": ["battle", "turning-point"],
                "audience_user_ids": [],
            }
        }
    )

    title: _NonEmptyStr | MISSING = MISSING
    occurred_at: AwareDatetime | MISSING = MISSING
    body: str | MISSING | None = MISSING
    in_world_date: InWorldDate | MISSING | None = MISSING
    advance_current_date: bool = False


def _to_response(entry: ChronicleEntry) -> ChronicleEntryResponse:
    return ChronicleEntryResponse(
        id=entry.id,
        slug=entry.slug,
        title=entry.title,
        occurred_at=entry.occurred_at,
        body=entry.body,
        in_world_date=build_in_world_date(entry.in_world_start_day, entry.in_world_end_day),
        restricted=entry.restricted,
        audience_user_ids=entry.audience_user_ids,
        tags=entry.tags,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
    )


def _to_detail_response(entry: ChronicleEntry) -> ChronicleEntryDetailResponse:
    author = None
    if entry.author is not None:
        # display_name is guaranteed non-null once a user can join a campaign (onboarding requires it).
        author = AuthorResponse(id=entry.author.id, display_name=cast(str, entry.author.display_name))
    return ChronicleEntryDetailResponse(
        id=entry.id,
        slug=entry.slug,
        title=entry.title,
        occurred_at=entry.occurred_at,
        body=entry.body,
        in_world_date=build_in_world_date(entry.in_world_start_day, entry.in_world_end_day),
        restricted=entry.restricted,
        audience_user_ids=entry.audience_user_ids,
        tags=entry.tags,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
        author=author,
    )


@router.get("", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def list_chronicle_entries(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ChronicleEntryResponse]:
    entries = await chronicle_service.list_entries(db, member.campaign_id, member)
    return [_to_response(entry) for entry in entries]


@router.post(
    "",
    status_code=201,
    responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | CONFLICT | INVALID_AUDIENCE_OR_IN_WORLD_DATE,
)
async def create_chronicle_entry(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    user: Annotated[User, Depends(get_current_user)],
    body: CreateChronicleEntryRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ChronicleEntryResponse:
    try:
        audience_user_ids = await audience_service.prepare_create_audience(
            db, member, restricted=body.restricted, audience_user_ids=body.audience_user_ids
        )
        entry = await chronicle_service.create_entry(
            db,
            campaign_id=member.campaign_id,
            slug=body.slug,
            title=body.title,
            occurred_at=body.occurred_at,
            body=body.body,
            author_id=user.id,
            restricted=body.restricted,
            audience_user_ids=audience_user_ids,
            tags=body.tags,
            in_world_date=body.in_world_date,
            advance_current_date=body.advance_current_date,
        )
    except AudienceValidationError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    except EntrySlugConflictError:
        raise HTTPException(
            status_code=409, detail="A chronicle entry with that slug already exists in this campaign"
        ) from None
    except InvalidInWorldDateError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return _to_response(entry)


@router.get("/{entry_slug}", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def get_chronicle_entry(
    entry_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ChronicleEntryDetailResponse:
    entry = await chronicle_service.get_entry_by_slug(db, member.campaign_id, entry_slug, member)
    if entry is None:
        raise HTTPException(status_code=404, detail="Chronicle entry not found")
    return _to_detail_response(entry)


@router.patch(
    "/{entry_slug}",
    responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | INVALID_AUDIENCE_OR_IN_WORLD_DATE,
)
async def patch_chronicle_entry(
    entry_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    body: PatchChronicleEntryRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ChronicleEntryResponse:
    entry = await chronicle_service.get_entry_by_slug(db, member.campaign_id, entry_slug, member, for_update=True)
    if entry is None:
        raise HTTPException(status_code=404, detail="Chronicle entry not found")
    try:
        audience_user_ids = await audience_service.prepare_patch_audience(
            db,
            member,
            restricted=body.restricted,
            audience_user_ids=body.audience_user_ids,
            current_restricted=entry.restricted,
            current_audience_user_ids=entry.audience_user_ids,
        )
        updated = await chronicle_service.update_entry(
            db,
            entry,
            title=body.title,
            occurred_at=body.occurred_at,
            body=body.body,
            restricted=body.restricted,
            audience_user_ids=audience_user_ids,
            tags=body.tags,
            in_world_date=body.in_world_date,
            advance_current_date=body.advance_current_date,
        )
    except (InvalidInWorldDateError, AudienceValidationError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return _to_response(updated)


@router.delete("/{entry_slug}", status_code=204, responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def delete_chronicle_entry(
    entry_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    entry = await chronicle_service.get_entry_by_slug(db, member.campaign_id, entry_slug, member, for_update=True)
    if entry is None:
        raise HTTPException(status_code=404, detail="Chronicle entry not found")
    await chronicle_service.delete_entry(db, entry)

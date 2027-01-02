import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import MISSING, BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from api.database import get_db
from api.models import CampaignMember, Map
from api.routers._openapi import FORBIDDEN, NOT_FOUND, UNAUTHENTICATED
from api.routers.campaigns.dependencies import require_campaign_member
from api.routers.campaigns.maps.dependencies import require_visible_map
from api.routers.common.map_pin import MapPinResponse, map_pin_response
from api.services import map_pins as map_pin_service
from api.services.map_pins import MapPinLocationError

router = APIRouter(prefix="/{map_slug}/pins")

_Coordinate = Annotated[float, Field(ge=0, le=1, description="Fraction of the image dimension, from 0 to 1 inclusive")]
_Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$", to_lower=True)]
_Icon = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=64)]
_COLOR_DESCRIPTION = "Six-digit hex color (either letter case accepted), stored lowercase; null uses the theme default"
_ICON_DESCRIPTION = (
    "Lowercase kebab-case icon name, at most 64 characters; null uses the plain dot. "
    "Unknown names are accepted; the frontend falls back to the dot."
)
_PIN_ERRORS = UNAUTHENTICATED | FORBIDDEN | NOT_FOUND
_INVALID_LOCATION = {400: {"description": "The linked location is outside this campaign, missing, or hidden"}}


class CreateMapPinRequest(BaseModel):
    """Place a pin on a visible map, optionally linking a visible campaign location."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "x": 0.25,
                "y": 0.75,
                "label": "Meet here",
                "location_id": None,
                "color": "#a83232",
                "icon": "castle",
            }
        }
    )

    x: _Coordinate
    y: _Coordinate
    label: str | None = None
    location_id: uuid.UUID | None = None
    color: _Color | None = Field(default=None, description=_COLOR_DESCRIPTION)
    icon: _Icon | None = Field(default=None, description=_ICON_DESCRIPTION)


class PatchMapPinRequest(BaseModel):
    """Update supplied fields only; null clears the label, color, or icon, or unlinks the location."""

    model_config = ConfigDict(
        json_schema_extra={"example": {"x": 0.5, "location_id": None, "color": "#a83232", "icon": None}}
    )

    x: _Coordinate | MISSING = MISSING
    y: _Coordinate | MISSING = MISSING
    label: str | MISSING | None = MISSING
    location_id: uuid.UUID | MISSING | None = MISSING
    color: _Color | MISSING | None = Field(
        default=MISSING, description=_COLOR_DESCRIPTION + "; omitted leaves unchanged"
    )
    icon: _Icon | MISSING | None = Field(default=MISSING, description=_ICON_DESCRIPTION + " Omitted leaves unchanged.")


@router.get("", summary="List map pins", responses=_PIN_ERRORS)
async def list_map_pins(
    campaign_map: Annotated[Map, Depends(require_visible_map)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> list[MapPinResponse]:
    """List pins on a visible map, omitting pins linked to locations hidden from the requester."""
    pins = await map_pin_service.list_map_pins(database_session, campaign_map.id, member)
    return [map_pin_response(pin) for pin in pins]


@router.post("", status_code=201, summary="Create a map pin", responses=_PIN_ERRORS | _INVALID_LOCATION)
async def create_map_pin(
    body: CreateMapPinRequest,
    campaign_map: Annotated[Map, Depends(require_visible_map)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> MapPinResponse:
    """Any campaign member who can see the map may create pins. Linked locations must be visible in this campaign."""
    try:
        pin = await map_pin_service.create_map_pin(
            database_session,
            campaign_map,
            member,
            x=body.x,
            y=body.y,
            label=body.label,
            location_id=body.location_id,
            color=body.color,
            icon=body.icon,
        )
    except MapPinLocationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    return map_pin_response(pin)


@router.patch("/{pin_id}", summary="Update a map pin", responses=_PIN_ERRORS | _INVALID_LOCATION)
async def patch_map_pin(
    pin_id: uuid.UUID,
    body: PatchMapPinRequest,
    campaign_map: Annotated[Map, Depends(require_visible_map)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> MapPinResponse:
    """Update a visible pin as a campaign member. Hidden linked locations make the pin unavailable (404)."""
    pin = await map_pin_service.get_map_pin(database_session, campaign_map.id, pin_id, member)
    if pin is None:
        raise HTTPException(status_code=404, detail="Map pin not found")
    try:
        updated = await map_pin_service.update_map_pin(
            database_session,
            campaign_map,
            pin,
            member,
            x=body.x,
            y=body.y,
            label=body.label,
            location_id=body.location_id,
            color=body.color,
            icon=body.icon,
        )
    except MapPinLocationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    return map_pin_response(updated)


@router.delete("/{pin_id}", status_code=204, summary="Delete a map pin", responses=_PIN_ERRORS)
async def delete_map_pin(
    pin_id: uuid.UUID,
    campaign_map: Annotated[Map, Depends(require_visible_map)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Delete a visible pin as a campaign member. A missing or hidden map or pin returns 404."""
    pin = await map_pin_service.get_map_pin(database_session, campaign_map.id, pin_id, member)
    if pin is None:
        raise HTTPException(status_code=404, detail="Map pin not found")
    await map_pin_service.delete_map_pin(database_session, pin)

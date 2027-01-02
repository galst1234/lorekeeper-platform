import uuid

from pydantic_core import MISSING
from sqlalchemy import Select, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from api.models import CampaignMember, Location, Map, MapPin
from api.services.common.visibility import apply_visibility_filter


class MapPinLocationError(Exception):
    pass


def _visible_pins(map_id: uuid.UUID, requester: CampaignMember) -> Select[MapPin]:
    visible_locations = apply_visibility_filter(select(Location.id), Location, requester)
    return (
        select(MapPin)
        .where(MapPin.map_id == map_id, or_(MapPin.location_id.is_(None), MapPin.location_id.in_(visible_locations)))
        .options(selectinload(MapPin.location))
        .execution_options(populate_existing=True)
    )


async def list_map_pins(database_session: AsyncSession, map_id: uuid.UUID, requester: CampaignMember) -> list[MapPin]:
    query = _visible_pins(map_id, requester).order_by(MapPin.created_at, MapPin.id)
    return list(await database_session.scalars(query))


async def get_map_pin(
    database_session: AsyncSession, map_id: uuid.UUID, pin_id: uuid.UUID, requester: CampaignMember
) -> MapPin | None:
    return await database_session.scalar(_visible_pins(map_id, requester).where(MapPin.id == pin_id))


async def _validate_location(
    database_session: AsyncSession, campaign_id: uuid.UUID, location_id: uuid.UUID | None, requester: CampaignMember
) -> None:
    if location_id is None:
        return
    query = select(Location.id).where(Location.id == location_id, Location.campaign_id == campaign_id)
    if await database_session.scalar(apply_visibility_filter(query, Location, requester)) is None:
        raise MapPinLocationError("Location must belong to this campaign and be visible to you")


async def create_map_pin(
    database_session: AsyncSession,
    campaign_map: Map,
    requester: CampaignMember,
    *,
    x: float,
    y: float,
    label: str | None = None,
    location_id: uuid.UUID | None = None,
    color: str | None = None,
    icon: str | None = None,
) -> MapPin:
    await _validate_location(database_session, campaign_map.campaign_id, location_id, requester)
    pin = MapPin(map_id=campaign_map.id, x=x, y=y, label=label, location_id=location_id, color=color, icon=icon)
    database_session.add(pin)
    await database_session.commit()
    await database_session.refresh(pin)
    await database_session.refresh(pin, attribute_names=["location"])
    return pin


async def update_map_pin(
    database_session: AsyncSession,
    campaign_map: Map,
    pin: MapPin,
    requester: CampaignMember,
    *,
    x: float | MISSING = MISSING,
    y: float | MISSING = MISSING,
    label: str | MISSING | None = MISSING,
    location_id: uuid.UUID | MISSING | None = MISSING,
    color: str | MISSING | None = MISSING,
    icon: str | MISSING | None = MISSING,
) -> MapPin:
    if location_id is not MISSING:
        await _validate_location(database_session, campaign_map.campaign_id, location_id, requester)
        pin.location_id = location_id
    if x is not MISSING:
        pin.x = x
    if y is not MISSING:
        pin.y = y
    if label is not MISSING:
        pin.label = label
    if color is not MISSING:
        pin.color = color
    if icon is not MISSING:
        pin.icon = icon
    await database_session.commit()
    await database_session.refresh(pin)
    await database_session.refresh(pin, attribute_names=["location"])
    return pin


async def delete_map_pin(database_session: AsyncSession, pin: MapPin) -> None:
    await database_session.delete(pin)
    await database_session.commit()

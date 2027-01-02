import uuid
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignMember, Map, MapPin, MemberRole
from api.services import map_pins as map_pin_service
from api.services import maps as map_service
from api.services.map_pins import MapPinLocationError
from api.storage import LocalDiskStorage
from tests.helpers import build_member, make_campaign, make_location, make_map, make_map_pin, make_user


@pytest.fixture
async def pin_context(db: AsyncSession) -> tuple[Map, CampaignMember]:
    owner = await make_user(db, supertokens_user_id="pins-owner", email="pins-owner@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    campaign_map = await make_map(db, campaign_id=campaign.id)
    return campaign_map, build_member(campaign_id=campaign.id, user_id=owner.id)


async def test_pin_crud(db: AsyncSession, pin_context: tuple[Map, CampaignMember]) -> None:
    campaign_map, member = pin_context
    location = await make_location(db, campaign_id=campaign_map.campaign_id)
    pin = await map_pin_service.create_map_pin(
        db, campaign_map, member, x=0, y=1, label="Meet here", location_id=location.id
    )
    assert pin.location == location
    assert (pin.x, pin.y, pin.label) == (0, 1, "Meet here")
    assert await map_pin_service.list_map_pins(db, campaign_map.id, member) == [pin]
    assert await map_pin_service.get_map_pin(db, campaign_map.id, pin.id, member) == pin
    assert await map_pin_service.get_map_pin(db, uuid.uuid4(), pin.id, member) is None

    updated = await map_pin_service.update_map_pin(db, campaign_map, pin, member, x=1, label=None, location_id=None)
    await db.refresh(updated)
    assert (updated.x, updated.y, updated.label, updated.location_id) == (1, 1, None, None)
    assert (await map_pin_service.list_map_pins(db, campaign_map.id, member))[0].location is None

    await map_pin_service.delete_map_pin(db, pin)
    assert await db.scalar(select(MapPin).where(MapPin.id == pin.id)) is None


async def test_patch_preserves_omitted_fields_and_relinks(
    db: AsyncSession, pin_context: tuple[Map, CampaignMember]
) -> None:
    campaign_map, member = pin_context
    first_location = await make_location(db, campaign_id=campaign_map.campaign_id, slug="first")
    second_location = await make_location(db, campaign_id=campaign_map.campaign_id, slug="second")
    pin = await map_pin_service.create_map_pin(
        db, campaign_map, member, x=0.2, y=0.8, label="Keep", location_id=first_location.id
    )
    updated = await map_pin_service.update_map_pin(db, campaign_map, pin, member, location_id=second_location.id)
    assert updated.location == second_location
    assert (updated.x, updated.y, updated.label) == (0.2, 0.8, "Keep")


@pytest.mark.parametrize("appearance", [{}, {"color": None, "icon": None}, {"color": "#a83232", "icon": "castle"}])
async def test_create_pin_persists_appearance(
    db: AsyncSession, pin_context: tuple[Map, CampaignMember], appearance: dict[str, str | None]
) -> None:
    campaign_map, member = pin_context
    pin = await map_pin_service.create_map_pin(db, campaign_map, member, x=0.5, y=0.5, **appearance)
    await db.refresh(pin)

    assert pin.color == appearance.get("color")
    assert pin.icon == appearance.get("icon")
    stored_pin = await map_pin_service.get_map_pin(db, campaign_map.id, pin.id, member)
    assert stored_pin is not None
    assert stored_pin.color == appearance.get("color")
    assert stored_pin.icon == appearance.get("icon")


async def test_patch_pin_sets_preserves_and_clears_appearance(
    db: AsyncSession, pin_context: tuple[Map, CampaignMember]
) -> None:
    campaign_map, member = pin_context
    pin = await map_pin_service.create_map_pin(db, campaign_map, member, x=0.5, y=0.5)

    updated = await map_pin_service.update_map_pin(db, campaign_map, pin, member, color="#a83232", icon="unknown-icon")
    await db.refresh(updated)
    assert (updated.color, updated.icon) == ("#a83232", "unknown-icon")

    updated = await map_pin_service.update_map_pin(db, campaign_map, pin, member, label="Keep appearance")
    await db.refresh(updated)
    assert (updated.color, updated.icon) == ("#a83232", "unknown-icon")

    updated = await map_pin_service.update_map_pin(db, campaign_map, pin, member, color=None)
    await db.refresh(updated)
    assert (updated.color, updated.icon) == (None, "unknown-icon")

    updated = await map_pin_service.update_map_pin(db, campaign_map, pin, member, icon=None)
    await db.refresh(updated)
    assert (updated.color, updated.icon) == (None, None)


@pytest.mark.parametrize("reference", ["cross_campaign", "hidden", "missing"])
@pytest.mark.parametrize("operation", ["create", "patch"])
async def test_invalid_location_rejected(
    db: AsyncSession, pin_context: tuple[Map, CampaignMember], reference: str, operation: str
) -> None:
    campaign_map, member = pin_context
    member.role = MemberRole.PLAYER
    if reference == "missing":
        location_id = uuid.uuid4()
    else:
        campaign_id = campaign_map.campaign_id
        if reference == "cross_campaign":
            other_campaign = await make_campaign(db, owner_id=member.user_id, slug_id="otherpin")
            campaign_id = other_campaign.id
        location = await make_location(db, campaign_id=campaign_id, restricted=reference == "hidden")
        location_id = location.id
    if operation == "create":
        with pytest.raises(MapPinLocationError):
            await map_pin_service.create_map_pin(db, campaign_map, member, x=0.5, y=0.5, location_id=location_id)
        assert await map_pin_service.list_map_pins(db, campaign_map.id, member) == []
    else:
        pin = await make_map_pin(db, map_id=campaign_map.id)
        with pytest.raises(MapPinLocationError):
            await map_pin_service.update_map_pin(db, campaign_map, pin, member, x=0.9, location_id=location_id)
        await db.refresh(pin)
        assert pin.location_id is None
        assert pin.x == 0.25


@pytest.mark.parametrize("viewer", ["gm", "audience", "other"])
async def test_pin_visibility(db: AsyncSession, pin_context: tuple[Map, CampaignMember], viewer: str) -> None:
    campaign_map, member = pin_context
    audience_id = uuid.uuid4()
    member.role = MemberRole.GM if viewer == "gm" else MemberRole.PLAYER
    if viewer == "audience":
        member.user_id = audience_id
    hidden_location = await make_location(
        db, campaign_id=campaign_map.campaign_id, slug="secret", restricted=True, audience_user_ids=[audience_id]
    )
    public_location = await make_location(db, campaign_id=campaign_map.campaign_id, slug="public")
    hidden_pin = await make_map_pin(db, map_id=campaign_map.id, location_id=hidden_location.id)
    public_pin = await make_map_pin(db, map_id=campaign_map.id, location_id=public_location.id)
    unlinked_pin = await make_map_pin(db, map_id=campaign_map.id)
    other_map = await make_map(db, campaign_id=campaign_map.campaign_id, slug="other")
    await make_map_pin(db, map_id=other_map.id)

    visible_pins = await map_pin_service.list_map_pins(db, campaign_map.id, member)
    expected = {public_pin.id, unlinked_pin.id}
    if viewer != "other":
        expected.add(hidden_pin.id)
    assert {pin.id for pin in visible_pins} == expected
    found_pin = await map_pin_service.get_map_pin(db, campaign_map.id, hidden_pin.id, member)
    assert (found_pin is None) == (viewer == "other")


async def test_location_deletion_unlinks_pin(db: AsyncSession, pin_context: tuple[Map, CampaignMember]) -> None:
    campaign_map, member = pin_context
    location = await make_location(db, campaign_id=campaign_map.campaign_id)
    pin = await make_map_pin(db, map_id=campaign_map.id, location_id=location.id)
    await db.delete(location)
    await db.commit()

    pins = await map_pin_service.list_map_pins(db, campaign_map.id, member)
    assert pins == [pin]
    assert pins[0].location_id is None
    assert pins[0].location is None


async def test_map_deletion_cascades_pins(
    db: AsyncSession, pin_context: tuple[Map, CampaignMember], tmp_path: Path
) -> None:
    campaign_map, _ = pin_context
    pin = await make_map_pin(db, map_id=campaign_map.id)
    await map_service.delete_map(db, campaign_map, LocalDiskStorage(root=str(tmp_path)))
    assert await db.scalar(select(MapPin).where(MapPin.id == pin.id)) is None

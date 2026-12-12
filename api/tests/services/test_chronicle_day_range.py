from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import MemberRole
from api.services import chronicle as chronicle_service
from tests.helpers import build_member, make_campaign, make_chronicle_entry, make_user


@pytest.mark.parametrize(
    ("start_day", "end_day", "expected"),
    [
        (5, 10, True),  # Touches the query's start.
        (20, 25, True),  # Touches the query's end.
        (5, 25, True),  # Contains the query.
        (12, 18, True),  # Contained in the query.
        (10, 20, True),  # Matches the query.
        (15, 15, True),  # Single day.
        (5, 9, False),
        (21, 25, False),
        (None, None, False),
    ],
)
async def test_list_entries_in_day_range_inclusive_overlap(
    db: AsyncSession, start_day: int | None, end_day: int | None, expected: bool
) -> None:
    user = await make_user(db, supertokens_user_id="range-overlap", email="range-overlap@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    entry = await make_chronicle_entry(db, campaign_id=campaign.id)
    entry.in_world_start_day = start_day
    entry.in_world_end_day = end_day
    await db.flush()

    entries = await chronicle_service.list_entries_in_day_range(
        db, campaign.id, build_member(role=MemberRole.GM), 10, 20
    )

    assert entries == ([entry] if expected else [])


async def test_list_entries_in_day_range_excludes_other_campaign(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="range-campaign", email="range-campaign@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    other_campaign = await make_campaign(db, owner_id=user.id, slug_id="other001")
    entry = await make_chronicle_entry(db, campaign_id=other_campaign.id)
    entry.in_world_start_day = 10
    entry.in_world_end_day = 20
    await db.flush()

    entries = await chronicle_service.list_entries_in_day_range(
        db, campaign.id, build_member(role=MemberRole.GM), 10, 20
    )

    assert entries == []


@pytest.mark.parametrize("role", [MemberRole.GM, MemberRole.PLAYER])
async def test_list_entries_in_day_range_visibility(db: AsyncSession, role: MemberRole) -> None:
    user = await make_user(db, supertokens_user_id="range-visibility", email="range-visibility@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    public_entry = await make_chronicle_entry(db, campaign_id=campaign.id, slug="public")
    restricted_entry = await make_chronicle_entry(db, campaign_id=campaign.id, slug="secret", restricted=True)
    for entry in (public_entry, restricted_entry):
        entry.in_world_start_day = -5
        entry.in_world_end_day = -5
    await db.flush()

    entries = await chronicle_service.list_entries_in_day_range(db, campaign.id, build_member(role=role), -5, -5)

    expected_entries = [public_entry, restricted_entry] if role == MemberRole.GM else [public_entry]
    assert {entry.id for entry in entries} == {entry.id for entry in expected_entries}


async def test_list_entries_in_day_range_orders_by_start_then_occurred_at(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="range-order", email="range-order@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    for slug, start_day, session_day in [("last", 15, 1), ("second", 10, 3), ("first", 10, 2)]:
        entry = await make_chronicle_entry(
            db,
            campaign_id=campaign.id,
            slug=slug,
            occurred_at=datetime(2024, 1, session_day, tzinfo=UTC),
        )
        entry.in_world_start_day = start_day
        entry.in_world_end_day = 20
    await db.flush()

    entries = await chronicle_service.list_entries_in_day_range(
        db, campaign.id, build_member(role=MemberRole.GM), 10, 20
    )

    assert [entry.slug for entry in entries] == ["first", "second", "last"]


async def test_list_entries_in_day_range_includes_restricted_for_audience_member(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="range-owner", email="range-owner@test.com")
    player = await make_user(db, supertokens_user_id="range-player", email="range-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    entry = await make_chronicle_entry(db, campaign_id=campaign.id, restricted=True, audience_user_ids=[player.id])
    entry.in_world_start_day = 5
    entry.in_world_end_day = 10
    await db.flush()

    result = await chronicle_service.list_entries_in_day_range(db, campaign.id, member, 7, 8)

    assert result == [entry]

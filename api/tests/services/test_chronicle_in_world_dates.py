import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from tests.helpers import make_campaign, make_chronicle_entry, make_user


@pytest.mark.parametrize(
    ("start_day", "end_day"),
    [(None, 10), (10, None), (10, 9)],
    ids=["end-only", "start-only", "reversed-range"],
)
async def test_in_world_date_constraint_rejects_invalid_pair(
    db: AsyncSession, start_day: int | None, end_day: int | None
) -> None:
    user = await make_user(db, supertokens_user_id="date-invalid", email="date-invalid@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    entry = await make_chronicle_entry(db, campaign_id=campaign.id)

    with pytest.raises(IntegrityError, match="ck_chronicle_entries_in_world_date_range"):
        async with db.begin_nested():
            entry.in_world_start_day = start_day
            entry.in_world_end_day = end_day
            await db.flush()


@pytest.mark.parametrize(
    ("start_day", "end_day"),
    [(None, None), (10, 12), (10, 10), (-3_000_000_000, 3_000_000_000)],
    ids=["undated", "range", "single-day", "bigint-range"],
)
async def test_in_world_date_constraint_accepts_valid_pair(
    db: AsyncSession, start_day: int | None, end_day: int | None
) -> None:
    user = await make_user(db, supertokens_user_id="date-valid", email="date-valid@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    entry = await make_chronicle_entry(db, campaign_id=campaign.id)
    entry.in_world_start_day = start_day
    entry.in_world_end_day = end_day

    await db.flush()
    await db.refresh(entry)

    assert entry.in_world_start_day == start_day
    assert entry.in_world_end_day == end_day

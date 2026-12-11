from datetime import UTC, datetime

import pytest
from pydantic_core import MISSING
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import Campaign, ChronicleEntry, User
from api.services import calendars as calendar_service
from api.services import chronicle as chronicle_service
from api.services.calendars.definition import CalendarDefinition
from api.services.common.in_world_date import InWorldDate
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


def _definition() -> CalendarDefinition:
    return CalendarDefinition.model_validate(
        {
            "schema_version": 1,
            "name": "Ten-day Calendar",
            "weekdays": ["Dawn", "Dusk"],
            "months": [{"name": "First", "days": 10}],
            "timeline_start_year": 1,
        }
    )


@pytest.fixture
async def campaign_author(db: AsyncSession) -> tuple[Campaign, User]:
    user = await make_user(db, supertokens_user_id="chronicle-dates", email="chronicle-dates@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    return campaign, user


async def _create_entry(
    db: AsyncSession,
    campaign: Campaign,
    author: User,
    in_world_date: InWorldDate | None = None,
    *,
    advance_current_date: bool = False,
) -> ChronicleEntry:
    return await chronicle_service.create_entry(
        db,
        campaign_id=campaign.id,
        slug="the-fall",
        title="The Fall",
        occurred_at=datetime(2024, 1, 15, tzinfo=UTC),
        body=None,
        author_id=author.id,
        in_world_date=in_world_date,
        advance_current_date=advance_current_date,
    )


@pytest.mark.parametrize("start_day,end_day", [(12, 15), (-10_000_000, 10_000_009), (0, 0)])
async def test_create_persists_date(
    db: AsyncSession,
    campaign_author: tuple[Campaign, User],
    start_day: int,
    end_day: int,
) -> None:
    campaign, author = campaign_author
    await calendar_service.upsert_calendar(db, campaign.id, _definition(), 0)
    entry = await _create_entry(db, campaign, author, InWorldDate(start_day=start_day, end_day=end_day))
    await db.refresh(entry)
    assert (entry.in_world_start_day, entry.in_world_end_day) == (start_day, end_day)
    calendar = await calendar_service.get_calendar(db, campaign.id)
    assert calendar is not None
    assert calendar.current_day == 0


@pytest.mark.parametrize("operation", ["create", "update"])
@pytest.mark.parametrize(
    "calendar_present,start_day,end_day",
    [
        (False, 1, 2),
        (True, -10_000_001, 0),
        (True, 0, 10_000_010),
    ],
)
async def test_setting_date_rejects_missing_calendar_or_unsupported_days(
    db: AsyncSession,
    campaign_author: tuple[Campaign, User],
    operation: str,
    calendar_present: bool,
    start_day: int,
    end_day: int,
) -> None:
    campaign, author = campaign_author
    if calendar_present:
        await calendar_service.upsert_calendar(db, campaign.id, _definition(), 0)
    entry = await make_chronicle_entry(db, campaign_id=campaign.id)
    in_world_date = InWorldDate(start_day=start_day, end_day=end_day)
    with pytest.raises(chronicle_service.InvalidInWorldDateError, match=r"calendar|within"):
        if operation == "create":
            await _create_entry(db, campaign, author, in_world_date, advance_current_date=True)
        else:
            await chronicle_service.update_entry(
                db,
                entry,
                title="Rejected",
                in_world_date=in_world_date,
                advance_current_date=True,
            )
    await db.refresh(entry)
    assert entry.title != "Rejected"
    assert entry.in_world_start_day is None
    calendar = await calendar_service.get_calendar(db, campaign.id)
    if calendar is not None:
        assert calendar.current_day == 0


async def test_update_sets_leaves_and_clears_date(
    db: AsyncSession,
    campaign_author: tuple[Campaign, User],
) -> None:
    campaign, author = campaign_author
    calendar = await calendar_service.upsert_calendar(db, campaign.id, _definition(), 0)
    entry = await _create_entry(db, campaign, author, InWorldDate(start_day=1, end_day=2))
    await chronicle_service.update_entry(db, entry, in_world_date=InWorldDate(start_day=3, end_day=5))
    await db.refresh(entry)
    assert (entry.in_world_start_day, entry.in_world_end_day) == (3, 5)
    await db.refresh(calendar)
    assert calendar.current_day == 0
    await chronicle_service.update_entry(db, entry, in_world_date=None, advance_current_date=True)
    await db.refresh(calendar)
    assert calendar.current_day == 0
    await chronicle_service.update_entry(db, entry, in_world_date=InWorldDate(start_day=3, end_day=5))
    await calendar_service.delete_calendar(db, calendar)
    await chronicle_service.update_entry(db, entry, title="Changed", in_world_date=MISSING, advance_current_date=True)
    await db.refresh(entry)
    assert (entry.in_world_start_day, entry.in_world_end_day) == (3, 5)
    await chronicle_service.update_entry(db, entry, in_world_date=None, advance_current_date=True)
    await db.refresh(entry)
    assert (entry.in_world_start_day, entry.in_world_end_day) == (None, None)


@pytest.mark.parametrize("operation", ["create", "update", "update_existing"])
@pytest.mark.parametrize("current_day,expected_day", [(0, 15), (20, 20), (15, 15)])
async def test_advance_uses_resulting_end_day_and_never_moves_backwards(
    db: AsyncSession,
    campaign_author: tuple[Campaign, User],
    operation: str,
    current_day: int,
    expected_day: int,
) -> None:
    campaign, author = campaign_author
    await calendar_service.upsert_calendar(db, campaign.id, _definition(), current_day)
    in_world_date = InWorldDate(start_day=10, end_day=15)
    if operation == "create":
        entry = await _create_entry(db, campaign, author, in_world_date, advance_current_date=True)
    else:
        entry = await _create_entry(
            db,
            campaign,
            author,
            in_world_date if operation == "update_existing" else None,
        )
        await chronicle_service.update_entry(
            db,
            entry,
            in_world_date=MISSING if operation == "update_existing" else in_world_date,
            advance_current_date=True,
        )
    await db.refresh(entry)
    assert (entry.in_world_start_day, entry.in_world_end_day) == (10, 15)
    calendar = await calendar_service.get_calendar(db, campaign.id)
    assert calendar is not None
    assert calendar.current_day == expected_day


@pytest.mark.parametrize("calendar_present", [False, True])
async def test_advance_without_date_is_ignored(
    db: AsyncSession,
    campaign_author: tuple[Campaign, User],
    calendar_present: bool,
) -> None:
    campaign, author = campaign_author
    if calendar_present:
        await calendar_service.upsert_calendar(db, campaign.id, _definition(), -5)
    entry = await _create_entry(db, campaign, author, advance_current_date=True)
    await chronicle_service.update_entry(db, entry, advance_current_date=True)
    calendar = await calendar_service.get_calendar(db, campaign.id)
    if calendar_present:
        assert calendar is not None
        assert calendar.current_day == -5
    else:
        assert calendar is None


async def test_slug_conflict_rolls_back_calendar_advance(
    db: AsyncSession,
    campaign_author: tuple[Campaign, User],
) -> None:
    campaign, author = campaign_author
    await calendar_service.upsert_calendar(db, campaign.id, _definition(), 0)
    await _create_entry(db, campaign, author)
    campaign_id = campaign.id
    # Isolate the failed write from the fixture's outer transaction, preserving
    # the committed calendar and original entry when the service rolls back.
    async with AsyncSession(bind=db.bind, join_transaction_mode="create_savepoint") as write_session:
        with pytest.raises(chronicle_service.EntrySlugConflictError):
            await _create_entry(
                write_session,
                campaign,
                author,
                InWorldDate(start_day=10, end_day=15),
                advance_current_date=True,
            )
    calendar = await calendar_service.get_calendar(db, campaign_id)
    assert calendar is not None
    assert calendar.current_day == 0

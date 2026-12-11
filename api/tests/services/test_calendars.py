import pytest
from sqlalchemy import event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignCalendar
from api.services import calendars as calendar_service
from api.services.common.calendar_definition import CalendarDefinition
from tests.helpers import make_campaign, make_user


def _definition(name: str = "Cal") -> CalendarDefinition:
    return CalendarDefinition.model_validate(
        {
            "schema_version": 1,
            "name": name,
            "weekdays": ["A", "B"],
            "months": [
                {"name": "One", "days": 1500},
                {"name": "Two", "days": 1500},
                {"name": "Three", "days": 1500},
            ],
            "special_days": [],
            "leap": None,
            "timeline_start_year": 1,
        }
    )


async def test_get_returns_none_when_absent(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-cal-none", email="svc-cal-none@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="caln0001")
    assert await calendar_service.get_calendar(db, campaign.id) is None


async def test_upsert_creates_then_returns_row(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-cal-create", email="svc-cal-create@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="calc0001")
    calendar = await calendar_service.upsert_calendar(db, campaign.id, _definition("First"), -5)
    assert calendar.definition["name"] == "First"
    assert calendar.current_day == -5
    fetched = await calendar_service.get_calendar(db, campaign.id)
    assert fetched is not None
    assert fetched.id == calendar.id
    assert fetched.current_day == -5


async def test_upsert_replaces_existing_definition_and_current_day_in_place(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-cal-replace", email="svc-cal-replace@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="calr0001")
    first = await calendar_service.upsert_calendar(db, campaign.id, _definition("First"), -5)
    second = await calendar_service.upsert_calendar(db, campaign.id, _definition("Second"), 4_000_000_000)
    assert second is first
    assert first.id == second.id
    assert second.definition["name"] == "Second"
    assert second.current_day == 4_000_000_000
    fetched = await calendar_service.get_calendar(db, campaign.id)
    assert fetched is not None
    assert fetched.definition["name"] == "Second"
    assert fetched.current_day == 4_000_000_000


async def test_upsert_returns_calendar_with_one_calendar_statement(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-cal-returning", email="svc-cal-returning@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="calq0001")
    calendar_statements: list[str] = []

    def capture_calendar_statement(
        _connection: object,
        _cursor: object,
        statement: str,
        _parameters: object,
        _context: object,
        _executemany: bool,
    ) -> None:
        if "campaign_calendars" in statement.lower():
            calendar_statements.append(statement)

    sync_connection = (await db.connection()).sync_connection
    event.listen(sync_connection, "before_cursor_execute", capture_calendar_statement)
    try:
        calendar = await calendar_service.upsert_calendar(db, campaign.id, _definition("Returned"), 0)
    finally:
        event.remove(sync_connection, "before_cursor_execute", capture_calendar_statement)

    assert calendar.definition["name"] == "Returned"
    assert len(calendar_statements) == 1
    assert calendar_statements[0].lstrip().upper().startswith("INSERT")
    assert "RETURNING" in calendar_statements[0].upper()


async def test_delete_removes_row(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-cal-delete", email="svc-cal-delete@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="cald0001")
    calendar = await calendar_service.upsert_calendar(db, campaign.id, _definition(), 0)
    await calendar_service.delete_calendar(db, calendar)
    assert await calendar_service.get_calendar(db, campaign.id) is None


async def test_one_calendar_per_campaign_constraint(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-cal-uniq", email="svc-cal-uniq@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="calu0001")
    db.add(CampaignCalendar(campaign_id=campaign.id, definition=_definition().model_dump(mode="json"), current_day=0))
    db.add(CampaignCalendar(campaign_id=campaign.id, definition=_definition().model_dump(mode="json"), current_day=0))
    with pytest.raises(IntegrityError):
        await db.flush()

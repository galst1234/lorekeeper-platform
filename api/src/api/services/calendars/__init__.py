import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignCalendar
from api.services.calendars.definition import CalendarDefinition


async def get_calendar(
    db: AsyncSession, campaign_id: uuid.UUID, *, for_update: bool = False
) -> CampaignCalendar | None:
    statement = (
        select(CampaignCalendar)
        .where(CampaignCalendar.campaign_id == campaign_id)
        .execution_options(populate_existing=True)
    )
    if for_update:
        statement = statement.with_for_update()
    return await db.scalar(statement)


async def upsert_calendar(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    definition: CalendarDefinition,
    current_day: int,
) -> CampaignCalendar:
    serialized = definition.model_dump(mode="json")
    statement = (
        pg_insert(CampaignCalendar)
        .values(campaign_id=campaign_id, definition=serialized, current_day=current_day)
        .on_conflict_do_update(
            constraint=CampaignCalendar.CAMPAIGN_UNIQUE_CONSTRAINT,
            set_={"definition": serialized, "current_day": current_day, "updated_at": datetime.now(UTC)},
        )
        .returning(CampaignCalendar)
    )
    calendar = (
        await db.scalars(
            statement,
            execution_options={"populate_existing": True},
        )
    ).one()
    await db.commit()
    return calendar


async def delete_calendar(db: AsyncSession, calendar: CampaignCalendar) -> None:
    await db.delete(calendar)
    await db.commit()

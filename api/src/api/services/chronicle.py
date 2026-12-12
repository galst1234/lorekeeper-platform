import uuid
from datetime import datetime

from asyncpg import UniqueViolationError
from pydantic_core import MISSING
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from api.models import CampaignMember, ChronicleEntry
from api.services import calendars as calendar_service
from api.services.calendars.definition import CalendarDefinition
from api.services.calendars.resolution import supported_day_range
from api.services.common.in_world_date import InWorldDate
from api.services.common.visibility import apply_visibility_filter


class EntrySlugConflictError(Exception):
    pass


class InvalidInWorldDateError(ValueError):
    pass


async def _apply_in_world_date(
    db: AsyncSession,
    entry: ChronicleEntry,
    in_world_date: InWorldDate | MISSING | None,
    advance_current_date: bool,
) -> None:
    calendar = None
    # Hold the calendar lock through the entry commit so concurrent advances
    # compare against the latest day and calendar edits cannot race validation.
    if in_world_date is not MISSING:
        if isinstance(in_world_date, InWorldDate):
            calendar = await calendar_service.get_calendar(db, entry.campaign_id, for_update=True)
            if calendar is None:
                raise InvalidInWorldDateError("An in-world date requires a calendar configured for this campaign")
            definition = CalendarDefinition.model_validate(calendar.definition)
            minimum_day, maximum_day = supported_day_range(definition)
            if not minimum_day <= in_world_date.start_day <= in_world_date.end_day <= maximum_day:
                raise InvalidInWorldDateError(f"in_world_date days must be within {minimum_day}..{maximum_day}")
            entry.in_world_start_day = in_world_date.start_day
            entry.in_world_end_day = in_world_date.end_day
        else:
            entry.in_world_start_day = None
            entry.in_world_end_day = None

    if advance_current_date and entry.in_world_end_day is not None:
        if calendar is None:
            calendar = await calendar_service.get_calendar(db, entry.campaign_id, for_update=True)
        if calendar is not None:
            calendar.current_day = max(calendar.current_day, entry.in_world_end_day)


def _is_slug_conflict(exc: BaseException) -> bool:
    if not isinstance(exc, IntegrityError) or exc.orig is None:
        return False
    original_error = exc.orig.__cause__
    return (
        isinstance(original_error, UniqueViolationError)
        and getattr(original_error, "constraint_name", None) == ChronicleEntry.SLUG_UNIQUE_CONSTRAINT
    )


async def list_entries(db: AsyncSession, campaign_id: uuid.UUID, requester: CampaignMember) -> list[ChronicleEntry]:
    query = (
        select(ChronicleEntry)
        .where(ChronicleEntry.campaign_id == campaign_id)
        .order_by(ChronicleEntry.occurred_at.desc())
    )
    query = apply_visibility_filter(query, ChronicleEntry, requester)
    return list(await db.scalars(query))


async def list_entries_in_day_range(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    requester: CampaignMember,
    start_day: int,
    end_day: int,
) -> list[ChronicleEntry]:
    query = (
        select(ChronicleEntry)
        .where(
            ChronicleEntry.campaign_id == campaign_id,
            ChronicleEntry.in_world_start_day <= end_day,
            ChronicleEntry.in_world_end_day >= start_day,
        )
        .order_by(ChronicleEntry.in_world_start_day, ChronicleEntry.occurred_at)
    )
    query = apply_visibility_filter(query, ChronicleEntry, requester)
    return list(await db.scalars(query))


async def create_entry(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    slug: str,
    title: str,
    occurred_at: datetime,
    body: str | None,
    author_id: uuid.UUID,
    restricted: bool = False,
    tags: list[str] | None = None,
    in_world_date: InWorldDate | None = None,
    advance_current_date: bool = False,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> ChronicleEntry:
    entry = ChronicleEntry(
        campaign_id=campaign_id,
        slug=slug,
        title=title,
        occurred_at=occurred_at,
        body=body,
        author_id=author_id,
        restricted=restricted,
        audience_user_ids=audience_user_ids if audience_user_ids is not None else [],
        tags=tags if tags is not None else [],
    )
    try:
        await _apply_in_world_date(db, entry, in_world_date, advance_current_date)
        db.add(entry)
        await db.flush()
        await db.commit()
        await db.refresh(entry)
        return entry
    except IntegrityError as exc:
        await db.rollback()
        if _is_slug_conflict(exc):
            raise EntrySlugConflictError() from exc
        raise


async def get_entry_by_slug(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    entry_slug: str,
    requester: CampaignMember,
    *,
    for_update: bool = False,
) -> ChronicleEntry | None:
    query = (
        select(ChronicleEntry)
        .options(selectinload(ChronicleEntry.author))
        .where(
            ChronicleEntry.campaign_id == campaign_id,
            ChronicleEntry.slug == entry_slug,
        )
        .execution_options(populate_existing=True)
    )
    query = apply_visibility_filter(query, ChronicleEntry, requester)
    if for_update:
        query = query.with_for_update()
    return await db.scalar(query)


async def update_entry(
    db: AsyncSession,
    entry: ChronicleEntry,
    *,
    title: str | MISSING = MISSING,
    occurred_at: datetime | MISSING = MISSING,
    body: str | MISSING | None = MISSING,
    restricted: bool | MISSING = MISSING,
    audience_user_ids: list[uuid.UUID] | MISSING = MISSING,
    tags: list[str] | MISSING = MISSING,
    in_world_date: InWorldDate | MISSING | None = MISSING,
    advance_current_date: bool = False,
) -> ChronicleEntry:
    await _apply_in_world_date(db, entry, in_world_date, advance_current_date)
    if title is not MISSING:
        entry.title = title
    if occurred_at is not MISSING:
        entry.occurred_at = occurred_at
    if body is not MISSING:
        entry.body = body
    if restricted is not MISSING:
        entry.restricted = restricted
    if audience_user_ids is not MISSING:
        entry.audience_user_ids = audience_user_ids
    if tags is not MISSING:
        entry.tags = tags
    await db.commit()
    await db.refresh(entry)
    return entry


async def delete_entry(db: AsyncSession, entry: ChronicleEntry) -> None:
    await db.delete(entry)
    await db.commit()

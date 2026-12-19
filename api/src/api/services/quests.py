import uuid

from asyncpg import UniqueViolationError
from pydantic_core import MISSING
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignMember, Quest, QuestStatus
from api.services.common.visibility import apply_visibility_filter
from api.services.quest_groups import validate_quest_group


class QuestSlugConflictError(Exception):
    pass


def _is_slug_conflict(exc: BaseException) -> bool:
    if not isinstance(exc, IntegrityError) or exc.orig is None:
        return False
    original_error = exc.orig.__cause__
    return (
        isinstance(original_error, UniqueViolationError)
        and getattr(original_error, "constraint_name", None) == Quest.SLUG_UNIQUE_CONSTRAINT
    )


async def list_quests(db: AsyncSession, campaign_id: uuid.UUID, requester: CampaignMember) -> list[Quest]:
    query = select(Quest).where(Quest.campaign_id == campaign_id).order_by(func.lower(Quest.title).asc())
    query = apply_visibility_filter(query, Quest, requester)
    return list(await db.scalars(query))


async def create_quest(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    slug: str,
    title: str,
    description: str | None,
    status: QuestStatus = QuestStatus.ACTIVE,
    restricted: bool = False,
    tags: list[str] | None = None,
    audience_user_ids: list[uuid.UUID] | None = None,
    group_id: uuid.UUID | None = None,
) -> Quest:
    await validate_quest_group(db, campaign_id, group_id)
    quest = Quest(
        group_id=group_id,
        campaign_id=campaign_id,
        slug=slug,
        title=title,
        description=description,
        status=status,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        tags=tags or [],
    )
    try:
        db.add(quest)
        await db.flush()
        await db.commit()
        await db.refresh(quest)
        return quest
    except IntegrityError as exc:
        await db.rollback()
        if _is_slug_conflict(exc):
            raise QuestSlugConflictError() from exc
        raise


async def get_quest_by_slug(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    quest_slug: str,
    requester: CampaignMember,
    *,
    for_update: bool = False,
) -> Quest | None:
    query = select(Quest).where(
        Quest.campaign_id == campaign_id,
        Quest.slug == quest_slug,
    )
    query = apply_visibility_filter(query, Quest, requester)
    if for_update:
        query = query.with_for_update()
    return await db.scalar(query)


async def update_quest(
    db: AsyncSession,
    quest: Quest,
    *,
    title: str | MISSING = MISSING,
    description: str | MISSING | None = MISSING,
    status: QuestStatus | MISSING = MISSING,
    restricted: bool | MISSING = MISSING,
    audience_user_ids: list[uuid.UUID] | MISSING = MISSING,
    tags: list[str] | MISSING = MISSING,
    group_id: uuid.UUID | MISSING | None = MISSING,
) -> Quest:
    if group_id is not MISSING:
        await validate_quest_group(db, quest.campaign_id, group_id)
        quest.group_id = group_id
    if title is not MISSING:
        quest.title = title
    if description is not MISSING:
        quest.description = description
    if status is not MISSING:
        quest.status = status
    if restricted is not MISSING:
        quest.restricted = restricted
    if audience_user_ids is not MISSING:
        quest.audience_user_ids = audience_user_ids
    if tags is not MISSING:
        quest.tags = tags
    await db.commit()
    await db.refresh(quest)
    return quest


async def delete_quest(db: AsyncSession, quest: Quest) -> None:
    await db.delete(quest)
    await db.commit()

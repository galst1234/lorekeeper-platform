import logging
import uuid

from asyncpg import UniqueViolationError
from pydantic_core import MISSING
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignMember, Map
from api.services.common.visibility import apply_visibility_filter
from api.storage import ImageStorage

logger = logging.getLogger(__name__)


class MapSlugConflictError(Exception):
    pass


def _is_slug_conflict(error: BaseException) -> bool:
    if not isinstance(error, IntegrityError) or error.orig is None:
        return False
    original_error = error.orig.__cause__
    return (
        isinstance(original_error, UniqueViolationError)
        and getattr(original_error, "constraint_name", None) == Map.SLUG_UNIQUE_CONSTRAINT
    )


async def list_maps(database_session: AsyncSession, campaign_id: uuid.UUID, requester: CampaignMember) -> list[Map]:
    query = select(Map).where(Map.campaign_id == campaign_id).order_by(Map.name.asc())
    query = apply_visibility_filter(query, Map, requester)
    return list(await database_session.scalars(query))


async def create_map(
    database_session: AsyncSession,
    campaign_id: uuid.UUID,
    slug: str,
    name: str,
    description: str | None,
    restricted: bool = False,
    tags: list[str] | None = None,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Map:
    campaign_map = Map(
        campaign_id=campaign_id,
        slug=slug,
        name=name,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids or [],
        tags=tags or [],
    )
    try:
        database_session.add(campaign_map)
        await database_session.flush()
        await database_session.commit()
        await database_session.refresh(campaign_map)
        return campaign_map
    except IntegrityError as error:
        await database_session.rollback()
        if _is_slug_conflict(error):
            raise MapSlugConflictError() from error
        raise


async def get_map_by_slug(
    database_session: AsyncSession,
    campaign_id: uuid.UUID,
    map_slug: str,
    requester: CampaignMember,
    *,
    for_update: bool = False,
) -> Map | None:
    query = select(Map).where(
        Map.campaign_id == campaign_id,
        Map.slug == map_slug,
    )
    query = apply_visibility_filter(query, Map, requester)
    if for_update:
        query = query.with_for_update()
    return await database_session.scalar(query)


async def update_map(
    database_session: AsyncSession,
    campaign_map: Map,
    *,
    name: str | MISSING = MISSING,
    description: str | MISSING | None = MISSING,
    restricted: bool | MISSING = MISSING,
    audience_user_ids: list[uuid.UUID] | MISSING = MISSING,
    tags: list[str] | MISSING = MISSING,
) -> Map:
    if name is not MISSING:
        campaign_map.name = name
    if description is not MISSING:
        campaign_map.description = description
    if restricted is not MISSING:
        campaign_map.restricted = restricted
    if audience_user_ids is not MISSING:
        campaign_map.audience_user_ids = audience_user_ids
    if tags is not MISSING:
        campaign_map.tags = tags
    await database_session.commit()
    await database_session.refresh(campaign_map)
    return campaign_map


async def delete_map(database_session: AsyncSession, campaign_map: Map, image_storage: ImageStorage) -> None:
    image_key = campaign_map.image_key
    await database_session.delete(campaign_map)
    await database_session.commit()
    if image_key is not None:
        try:
            await image_storage.delete(image_key)
        except Exception:
            logger.warning("Failed to delete image %s for deleted map %s", image_key, campaign_map.id)


async def list_map_image_keys(database_session: AsyncSession, campaign_id: uuid.UUID) -> list[str]:
    return [
        key
        for key in await database_session.scalars(
            select(Map.image_key).where(Map.campaign_id == campaign_id, Map.image_key.is_not(None))
        )
        if key is not None
    ]


async def set_map_image(
    database_session: AsyncSession,
    campaign_map: Map,
    new_image_key: str,
    image_storage: ImageStorage,
) -> Map:
    old_image_key = campaign_map.image_key
    campaign_map.image_key = new_image_key
    await database_session.commit()
    try:
        await database_session.refresh(campaign_map)
    except Exception:
        logger.warning("Failed to refresh map %s after image update", campaign_map.id)
    if old_image_key is not None:
        try:
            await image_storage.delete(old_image_key)
        except Exception:
            logger.warning("Failed to delete old image %s for map %s", old_image_key, campaign_map.id)
    return campaign_map


async def clear_map_image(database_session: AsyncSession, campaign_map: Map, image_storage: ImageStorage) -> Map:
    old_image_key = campaign_map.image_key
    campaign_map.image_key = None
    await database_session.commit()
    try:
        await database_session.refresh(campaign_map)
    except Exception:
        logger.warning("Failed to refresh map %s after image update", campaign_map.id)
    if old_image_key is not None:
        try:
            await image_storage.delete(old_image_key)
        except Exception:
            logger.warning("Failed to delete old image %s for map %s", old_image_key, campaign_map.id)
    return campaign_map

import logging
import uuid

from asyncpg import UniqueViolationError
from pydantic_core import MISSING
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignMember, Character, CharacterType
from api.services.common.visibility import apply_visibility_filter
from api.storage import ImageStorage

logger = logging.getLogger(__name__)


class CharacterSlugConflictError(Exception):
    pass


def _is_slug_conflict(exc: BaseException) -> bool:
    if not isinstance(exc, IntegrityError) or exc.orig is None:
        return False
    original_error = exc.orig.__cause__
    return (
        isinstance(original_error, UniqueViolationError)
        and getattr(original_error, "constraint_name", None) == Character.SLUG_UNIQUE_CONSTRAINT
    )


async def list_characters(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    requester: CampaignMember,
    character_type: CharacterType | None = None,
) -> list[Character]:
    query = select(Character).where(Character.campaign_id == campaign_id).order_by(Character.name.asc())
    if character_type is not None:
        query = query.where(Character.character_type == character_type)
    query = apply_visibility_filter(query, Character, requester)
    return list(await db.scalars(query))


async def create_character(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    slug: str,
    name: str,
    character_type: CharacterType,
    description: str | None,
    restricted: bool = False,
    tags: list[str] | None = None,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Character:
    character = Character(
        campaign_id=campaign_id,
        slug=slug,
        name=name,
        character_type=character_type,
        description=description,
        restricted=restricted,
        audience_user_ids=audience_user_ids if audience_user_ids is not None else [],
        tags=tags if tags is not None else [],
    )
    try:
        db.add(character)
        await db.flush()
        await db.commit()
        await db.refresh(character)
        return character
    except IntegrityError as exc:
        await db.rollback()
        if _is_slug_conflict(exc):
            raise CharacterSlugConflictError() from exc
        raise


async def get_character_by_slug(
    db: AsyncSession,
    campaign_id: uuid.UUID,
    character_slug: str,
    requester: CampaignMember,
    *,
    for_update: bool = False,
) -> Character | None:
    query = select(Character).where(
        Character.campaign_id == campaign_id,
        Character.slug == character_slug,
    )
    query = apply_visibility_filter(query, Character, requester)
    if for_update:
        query = query.with_for_update()
    return await db.scalar(query)


async def update_character(
    db: AsyncSession,
    character: Character,
    *,
    name: str | MISSING = MISSING,
    character_type: CharacterType | MISSING = MISSING,
    description: str | MISSING | None = MISSING,
    restricted: bool | MISSING = MISSING,
    audience_user_ids: list[uuid.UUID] | MISSING = MISSING,
    tags: list[str] | MISSING = MISSING,
) -> Character:
    if name is not MISSING:
        character.name = name
    if character_type is not MISSING:
        character.character_type = character_type
    if description is not MISSING:
        character.description = description
    if restricted is not MISSING:
        character.restricted = restricted
    if audience_user_ids is not MISSING:
        character.audience_user_ids = audience_user_ids
    if tags is not MISSING:
        character.tags = tags
    await db.commit()
    await db.refresh(character)
    return character


async def delete_character(db: AsyncSession, character: Character, image_storage: ImageStorage) -> None:
    image_key = character.image_key
    await db.delete(character)
    await db.commit()
    if image_key is not None:
        try:
            await image_storage.delete(image_key)
        except Exception:
            logger.warning("Failed to delete image %s for deleted character %s", image_key, character.id)


async def list_character_image_keys(db: AsyncSession, campaign_id: uuid.UUID) -> list[str]:
    return [
        key
        for key in await db.scalars(
            select(Character.image_key).where(Character.campaign_id == campaign_id, Character.image_key.is_not(None))
        )
        if key is not None
    ]


async def set_character_image(
    db: AsyncSession, character: Character, new_image_key: str, image_storage: ImageStorage
) -> Character:
    old_key = character.image_key
    character.image_key = new_image_key
    await db.commit()
    try:
        await db.refresh(character)
    except Exception:
        logger.warning("Failed to refresh character %s after image update", character.id)
    if old_key is not None:
        try:
            await image_storage.delete(old_key)
        except Exception:
            logger.warning("Failed to delete old image %s for character %s", old_key, character.id)
    return character


async def clear_character_image(db: AsyncSession, character: Character, image_storage: ImageStorage) -> Character:
    old_key = character.image_key
    character.image_key = None
    await db.commit()
    try:
        await db.refresh(character)
    except Exception:
        logger.warning("Failed to refresh character %s after image update", character.id)
    if old_key is not None:
        try:
            await image_storage.delete(old_key)
        except Exception:
            logger.warning("Failed to delete old image %s for character %s", old_key, character.id)
    return character

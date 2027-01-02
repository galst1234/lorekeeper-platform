import uuid
from enum import StrEnum

from pydantic import MISSING
from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from api.models import CampaignEntityBase, CampaignMember, Character, ChronicleEntry, Item, Location, Map, Quest, Secret
from api.services.common.audience import prepare_create_audience, prepare_patch_audience
from api.services.common.visibility import apply_visibility_filter


class SecretEntityType(StrEnum):
    CHARACTER = "character"
    ITEM = "item"
    ENTRY = "entry"
    LOCATION = "location"
    MAP = "map"
    QUEST = "quest"


SECRET_ENTITY_MAPPING: dict[SecretEntityType, tuple[type[CampaignEntityBase], InstrumentedAttribute]] = {
    SecretEntityType.CHARACTER: (Character, Secret.character_id),
    SecretEntityType.ITEM: (Item, Secret.item_id),
    SecretEntityType.ENTRY: (ChronicleEntry, Secret.chronicle_entry_id),
    SecretEntityType.LOCATION: (Location, Secret.location_id),
    SecretEntityType.MAP: (Map, Secret.map_id),
    SecretEntityType.QUEST: (Quest, Secret.quest_id),
}


async def get_secret_entity(
    database_session: AsyncSession, entity_type: SecretEntityType, entity_slug: str, requester: CampaignMember
) -> CampaignEntityBase | None:
    model, _ = SECRET_ENTITY_MAPPING[entity_type]
    query = select(model).where(model.campaign_id == requester.campaign_id, model.slug == entity_slug)
    return await database_session.scalar(apply_visibility_filter(query, model, requester))


def _visible_secrets(entity_type: SecretEntityType, entity_id: uuid.UUID, requester: CampaignMember) -> Select[Secret]:
    model, foreign_key = SECRET_ENTITY_MAPPING[entity_type]
    visible_entities = apply_visibility_filter(
        select(model.id).where(model.campaign_id == requester.campaign_id), model, requester
    )
    query = select(Secret).where(foreign_key == entity_id, foreign_key.in_(visible_entities))
    return apply_visibility_filter(query, Secret, requester)


async def list_secrets(
    database_session: AsyncSession, entity_type: SecretEntityType, entity_id: uuid.UUID, requester: CampaignMember
) -> list[Secret]:
    query = _visible_secrets(entity_type, entity_id, requester).order_by(Secret.created_at, Secret.id)
    return list(await database_session.scalars(query))


async def get_secret(
    database_session: AsyncSession,
    entity_type: SecretEntityType,
    entity_id: uuid.UUID,
    secret_id: uuid.UUID,
    requester: CampaignMember,
    *,
    for_update: bool = False,
) -> Secret | None:
    query = _visible_secrets(entity_type, entity_id, requester).where(Secret.id == secret_id)
    if for_update:
        query = query.with_for_update().execution_options(populate_existing=True)
    return await database_session.scalar(query)


async def create_secret(
    database_session: AsyncSession,
    entity_type: SecretEntityType,
    entity: CampaignEntityBase,
    requester: CampaignMember,
    *,
    content: str,
    title: str | None = None,
    restricted: bool = True,
    audience_user_ids: list[uuid.UUID] | None = None,
) -> Secret:
    audience = await prepare_create_audience(
        database_session, requester, restricted=restricted, audience_user_ids=audience_user_ids or []
    )
    _, foreign_key = SECRET_ENTITY_MAPPING[entity_type]
    secret = Secret(
        **{foreign_key.key: entity.id},
        title=title,
        content=content,
        restricted=restricted,
        audience_user_ids=audience,
    )
    database_session.add(secret)
    await database_session.commit()
    await database_session.refresh(secret)
    return secret


async def update_secret(
    database_session: AsyncSession,
    secret: Secret,
    requester: CampaignMember,
    *,
    content: str | MISSING = MISSING,
    title: str | MISSING | None = MISSING,
    restricted: bool | MISSING = MISSING,
    audience_user_ids: list[uuid.UUID] | MISSING = MISSING,
) -> Secret:
    audience = await prepare_patch_audience(
        database_session,
        requester,
        restricted=restricted,
        audience_user_ids=audience_user_ids,
        current_restricted=secret.restricted,
        current_audience_user_ids=secret.audience_user_ids,
    )
    if content is not MISSING:
        secret.content = content
    if title is not MISSING:
        secret.title = title
    if restricted is not MISSING:
        secret.restricted = restricted
    secret.audience_user_ids = audience
    await database_session.commit()
    await database_session.refresh(secret)
    return secret


async def delete_secret(database_session: AsyncSession, secret: Secret) -> None:
    await database_session.delete(secret)
    await database_session.commit()

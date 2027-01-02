import uuid
from collections.abc import Awaitable, Callable

import pytest
from sqlalchemy import delete, inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.database import Base
from api.models import CampaignEntityBase, CampaignMember, Secret
from api.services import secrets as secret_service
from api.services.common.audience import AudienceValidationError
from api.services.secrets import SECRET_ENTITY_MAPPING, SecretEntityType
from tests.helpers import (
    build_member,
    make_campaign,
    make_character,
    make_chronicle_entry,
    make_item,
    make_location,
    make_map,
    make_member,
    make_quest,
    make_secret,
    make_user,
)

ENTITY_FACTORIES: dict[SecretEntityType, Callable[..., Awaitable[CampaignEntityBase]]] = {
    SecretEntityType.CHARACTER: make_character,
    SecretEntityType.ITEM: make_item,
    SecretEntityType.ENTRY: make_chronicle_entry,
    SecretEntityType.LOCATION: make_location,
    SecretEntityType.MAP: make_map,
    SecretEntityType.QUEST: make_quest,
}


def test_every_lore_model_has_a_secret_mapping_and_cascading_foreign_key() -> None:
    lore_models = {mapper.class_ for mapper in Base.registry.mappers if issubclass(mapper.class_, CampaignEntityBase)}
    assert {model for model, _ in SECRET_ENTITY_MAPPING.values()} == lore_models
    assert set(SECRET_ENTITY_MAPPING) == set(SecretEntityType)
    assert {kind.value for kind in SecretEntityType} == {"character", "item", "entry", "location", "map", "quest"}
    for model, foreign_key in SECRET_ENTITY_MAPPING.values():
        column = inspect(Secret).columns[foreign_key.key]
        assert column.nullable
        assert column.index
        (reference,) = column.foreign_keys
        assert reference.column is inspect(model).columns.id
        assert reference.ondelete == "CASCADE"


@pytest.fixture(params=list(SecretEntityType))
def entity_type(request: pytest.FixtureRequest) -> SecretEntityType:
    return request.param


@pytest.fixture
async def members(db: AsyncSession) -> tuple[CampaignMember, CampaignMember, CampaignMember]:
    owner = await make_user(db, supertokens_user_id="secret-owner", email="owner@secrets.test")
    player = await make_user(db, supertokens_user_id="secret-player", email="player@secrets.test")
    outsider = await make_user(db, supertokens_user_id="secret-other", email="other@secrets.test")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = await make_member(db, campaign_id=campaign.id, user_id=player.id)
    other = await make_member(db, campaign_id=campaign.id, user_id=outsider.id)
    return build_member(campaign_id=campaign.id, user_id=owner.id), member, other


async def test_visibility_and_scope(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
) -> None:
    owner, member, other = members
    entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id, slug="parent")
    wrong_entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id, slug="wrong")
    secret = await make_secret(db, entity_type=entity_type, entity_id=entity.id, audience_user_ids=[member.user_id])
    for requester, expected in [(owner, [secret]), (member, [secret]), (other, [])]:
        assert await secret_service.get_secret_entity(db, entity_type, entity.slug, requester) is entity
        assert await secret_service.list_secrets(db, entity_type, entity.id, requester) == expected
        assert await secret_service.get_secret(db, entity_type, entity.id, secret.id, requester) == (
            secret if expected else None
        )
        assert await secret_service.list_secrets(db, entity_type, wrong_entity.id, requester) == []
        assert await secret_service.get_secret(db, entity_type, wrong_entity.id, secret.id, requester) is None
    other_campaign = await make_campaign(db, owner_id=owner.user_id, slug_id="11223344")
    other_member = build_member(campaign_id=other_campaign.id, user_id=owner.user_id)
    assert await secret_service.get_secret_entity(db, entity_type, entity.slug, other_member) is None
    assert await secret_service.list_secrets(db, entity_type, entity.id, other_member) == []
    assert await secret_service.get_secret(db, entity_type, entity.id, secret.id, other_member) is None


@pytest.mark.parametrize("secret_restricted,listed", [(False, False), (True, True), (True, False)])
async def test_hidden_parent_hides_all_secrets(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
    secret_restricted: bool,
    listed: bool,
) -> None:
    owner, member, _ = members
    entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id, restricted=True)
    secret = await make_secret(
        db,
        entity_type=entity_type,
        entity_id=entity.id,
        restricted=secret_restricted,
        audience_user_ids=[member.user_id] if listed else [],
    )
    assert await secret_service.get_secret_entity(db, entity_type, entity.slug, member) is None
    assert await secret_service.list_secrets(db, entity_type, entity.id, member) == []
    assert await secret_service.get_secret(db, entity_type, entity.id, secret.id, member) is None
    assert await secret_service.list_secrets(db, entity_type, entity.id, owner) == [secret]


async def test_defaults_audience_changes_and_parent_timestamp(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
) -> None:
    owner, member, other = members
    entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id)
    original_updated_at = entity.updated_at
    owner_secret = await secret_service.create_secret(db, entity_type, entity, owner, content="Owner")
    assert owner_secret.restricted and owner_secret.audience_user_ids == []
    secret = await secret_service.create_secret(db, entity_type, entity, member, content="Player", title="Title")
    assert secret.restricted and secret.audience_user_ids == [member.user_id]
    await secret_service.update_secret(db, secret, member, audience_user_ids=[member.user_id, other.user_id])
    assert await secret_service.get_secret(db, entity_type, entity.id, secret.id, other) is secret
    await secret_service.update_secret(db, secret, other, title=None, content="Edited by another player")
    assert secret.title is None and secret.content == "Edited by another player"
    with pytest.raises(AudienceValidationError):
        await secret_service.update_secret(db, secret, member, audience_user_ids=[other.user_id])
    await secret_service.update_secret(db, secret, member, restricted=False, audience_user_ids=[])
    await secret_service.update_secret(db, secret, member, restricted=True)
    assert secret.audience_user_ids == [member.user_id]
    await secret_service.delete_secret(db, secret)
    await db.refresh(entity)
    assert entity.updated_at == original_updated_at
    assert await secret_service.get_secret(db, entity_type, entity.id, secret.id, owner) is None


async def test_audience_can_include_member_who_cannot_see_parent(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
) -> None:
    owner, member, _ = members
    entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id, restricted=True)
    secret = await secret_service.create_secret(
        db, entity_type, entity, owner, content="Hidden", audience_user_ids=[member.user_id]
    )
    assert secret.audience_user_ids == [member.user_id]
    assert await secret_service.list_secrets(db, entity_type, entity.id, member) == []


async def test_parent_deletion_cascades(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
) -> None:
    owner, _, _ = members
    entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id)
    secret = await make_secret(db, entity_type=entity_type, entity_id=entity.id)
    model, _ = SECRET_ENTITY_MAPPING[entity_type]
    await db.execute(delete(model).where(model.id == entity.id))
    assert await db.scalar(select(Secret.id).where(Secret.id == secret.id)) is None


async def test_list_order(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
) -> None:
    owner, _, _ = members
    entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id)
    first = await make_secret(db, entity_type=entity_type, entity_id=entity.id)
    second = await make_secret(db, entity_type=entity_type, entity_id=entity.id)
    first.id, second.id = uuid.UUID(int=2), uuid.UUID(int=1)
    second.created_at = first.created_at
    await db.flush()
    assert await secret_service.list_secrets(db, entity_type, entity.id, owner) == [second, first]


async def test_visible_restricted_parent_allows_secret_access(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
) -> None:
    owner, member, _ = members
    entity = await ENTITY_FACTORIES[entity_type](
        db,
        campaign_id=owner.campaign_id,
        restricted=True,
        audience_user_ids=[member.user_id],
    )
    secret = await make_secret(db, entity_type=entity_type, entity_id=entity.id, audience_user_ids=[member.user_id])
    assert await secret_service.get_secret_entity(db, entity_type, entity.slug, member) is entity
    assert await secret_service.get_secret(db, entity_type, entity.id, secret.id, member) is secret
    assert await secret_service.list_secrets(db, entity_type, entity.id, member) == [secret]


@pytest.mark.parametrize("parent_count", [0, 2])
async def test_exactly_one_parent_constraint(
    db: AsyncSession,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
    parent_count: int,
) -> None:
    owner, _, _ = members
    character = await make_character(db, campaign_id=owner.campaign_id)
    item = await make_item(db, campaign_id=owner.campaign_id)
    with pytest.raises(IntegrityError, match="ck_secrets_exactly_one_entity"), db.no_autoflush:
        async with db.begin_nested():
            db.add(
                Secret(
                    content="Invalid parent count",
                    character_id=character.id if parent_count else None,
                    item_id=item.id if parent_count else None,
                )
            )
            await db.flush()


async def test_nonmember_audience_is_rejected(
    db: AsyncSession,
    entity_type: SecretEntityType,
    members: tuple[CampaignMember, CampaignMember, CampaignMember],
) -> None:
    owner, _, _ = members
    entity = await ENTITY_FACTORIES[entity_type](db, campaign_id=owner.campaign_id)
    with pytest.raises(AudienceValidationError):
        await secret_service.create_secret(
            db, entity_type, entity, owner, content="Text", audience_user_ids=[uuid.uuid4()]
        )
    secret = await secret_service.create_secret(db, entity_type, entity, owner, content="Text", title="Title")
    with pytest.raises(AudienceValidationError):
        await secret_service.update_secret(db, secret, owner, audience_user_ids=[uuid.uuid4()])
    await secret_service.update_secret(db, secret, owner)
    assert secret.title == "Title" and secret.content == "Text"
    assert secret.restricted and secret.audience_user_ids == []

from sqlalchemy.ext.asyncio import AsyncSession

from api.models import MemberRole
from api.services import items as item_service
from api.services import tags as tag_service
from tests.helpers import build_member, make_campaign, make_user


async def test_non_gm_does_not_see_tags_only_on_restricted_entities(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="tags-owner", email="tags-owner@example.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    await item_service.create_item(
        db,
        campaign_id=campaign.id,
        slug="public",
        name="Public",
        description=None,
        restricted=False,
        tags=["public-tag"],
    )
    await item_service.create_item(
        db,
        campaign_id=campaign.id,
        slug="secret",
        name="Secret",
        description=None,
        restricted=True,
        tags=["secret-tag"],
    )

    gm_tags = await tag_service.list_campaign_tags(db, campaign.id, build_member(role=MemberRole.GM))
    player_tags = await tag_service.list_campaign_tags(db, campaign.id, build_member(role=MemberRole.PLAYER))

    assert "secret-tag" in gm_tags
    assert "public-tag" in gm_tags
    assert player_tags == ["public-tag"]


async def test_restricted_entity_tags_are_visible_only_to_players_in_audience(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="tags-audience-owner", email="tags-audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="tags-audience-player", email="tags-audience-player@test.com")
    other_player = await make_user(db, supertokens_user_id="tags-other-player", email="tags-other-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    audience_member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    excluded_member = build_member(campaign_id=campaign.id, user_id=other_player.id, role=MemberRole.PLAYER)
    await item_service.create_item(
        db,
        campaign.id,
        slug="shared",
        name="Shared",
        description=None,
        restricted=True,
        audience_user_ids=[player.id],
        tags=["shared-tag"],
    )

    audience_tags = await tag_service.list_campaign_tags(db, campaign.id, audience_member)
    excluded_tags = await tag_service.list_campaign_tags(db, campaign.id, excluded_member)

    assert audience_tags == ["shared-tag"]
    assert excluded_tags == []

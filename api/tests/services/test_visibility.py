from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import Character, MemberRole
from api.services.common.visibility import apply_visibility_filter
from tests.helpers import build_member, make_campaign, make_character, make_user


async def test_apply_visibility_filter_gm_sees_restricted_row_with_empty_audience(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-vis-gm", email="svc-vis-gm@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="visg0001")
    restricted = await make_character(
        db,
        campaign_id=campaign.id,
        slug="secret-npc",
        restricted=True,
        audience_user_ids=[],
    )
    await db.commit()

    member = build_member(campaign_id=campaign.id, user_id=user.id, role=MemberRole.GM)
    query = apply_visibility_filter(select(Character).where(Character.campaign_id == campaign.id), Character, member)
    result = list(await db.scalars(query))

    assert restricted.id in [character.id for character in result]


async def test_apply_visibility_filter_player_excludes_restricted_rows(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-vis-player", email="svc-vis-player@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="visp0001")
    player = await make_user(db, supertokens_user_id="vis-excluded", email="vis-excluded@test.com")
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    await make_character(
        db,
        campaign_id=campaign.id,
        slug="secret-npc",
        restricted=True,
        audience_user_ids=[user.id],
    )
    await db.commit()

    query = apply_visibility_filter(select(Character).where(Character.campaign_id == campaign.id), Character, member)
    result = list(await db.scalars(query))
    assert result == []


async def test_apply_visibility_filter_player_in_audience_sees_restricted_row(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="vis-owner", email="vis-owner@test.com")
    player = await make_user(db, supertokens_user_id="vis-player", email="vis-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    character = await make_character(db, campaign_id=campaign.id, restricted=True, audience_user_ids=[player.id])

    query = apply_visibility_filter(select(Character).where(Character.campaign_id == campaign.id), Character, member)

    assert list(await db.scalars(query)) == [character]


async def test_apply_visibility_filter_player_sees_unrestricted_row_regardless_of_audience(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="vis-public-owner", email="vis-public-owner@test.com")
    player = await make_user(db, supertokens_user_id="vis-public-player", email="vis-public-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    character = await make_character(db, campaign_id=campaign.id, restricted=False, audience_user_ids=[owner.id])

    query = apply_visibility_filter(select(Character).where(Character.campaign_id == campaign.id), Character, member)

    assert list(await db.scalars(query)) == [character]

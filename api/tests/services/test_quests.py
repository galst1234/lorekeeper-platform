import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import MemberRole, QuestStatus
from api.services import quests as quest_service
from api.services.quests import QuestSlugConflictError
from tests.helpers import build_member, make_campaign, make_quest, make_user

# --- list_quests ---


async def test_list_quests_empty(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-list-empty", email="svc-qst-list-empty@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstl0001")
    result = await quest_service.list_quests(db, campaign.id, build_member(role=MemberRole.GM))
    assert result == []


async def test_list_quests_returns_all(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-list-all", email="svc-qst-list-all@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstl0002")
    rescue = await make_quest(db, campaign_id=campaign.id, slug="rescue", title="Rescue")
    escort = await make_quest(db, campaign_id=campaign.id, slug="escort", title="Escort")
    result = await quest_service.list_quests(db, campaign.id, build_member(role=MemberRole.GM))
    ids = [quest.id for quest in result]
    assert rescue.id in ids
    assert escort.id in ids


async def test_list_quests_ordered_by_title_case_insensitively(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-list-ord", email="svc-qst-list-ord@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstl0003")
    zebra_hunt = await make_quest(db, campaign_id=campaign.id, slug="zebra-hunt", title="Zebra Hunt")
    lowercase_banquet = await make_quest(db, campaign_id=campaign.id, slug="banquet", title="banquet")
    apple_harvest = await make_quest(db, campaign_id=campaign.id, slug="apple-harvest", title="Apple Harvest")
    result = await quest_service.list_quests(db, campaign.id, build_member(role=MemberRole.GM))
    assert [quest.id for quest in result] == [apple_harvest.id, lowercase_banquet.id, zebra_hunt.id]


async def test_list_quests_excludes_other_campaign(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-list-iso", email="svc-qst-list-iso@test.com")
    campaign_a = await make_campaign(db, owner_id=user.id, slug_id="qstla001")
    campaign_b = await make_campaign(db, owner_id=user.id, slug_id="qstlb001")
    await make_quest(db, campaign_id=campaign_b.id, title="Other")
    result = await quest_service.list_quests(db, campaign_a.id, build_member(role=MemberRole.GM))
    assert result == []


# --- create_quest ---


async def test_create_quest_persists(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-cr-ok", email="svc-qst-cr-ok@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstc0001")
    quest = await quest_service.create_quest(
        db,
        campaign_id=campaign.id,
        slug="rescue-the-miller",
        title="Rescue the Miller",
        description="Goblins took him.",
    )
    assert quest.slug == "rescue-the-miller"
    assert quest.title == "Rescue the Miller"
    assert quest.description == "Goblins took him."
    assert quest.campaign_id == campaign.id
    assert quest.id is not None
    assert quest.restricted is False


async def test_create_quest_status_defaults_to_active(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-cr-default", email="svc-qst-cr-default@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstc0005")
    quest = await quest_service.create_quest(
        db,
        campaign_id=campaign.id,
        slug="rescue",
        title="Rescue",
        description=None,
    )
    assert quest.status == QuestStatus.ACTIVE


async def test_create_quest_with_status_persists(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-cr-status", email="svc-qst-cr-status@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstc0006")
    quest = await quest_service.create_quest(
        db,
        campaign_id=campaign.id,
        slug="rescue",
        title="Rescue",
        description=None,
        status=QuestStatus.FAILED,
    )
    await db.refresh(quest)
    assert quest.status == QuestStatus.FAILED


async def test_create_quest_restricted_true_persists(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-cr-restr", email="svc-qst-cr-restr@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstc0004")
    quest = await quest_service.create_quest(
        db,
        campaign_id=campaign.id,
        slug="secret",
        title="Secret Quest",
        description=None,
        restricted=True,
    )
    assert quest.restricted is True


async def test_create_quest_no_description(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-cr-nodesc", email="svc-qst-cr-nodesc@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstc0002")
    quest = await quest_service.create_quest(
        db,
        campaign_id=campaign.id,
        slug="escort",
        title="Escort",
        description=None,
    )
    assert quest.description is None


async def test_create_quest_slug_conflict_raises(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-cr-conflict", email="svc-qst-cr-conflict@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstc0003")
    await quest_service.create_quest(
        db,
        campaign_id=campaign.id,
        slug="rescue",
        title="Rescue",
        description=None,
    )
    with pytest.raises(QuestSlugConflictError):
        await quest_service.create_quest(
            db,
            campaign_id=campaign.id,
            slug="rescue",
            title="Another Rescue",
            description=None,
        )


async def test_create_quest_same_slug_different_campaigns_ok(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-cr-xcamp", email="svc-qst-cr-xcamp@test.com")
    campaign_a = await make_campaign(db, owner_id=user.id, slug_id="qstca001")
    campaign_b = await make_campaign(db, owner_id=user.id, slug_id="qstcb001")
    await quest_service.create_quest(
        db,
        campaign_id=campaign_a.id,
        slug="rescue",
        title="Rescue",
        description=None,
    )
    quest = await quest_service.create_quest(
        db,
        campaign_id=campaign_b.id,
        slug="rescue",
        title="Rescue",
        description=None,
    )
    assert quest.slug == "rescue"


# --- get_quest_by_slug ---


async def test_get_quest_by_slug_found(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-gbs-ok", email="svc-qst-gbs-ok@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qsts0001")
    await make_quest(db, campaign_id=campaign.id, slug="rescue")
    result = await quest_service.get_quest_by_slug(db, campaign.id, "rescue", build_member(role=MemberRole.GM))
    assert result is not None
    assert result.slug == "rescue"


async def test_get_quest_by_slug_not_found(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-gbs-404", email="svc-qst-gbs-404@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qsts0002")
    result = await quest_service.get_quest_by_slug(db, campaign.id, "nonexistent", build_member(role=MemberRole.GM))
    assert result is None


async def test_get_quest_by_slug_wrong_campaign_returns_none(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-gbs-iso", email="svc-qst-gbs-iso@test.com")
    campaign_a = await make_campaign(db, owner_id=user.id, slug_id="qstga001")
    campaign_b = await make_campaign(db, owner_id=user.id, slug_id="qstgb001")
    await make_quest(db, campaign_id=campaign_b.id, slug="rescue")
    result = await quest_service.get_quest_by_slug(db, campaign_a.id, "rescue", build_member(role=MemberRole.GM))
    assert result is None


# --- update_quest ---


async def test_update_quest_title(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-upd-title", email="svc-qst-upd-title@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstp0001")
    quest = await make_quest(db, campaign_id=campaign.id, title="Old Title")
    updated = await quest_service.update_quest(db, quest, title="New Title")
    assert updated.title == "New Title"


async def test_update_quest_description(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-upd-desc", email="svc-qst-upd-desc@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstp0002")
    quest = await make_quest(db, campaign_id=campaign.id, description="Old description")
    updated = await quest_service.update_quest(db, quest, description="New description")
    assert updated.description == "New description"


async def test_update_quest_status(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-upd-status", email="svc-qst-upd-status@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstp0003")
    quest = await make_quest(db, campaign_id=campaign.id)
    await quest_service.update_quest(db, quest, status=QuestStatus.COMPLETED)
    await db.refresh(quest)
    assert quest.status == QuestStatus.COMPLETED


async def test_update_quest_missing_fields_unchanged(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-upd-miss", email="svc-qst-upd-miss@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstp0004")
    quest = await make_quest(
        db,
        campaign_id=campaign.id,
        title="Keep Me",
        description="Also keep",
        status=QuestStatus.ABANDONED,
    )
    updated = await quest_service.update_quest(db, quest, description="Changed")
    assert updated.title == "Keep Me"
    assert updated.description == "Changed"
    assert updated.status == QuestStatus.ABANDONED


async def test_update_quest_restricted_toggles(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-upd-restr", email="svc-qst-upd-restr@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstp0005")
    quest = await make_quest(db, campaign_id=campaign.id, restricted=False)
    updated = await quest_service.update_quest(db, quest, restricted=True)
    assert updated.restricted is True


# --- visibility ---


async def test_list_quests_includes_restricted_for_audience_member(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    quest = await make_quest(
        db,
        campaign_id=campaign.id,
        slug="shared",
        restricted=True,
        audience_user_ids=[player.id],
    )

    result = await quest_service.list_quests(db, campaign.id, member)

    assert result == [quest]


async def test_get_quest_includes_restricted_for_audience_member(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    quest = await make_quest(
        db,
        campaign_id=campaign.id,
        slug="shared",
        restricted=True,
        audience_user_ids=[player.id],
    )

    result = await quest_service.get_quest_by_slug(db, campaign.id, "shared", member)

    assert result == quest


async def test_create_quest_persists_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)

    quest = await quest_service.create_quest(
        db,
        campaign_id=campaign.id,
        slug="shared",
        title="Shared",
        description=None,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await db.refresh(quest)
    assert quest.audience_user_ids == [player.id]


async def test_update_quest_replaces_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    quest = await make_quest(
        db,
        campaign_id=campaign.id,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await quest_service.update_quest(db, quest, audience_user_ids=[owner.id])

    await db.refresh(quest)
    assert quest.audience_user_ids == [owner.id]


async def test_update_quest_preserves_when_omitted_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    quest = await make_quest(
        db,
        campaign_id=campaign.id,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await quest_service.update_quest(db, quest, description="Updated")

    await db.refresh(quest)
    assert quest.audience_user_ids == [player.id]


async def test_update_quest_clears_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    quest = await make_quest(
        db,
        campaign_id=campaign.id,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await quest_service.update_quest(db, quest, audience_user_ids=[])

    await db.refresh(quest)
    assert quest.audience_user_ids == []


async def test_list_quests_excludes_restricted_for_player(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-vis-list-p", email="svc-qst-vis-list-p@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstv0001")
    await make_quest(db, campaign_id=campaign.id, slug="public", title="Public")
    await make_quest(db, campaign_id=campaign.id, slug="secret", title="Secret", restricted=True)
    result = await quest_service.list_quests(db, campaign.id, build_member(role=MemberRole.PLAYER))
    assert len(result) == 1
    assert result[0].slug == "public"


async def test_list_quests_includes_restricted_for_gm(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-vis-list-g", email="svc-qst-vis-list-g@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstv0002")
    secret = await make_quest(db, campaign_id=campaign.id, slug="secret", title="Secret", restricted=True)
    result = await quest_service.list_quests(db, campaign.id, build_member(role=MemberRole.GM))
    assert secret.id in [quest.id for quest in result]


async def test_get_quest_by_slug_restricted_returns_none_for_player(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-vis-get-p", email="svc-qst-vis-get-p@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstv0003")
    await make_quest(db, campaign_id=campaign.id, slug="secret", restricted=True)
    result = await quest_service.get_quest_by_slug(db, campaign.id, "secret", build_member(role=MemberRole.PLAYER))
    assert result is None


async def test_get_quest_by_slug_restricted_returns_value_for_gm(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-vis-get-g", email="svc-qst-vis-get-g@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstv0004")
    await make_quest(db, campaign_id=campaign.id, slug="secret", restricted=True)
    result = await quest_service.get_quest_by_slug(db, campaign.id, "secret", build_member(role=MemberRole.GM))
    assert result is not None


# --- delete_quest ---


async def test_delete_quest_removes_record(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-qst-del-ok", email="svc-qst-del-ok@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="qstd0001")
    quest = await make_quest(db, campaign_id=campaign.id)
    quest_slug = quest.slug
    await quest_service.delete_quest(db, quest)
    result = await quest_service.get_quest_by_slug(db, campaign.id, quest_slug, build_member(role=MemberRole.GM))
    assert result is None

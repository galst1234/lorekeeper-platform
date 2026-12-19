import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import Campaign, MemberRole, QuestGroup
from api.services import quest_groups, quests
from api.services.quest_groups import QuestGroupData, QuestGroupValidationError, QuestSubgroupData
from tests.helpers import build_member, make_campaign, make_quest, make_quest_group, make_user


@pytest.fixture
async def campaign(db: AsyncSession) -> Campaign:
    owner = await make_user(db, supertokens_user_id="groups-owner", email="groups-owner@test.com")
    return await make_campaign(db, owner_id=owner.id)


async def test_replace_creates_orders_renames_and_reparents(db: AsyncSession, campaign: Campaign) -> None:
    original = await quest_groups.replace_quest_groups(
        db,
        campaign.id,
        [
            QuestGroupData(
                name="Act One", subgroups=[QuestSubgroupData(name="First"), QuestSubgroupData(name="Second")]
            ),
            QuestGroupData(name="Act Two"),
        ],
    )
    first, second = original
    assert first.group.name == "Act One"
    quest = await make_quest(db, campaign_id=campaign.id, group_id=first.subgroups[0].id)
    result = await quest_groups.replace_quest_groups(
        db,
        campaign.id,
        [
            QuestGroupData(
                id=second.group.id,
                name="Renamed",
                subgroups=[
                    QuestSubgroupData(id=first.subgroups[1].id, name="Second"),
                    QuestSubgroupData(id=first.subgroups[0].id, name="Moved"),
                ],
            ),
        ],
    )
    assert result[0].group.id == second.group.id
    assert result[0].group.name == "Renamed"
    assert [group.name for group in result[0].subgroups] == ["Second", "Moved"]
    await db.refresh(quest)
    assert quest.group_id == first.subgroups[0].id
    stored = list(await db.scalars(select(QuestGroup).where(QuestGroup.campaign_id == campaign.id)))
    assert len(stored) == 3
    assert [
        (group.name, group.position)
        for group in sorted(stored, key=lambda group: (group.parent_id is not None, group.position))
    ] == [("Renamed", 0), ("Second", 0), ("Moved", 1)]


async def test_delete_groups_ungroups_main_and_subgroup_quests(db: AsyncSession, campaign: Campaign) -> None:
    main = await make_quest_group(db, campaign_id=campaign.id)
    subgroup = await make_quest_group(db, campaign_id=campaign.id, parent_id=main.id)
    main_quest = await make_quest(db, campaign_id=campaign.id, slug="main", group_id=main.id)
    sub_quest = await make_quest(db, campaign_id=campaign.id, slug="sub", group_id=subgroup.id)
    assert await quest_groups.replace_quest_groups(db, campaign.id, []) == []
    await db.refresh(main_quest)
    await db.refresh(sub_quest)
    assert main_quest.group_id is None
    assert sub_quest.group_id is None


async def test_visibility_filters_empty_hidden_and_other_campaign_groups(db: AsyncSession, campaign: Campaign) -> None:
    main = await make_quest_group(db, campaign_id=campaign.id, name="Main", position=1)
    empty = await make_quest_group(db, campaign_id=campaign.id, name="Empty", position=0)
    public = await make_quest_group(db, campaign_id=campaign.id, parent_id=main.id, name="Public", position=2)
    shared = await make_quest_group(db, campaign_id=campaign.id, parent_id=main.id, name="Shared", position=1)
    hidden = await make_quest_group(db, campaign_id=campaign.id, parent_id=main.id, name="Hidden", position=0)
    hidden_main = await make_quest_group(db, campaign_id=campaign.id, name="Hidden main", position=2)
    direct = await make_quest_group(db, campaign_id=campaign.id, name="Direct", position=3)
    player = build_member(campaign_id=campaign.id, role=MemberRole.PLAYER)
    await make_quest(db, campaign_id=campaign.id, slug="public", group_id=public.id)
    await make_quest(
        db,
        campaign_id=campaign.id,
        slug="shared",
        group_id=shared.id,
        restricted=True,
        audience_user_ids=[player.user_id],
    )
    await make_quest(db, campaign_id=campaign.id, slug="hidden", group_id=hidden.id, restricted=True)
    await make_quest(db, campaign_id=campaign.id, slug="hidden-main", group_id=hidden_main.id, restricted=True)
    await make_quest(db, campaign_id=campaign.id, slug="direct", group_id=direct.id)
    other_campaign = await make_campaign(db, owner_id=campaign.owner_id, slug_id="other123")
    await make_quest_group(db, campaign_id=other_campaign.id)
    visible = await quest_groups.list_quest_groups(db, campaign.id, player)
    assert [item.group.id for item in visible] == [main.id, direct.id]
    assert [group.id for group in visible[0].subgroups] == [shared.id, public.id]
    all_groups = await quest_groups.list_quest_groups(db, campaign.id, build_member())
    assert [item.group.id for item in all_groups] == [empty.id, main.id, hidden_main.id, direct.id]
    assert [group.id for group in all_groups[1].subgroups] == [hidden.id, shared.id, public.id]


@pytest.mark.parametrize("invalid_kind", ["unknown", "foreign", "duplicate"])
async def test_invalid_tree_ids_leave_existing_configuration_unchanged(
    db: AsyncSession, campaign: Campaign, invalid_kind: str
) -> None:
    existing = await make_quest_group(db, campaign_id=campaign.id)
    invalid_id = uuid.uuid4()
    if invalid_kind == "foreign":
        other_campaign = await make_campaign(db, owner_id=campaign.owner_id, slug_id="other123")
        invalid_id = (await make_quest_group(db, campaign_id=other_campaign.id)).id
    if invalid_kind == "duplicate":
        invalid_id = existing.id
    with pytest.raises(QuestGroupValidationError):
        await quest_groups.replace_quest_groups(
            db,
            campaign.id,
            [
                QuestGroupData(
                    id=existing.id, name="Changed", subgroups=[QuestSubgroupData(id=invalid_id, name="Invalid")]
                )
            ],
        )
    await db.refresh(existing)
    assert existing.name == "Act One"


async def test_group_assignment_creation_patch_omission_and_null(db: AsyncSession, campaign: Campaign) -> None:
    main = await make_quest_group(db, campaign_id=campaign.id)
    subgroup = await make_quest_group(db, campaign_id=campaign.id, parent_id=main.id)
    quest = await quests.create_quest(db, campaign.id, "quest", "Quest", None, group_id=main.id)
    assert quest.group_id == main.id
    await quests.update_quest(db, quest, group_id=subgroup.id)
    assert quest.group_id == subgroup.id
    await quests.update_quest(db, quest, title="Renamed")
    assert quest.group_id == subgroup.id
    await quests.update_quest(db, quest, group_id=None)
    assert quest.group_id is None


@pytest.mark.parametrize("foreign", [False, True])
async def test_quest_rejects_invalid_group_on_create_and_patch(
    db: AsyncSession, campaign: Campaign, foreign: bool
) -> None:
    group_id = uuid.uuid4()
    if foreign:
        other_campaign = await make_campaign(db, owner_id=campaign.owner_id, slug_id="other123")
        group_id = (await make_quest_group(db, campaign_id=other_campaign.id)).id
    with pytest.raises(QuestGroupValidationError):
        await quests.create_quest(db, campaign.id, "invalid", "Invalid", None, group_id=group_id)
    quest = await make_quest(db, campaign_id=campaign.id)
    with pytest.raises(QuestGroupValidationError):
        await quests.update_quest(db, quest, title="Invalid", group_id=group_id)
    await db.refresh(quest)
    assert quest.group_id is None
    assert quest.title == "Test Quest"

import uuid
from dataclasses import dataclass, field

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import Campaign, CampaignMember, MemberRole, Quest, QuestGroup
from api.services.common.visibility import apply_visibility_filter


@dataclass(kw_only=True)
class QuestSubgroupData:
    name: str
    id: uuid.UUID | None = None


@dataclass(kw_only=True)
class QuestGroupData(QuestSubgroupData):
    subgroups: list[QuestSubgroupData] = field(default_factory=list)


@dataclass
class QuestGroupTree:
    group: QuestGroup
    subgroups: list[QuestGroup]


class QuestGroupValidationError(Exception):
    pass


def _build_tree(groups: list[QuestGroup], visible_group_ids: set[uuid.UUID] | None = None) -> list[QuestGroupTree]:
    children: dict[uuid.UUID, list[QuestGroup]] = {}
    for group in groups:
        if group.parent_id is not None and (visible_group_ids is None or group.id in visible_group_ids):
            children.setdefault(group.parent_id, []).append(group)
    return [
        QuestGroupTree(group=group, subgroups=children.get(group.id, []))
        for group in groups
        if group.parent_id is None
        and (visible_group_ids is None or group.id in visible_group_ids or children.get(group.id))
    ]


async def list_quest_groups(
    db: AsyncSession, campaign_id: uuid.UUID, requester: CampaignMember
) -> list[QuestGroupTree]:
    groups = list(
        await db.scalars(select(QuestGroup).where(QuestGroup.campaign_id == campaign_id).order_by(QuestGroup.position))
    )
    visible_group_ids = None
    if requester.role != MemberRole.GM:
        query = select(Quest.group_id).where(Quest.campaign_id == campaign_id, Quest.group_id.is_not(None))
        visible_group_ids = set(await db.scalars(apply_visibility_filter(query, Quest, requester)))
    return _build_tree(groups, visible_group_ids)


async def validate_quest_group(db: AsyncSession, campaign_id: uuid.UUID, group_id: uuid.UUID | None) -> None:
    if group_id is not None:
        group = await db.scalar(
            select(QuestGroup.id).where(QuestGroup.id == group_id, QuestGroup.campaign_id == campaign_id)
        )
        if group is None:
            raise QuestGroupValidationError("Quest group does not belong to this campaign")


async def replace_quest_groups(
    db: AsyncSession, campaign_id: uuid.UUID, groups: list[QuestGroupData]
) -> list[QuestGroupTree]:
    await db.scalar(select(Campaign.id).where(Campaign.id == campaign_id).with_for_update())
    existing = {
        group.id: group for group in await db.scalars(select(QuestGroup).where(QuestGroup.campaign_id == campaign_id))
    }
    submitted_ids = [item.id for group in groups for item in [group, *group.subgroups] if item.id is not None]
    if len(submitted_ids) != len(set(submitted_ids)):
        raise QuestGroupValidationError("Quest group IDs must not appear more than once")
    if any(group_id not in existing for group_id in submitted_ids):
        raise QuestGroupValidationError("Quest group does not belong to this campaign")

    saved: list[QuestGroup] = []
    for position, group in enumerate(groups):
        main_group = _save_group(db, existing, campaign_id, group, None, position)
        saved.append(main_group)
        await db.flush()
        for subgroup_position, subgroup in enumerate(group.subgroups):
            saved.append(_save_group(db, existing, campaign_id, subgroup, main_group.id, subgroup_position))
    await db.flush()
    omitted_ids = set(existing) - set(submitted_ids)
    if omitted_ids:
        await db.execute(delete(QuestGroup).where(QuestGroup.id.in_(omitted_ids)))
    await db.commit()
    return _build_tree(sorted(saved, key=lambda group: group.position))


def _save_group(
    db: AsyncSession,
    existing: dict[uuid.UUID, QuestGroup],
    campaign_id: uuid.UUID,
    item: QuestSubgroupData,
    parent_id: uuid.UUID | None,
    position: int,
) -> QuestGroup:
    group = existing[item.id] if item.id is not None else QuestGroup(campaign_id=campaign_id)
    group.name = item.name
    group.parent_id = parent_id
    group.position = position
    db.add(group)
    return group

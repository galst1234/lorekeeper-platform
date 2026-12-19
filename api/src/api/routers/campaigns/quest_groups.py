import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, JsonValue, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from api.database import get_db
from api.models import Campaign, CampaignMember
from api.routers._openapi import FORBIDDEN, NOT_FOUND, UNAUTHENTICATED
from api.routers.campaigns.dependencies import require_campaign_member, require_campaign_owner
from api.services import quest_groups as quest_group_service
from api.services.quest_groups import QuestGroupValidationError

router = APIRouter(prefix="/quest-groups", tags=["Quest Groups"])

GROUP_EXAMPLE: dict[str, JsonValue] = {"id": "b5d3c2e1-f406-489a-bcde-f01234567890", "name": "Act One"}
SUBGROUP_EXAMPLE: dict[str, JsonValue] = {"id": "c5d3c2e1-f406-489a-bcde-f01234567890", "name": "Main Quests"}


class QuestSubgroupInput(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_extra={"example": SUBGROUP_EXAMPLE})

    id: uuid.UUID | None = None
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class QuestGroupInput(QuestSubgroupInput):
    model_config = ConfigDict(json_schema_extra={"example": {**GROUP_EXAMPLE, "subgroups": [SUBGROUP_EXAMPLE]}})

    subgroups: list[QuestSubgroupInput] = Field(default_factory=list)


class QuestSubgroupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, json_schema_extra={"example": SUBGROUP_EXAMPLE})

    id: uuid.UUID
    name: str


class QuestGroupResponse(QuestSubgroupResponse):
    model_config = ConfigDict(json_schema_extra={"example": {**GROUP_EXAMPLE, "subgroups": [SUBGROUP_EXAMPLE]}})

    subgroups: list[QuestSubgroupResponse]


TREE_EXAMPLE: dict[str, JsonValue] = {"groups": [{**GROUP_EXAMPLE, "subgroups": [SUBGROUP_EXAMPLE]}]}


class QuestGroupsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_extra={"example": TREE_EXAMPLE})

    groups: list[QuestGroupInput]


class QuestGroupsResponse(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": TREE_EXAMPLE})

    groups: list[QuestGroupResponse]


def _to_response(groups: list[quest_group_service.QuestGroupTree]) -> QuestGroupsResponse:
    return QuestGroupsResponse(
        groups=[
            QuestGroupResponse(
                id=item.group.id,
                name=item.group.name,
                subgroups=[QuestSubgroupResponse.model_validate(subgroup) for subgroup in item.subgroups],
            )
            for item in groups
        ]
    )


@router.get(
    "",
    summary="List ordered quest groups visible to the requester",
    description="GMs see all groups. Other members see only groups with visible quests, including their ancestors.",
    responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND,
)
async def list_quest_groups(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> QuestGroupsResponse:
    groups = await quest_group_service.list_quest_groups(db, member.campaign_id, member)
    return _to_response(groups)


@router.put(
    "",
    summary="Replace the campaign's ordered quest group tree",
    description=(
        "GM only. Supports main groups and one level of subgroups. Existing IDs retain identity; omitted IDs are "
        "deleted and their quests become ungrouped. Items without IDs are created. Payload order sets display order."
    ),
    responses=UNAUTHENTICATED
    | FORBIDDEN
    | NOT_FOUND
    | {422: {"description": "Invalid names, duplicate or unknown group IDs"}},
)
async def replace_quest_groups(
    campaign: Annotated[Campaign, Depends(require_campaign_owner)],
    body: QuestGroupsRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> QuestGroupsResponse:
    submitted_groups = [
        quest_group_service.QuestGroupData(
            id=group.id,
            name=group.name,
            subgroups=[
                quest_group_service.QuestSubgroupData(id=subgroup.id, name=subgroup.name)
                for subgroup in group.subgroups
            ],
        )
        for group in body.groups
    ]
    try:
        groups = await quest_group_service.replace_quest_groups(db, campaign.id, submitted_groups)
    except QuestGroupValidationError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return _to_response(groups)

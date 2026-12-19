import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import MISSING, ConfigDict, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from api.database import get_db
from api.models import CampaignMember, Quest, QuestStatus
from api.routers._openapi import CONFLICT, FORBIDDEN, INVALID_QUEST_GROUP_OR_AUDIENCE, NOT_FOUND, UNAUTHENTICATED
from api.routers.campaigns.dependencies import require_campaign_member
from api.routers.common.campaign_entity import (
    CampaignEntityCreateModel,
    CampaignEntityPatchModel,
    CampaignEntityResponse,
)
from api.services import quests as quest_service
from api.services.common import audience as audience_service
from api.services.common.audience import AudienceValidationError
from api.services.quest_groups import QuestGroupValidationError
from api.services.quests import QuestSlugConflictError

router = APIRouter(prefix="/quests", tags=["Quests"])

_NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class QuestResponse(CampaignEntityResponse):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "a4c2b1d0-e3f5-4789-abcd-ef0123456789",
                "slug": "rescue-the-miller",
                "title": "Rescue the Miller",
                "description": "The miller was taken by goblins on the road to Whisperwood.",
                "status": "active",
                "group_id": None,
                "restricted": False,
                "tags": ["main-quest"],
                "audience_user_ids": [],
                "created_at": "2024-01-15T10:00:00Z",
                "updated_at": "2024-01-15T10:00:00Z",
            }
        }
    )

    title: str
    group_id: uuid.UUID | None
    description: str | None
    status: QuestStatus


class CreateQuestRequest(CampaignEntityCreateModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "slug": "rescue-the-miller",
                "title": "Rescue the Miller",
                "description": "The miller was taken by goblins on the road to Whisperwood.",
                "status": "active",
                "group_id": None,
                "tags": ["main-quest"],
                "audience_user_ids": [],
            }
        }
    )

    title: _NonEmptyStr
    group_id: uuid.UUID | None = None
    description: str | None = None
    status: QuestStatus = QuestStatus.ACTIVE


class PatchQuestRequest(CampaignEntityPatchModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "title": "Rescue the Miller",
                "description": "The miller was returned safely to his family.",
                "status": "completed",
                "group_id": None,
                "tags": ["main-quest"],
                "audience_user_ids": [],
            }
        }
    )

    title: _NonEmptyStr | MISSING = MISSING
    group_id: uuid.UUID | MISSING | None = MISSING
    description: str | MISSING | None = MISSING
    status: QuestStatus | MISSING = MISSING


def _to_response(quest: Quest) -> QuestResponse:
    return QuestResponse(
        id=quest.id,
        slug=quest.slug,
        title=quest.title,
        group_id=quest.group_id,
        description=quest.description,
        status=quest.status,
        restricted=quest.restricted,
        audience_user_ids=quest.audience_user_ids,
        tags=quest.tags,
        created_at=quest.created_at,
        updated_at=quest.updated_at,
    )


@router.get("", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def list_quests(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[QuestResponse]:
    quests = await quest_service.list_quests(db, member.campaign_id, member)
    return [_to_response(quest) for quest in quests]


@router.post(
    "",
    status_code=201,
    responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | CONFLICT | INVALID_QUEST_GROUP_OR_AUDIENCE,
)
async def create_quest(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    body: CreateQuestRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> QuestResponse:
    try:
        audience_user_ids = await audience_service.prepare_create_audience(
            db, member, restricted=body.restricted, audience_user_ids=body.audience_user_ids
        )
        quest = await quest_service.create_quest(
            db,
            campaign_id=member.campaign_id,
            slug=body.slug,
            title=body.title,
            group_id=body.group_id,
            description=body.description,
            status=body.status,
            restricted=body.restricted,
            audience_user_ids=audience_user_ids,
            tags=body.tags,
        )
    except (AudienceValidationError, QuestGroupValidationError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    except QuestSlugConflictError:
        raise HTTPException(
            status_code=409,
            detail="A quest with that slug already exists in this campaign",
        ) from None
    return _to_response(quest)


@router.get("/{quest_slug}", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def get_quest(
    quest_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> QuestResponse:
    quest = await quest_service.get_quest_by_slug(db, member.campaign_id, quest_slug, member)
    if quest is None:
        raise HTTPException(status_code=404, detail="Quest not found")
    return _to_response(quest)


@router.patch(
    "/{quest_slug}",
    responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | INVALID_QUEST_GROUP_OR_AUDIENCE,
)
async def patch_quest(
    quest_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    body: PatchQuestRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> QuestResponse:
    quest = await quest_service.get_quest_by_slug(db, member.campaign_id, quest_slug, member, for_update=True)
    if quest is None:
        raise HTTPException(status_code=404, detail="Quest not found")
    try:
        audience_user_ids = await audience_service.prepare_patch_audience(
            db,
            member,
            restricted=body.restricted,
            audience_user_ids=body.audience_user_ids,
            current_restricted=quest.restricted,
            current_audience_user_ids=quest.audience_user_ids,
        )
        updated = await quest_service.update_quest(
            db,
            quest,
            title=body.title,
            group_id=body.group_id,
            description=body.description,
            status=body.status,
            restricted=body.restricted,
            audience_user_ids=audience_user_ids,
            tags=body.tags,
        )
    except (AudienceValidationError, QuestGroupValidationError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return _to_response(updated)


@router.delete("/{quest_slug}", status_code=204, responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def delete_quest(
    quest_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    quest = await quest_service.get_quest_by_slug(db, member.campaign_id, quest_slug, member, for_update=True)
    if quest is None:
        raise HTTPException(status_code=404, detail="Quest not found")
    await quest_service.delete_quest(db, quest)

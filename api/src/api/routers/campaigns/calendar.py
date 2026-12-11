import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from api.database import get_db
from api.models import Campaign, CampaignCalendar, CampaignMember
from api.routers._openapi import FORBIDDEN, NOT_FOUND, UNAUTHENTICATED
from api.routers.campaigns.dependencies import require_campaign_member, require_campaign_owner
from api.services import calendars as calendar_service
from api.services.common.calendar_definition import CALENDAR_DEFINITION_EXAMPLE, CalendarDefinition
from api.services.common.calendar_resolution import supported_day_range

router = APIRouter(prefix="/calendar", tags=["Calendar"])


class CalendarUpsert(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={"example": {"definition": CALENDAR_DEFINITION_EXAMPLE, "current_day": 30}}
    )

    definition: CalendarDefinition
    current_day: int

    @model_validator(mode="after")
    def _current_day_within_supported_range(self) -> CalendarUpsert:
        minimum_day, maximum_day = supported_day_range(self.definition)
        if not minimum_day <= self.current_day <= maximum_day:
            raise ValueError(f"current_day must be within {minimum_day}..{maximum_day}")
        return self


class CalendarResponse(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "b5d3c2e1-f406-489a-bcde-f01234567890",
                "definition": CALENDAR_DEFINITION_EXAMPLE,
                "current_day": 30,
                "created_at": "2024-01-15T10:00:00Z",
                "updated_at": "2024-01-15T10:00:00Z",
            }
        }
    )

    id: uuid.UUID
    definition: CalendarDefinition
    current_day: int
    created_at: datetime
    updated_at: datetime


def _to_response(calendar: CampaignCalendar) -> CalendarResponse:
    return CalendarResponse(
        id=calendar.id,
        definition=CalendarDefinition.model_validate(calendar.definition),
        current_day=calendar.current_day,
        created_at=calendar.created_at,
        updated_at=calendar.updated_at,
    )


@router.get("", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def get_calendar(
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CalendarResponse:
    calendar = await calendar_service.get_calendar(db, member.campaign_id)
    if calendar is None:
        raise HTTPException(status_code=404, detail="No calendar configured for this campaign")
    return _to_response(calendar)


@router.put("", responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def put_calendar(
    campaign: Annotated[Campaign, Depends(require_campaign_owner)],
    body: CalendarUpsert,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CalendarResponse:
    calendar = await calendar_service.upsert_calendar(db, campaign.id, body.definition, body.current_day)
    return _to_response(calendar)


@router.delete("", status_code=204, responses=UNAUTHENTICATED | FORBIDDEN | NOT_FOUND)
async def delete_calendar(
    campaign: Annotated[Campaign, Depends(require_campaign_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    calendar = await calendar_service.get_calendar(db, campaign.id)
    if calendar is None:
        raise HTTPException(status_code=404, detail="No calendar configured for this campaign")
    await calendar_service.delete_calendar(db, calendar)

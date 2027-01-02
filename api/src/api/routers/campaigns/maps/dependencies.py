from typing import Annotated

from fastapi import Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from api.database import get_db
from api.models import CampaignMember, Map
from api.routers.campaigns.dependencies import require_campaign_member
from api.services import maps as map_service


async def require_visible_map(
    map_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> Map:
    campaign_map = await map_service.get_map_by_slug(database_session, member.campaign_id, map_slug, member)
    if campaign_map is None:
        raise HTTPException(status_code=404, detail="Map not found")
    return campaign_map

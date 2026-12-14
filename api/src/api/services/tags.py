import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignEntityBase, CampaignMember
from api.services.common.visibility import apply_visibility_filter

_TAGGED_MODELS: tuple[type[CampaignEntityBase], ...] = tuple(CampaignEntityBase.__subclasses__())


async def list_campaign_tags(db: AsyncSession, campaign_id: uuid.UUID, requester: CampaignMember) -> list[str]:
    tags: set[str] = set()
    for model in _TAGGED_MODELS:
        query = select(func.unnest(model.tags)).where(model.campaign_id == campaign_id)
        query = apply_visibility_filter(query, model, requester)
        tags.update(await db.scalars(query))
    return sorted(tags)

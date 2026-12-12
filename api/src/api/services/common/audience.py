import uuid

from pydantic import MISSING
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignMember, MemberRole
from api.services import campaigns as campaign_service


class AudienceValidationError(Exception):
    """The requested audience contains nonmembers or would lock out the requester."""


async def _validate_members(db: AsyncSession, member: CampaignMember, audience_user_ids: list[uuid.UUID]) -> None:
    if not audience_user_ids:
        return
    member_user_ids = await campaign_service.list_member_user_ids(db, member.campaign_id)
    if any(user_id not in member_user_ids for user_id in audience_user_ids):
        raise AudienceValidationError("Audience users must be current campaign members")


async def prepare_create_audience(
    db: AsyncSession,
    member: CampaignMember,
    *,
    restricted: bool,
    audience_user_ids: list[uuid.UUID],
) -> list[uuid.UUID]:
    """Validate supplied members and retain a non-GM creator's restricted access."""
    await _validate_members(db, member, audience_user_ids)
    audience = list(audience_user_ids)
    if restricted and member.role != MemberRole.GM and member.user_id not in audience:
        audience.append(member.user_id)
    return audience


async def prepare_patch_audience(
    db: AsyncSession,
    member: CampaignMember,
    *,
    restricted: bool | MISSING,
    audience_user_ids: list[uuid.UUID] | MISSING,
    current_restricted: bool,
    current_audience_user_ids: list[uuid.UUID],
) -> list[uuid.UUID]:
    """Validate newly added IDs, retain stored nonmembers, and prevent restricted self-exclusion."""
    if audience_user_ids is not MISSING:
        current_audience = set(current_audience_user_ids)
        added_user_ids = [user_id for user_id in audience_user_ids if user_id not in current_audience]
        await _validate_members(db, member, added_user_ids)
    audience = list(current_audience_user_ids if audience_user_ids is MISSING else audience_user_ids)
    resulting_restricted = current_restricted if restricted is MISSING else restricted
    if resulting_restricted and member.role != MemberRole.GM and member.user_id not in audience:
        if audience_user_ids is not MISSING:
            raise AudienceValidationError("You must include yourself in the audience of a restricted entity")
        audience.append(member.user_id)
    return audience

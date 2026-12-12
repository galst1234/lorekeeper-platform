import uuid

import pytest
from pydantic import MISSING
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import CampaignMember, MemberRole
from api.services.common.audience import AudienceValidationError, prepare_create_audience, prepare_patch_audience
from tests.helpers import make_campaign, make_member, make_user


@pytest.fixture
async def player(db: AsyncSession) -> CampaignMember:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    user = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    return await make_member(db, campaign_id=campaign.id, user_id=user.id)


async def test_create_restricted_adds_requester(db: AsyncSession, player: CampaignMember) -> None:
    assert await prepare_create_audience(db, player, restricted=True, audience_user_ids=[]) == [player.user_id]


async def test_create_does_not_duplicate_requester(db: AsyncSession, player: CampaignMember) -> None:
    assert await prepare_create_audience(db, player, restricted=True, audience_user_ids=[player.user_id]) == [
        player.user_id
    ]


async def test_create_unrestricted_keeps_empty_audience(db: AsyncSession, player: CampaignMember) -> None:
    assert await prepare_create_audience(db, player, restricted=False, audience_user_ids=[]) == []


async def test_create_unrestricted_preserves_audience(db: AsyncSession, player: CampaignMember) -> None:
    assert await prepare_create_audience(db, player, restricted=False, audience_user_ids=[player.user_id]) == [
        player.user_id
    ]


@pytest.mark.parametrize("restricted", [False, True])
async def test_create_rejects_nonmember(db: AsyncSession, player: CampaignMember, restricted: bool) -> None:
    with pytest.raises(AudienceValidationError, match="current campaign members"):
        await prepare_create_audience(db, player, restricted=restricted, audience_user_ids=[uuid.uuid4()])


async def test_create_rejects_member_of_another_campaign(db: AsyncSession, player: CampaignMember) -> None:
    outsider = await make_user(db, supertokens_user_id="outsider", email="outsider@test.com")
    await make_campaign(db, owner_id=outsider.id, slug_id="other123")
    with pytest.raises(AudienceValidationError, match="current campaign members"):
        await prepare_create_audience(db, player, restricted=True, audience_user_ids=[outsider.id])


async def test_create_gm_does_not_add_self(db: AsyncSession, player: CampaignMember) -> None:
    player.role = MemberRole.GM
    assert await prepare_create_audience(db, player, restricted=True, audience_user_ids=[]) == []


async def test_patch_restricting_automatically_adds_requester(db: AsyncSession, player: CampaignMember) -> None:
    assert await prepare_patch_audience(
        db, player, restricted=True, audience_user_ids=MISSING, current_restricted=False, current_audience_user_ids=[]
    ) == [player.user_id]


async def test_patch_restricted_omitted_audience_adds_requester(db: AsyncSession, player: CampaignMember) -> None:
    assert await prepare_patch_audience(
        db, player, restricted=MISSING, audience_user_ids=MISSING, current_restricted=True, current_audience_user_ids=[]
    ) == [player.user_id]


@pytest.mark.parametrize("restricted", [MISSING, True])
async def test_patch_rejects_explicit_self_exclusion(
    db: AsyncSession, player: CampaignMember, restricted: bool | MISSING
) -> None:
    with pytest.raises(AudienceValidationError, match="yourself"):
        await prepare_patch_audience(
            db,
            player,
            restricted=restricted,
            audience_user_ids=[],
            current_restricted=True,
            current_audience_user_ids=[player.user_id],
        )


async def test_patch_restricted_accepts_requester_in_audience(db: AsyncSession, player: CampaignMember) -> None:
    assert await prepare_patch_audience(
        db,
        player,
        restricted=MISSING,
        audience_user_ids=[player.user_id],
        current_restricted=True,
        current_audience_user_ids=[],
    ) == [player.user_id]


async def test_patch_gm_can_exclude_self(db: AsyncSession, player: CampaignMember) -> None:
    player.role = MemberRole.GM
    assert (
        await prepare_patch_audience(
            db,
            player,
            restricted=True,
            audience_user_ids=[],
            current_restricted=True,
            current_audience_user_ids=[player.user_id],
        )
        == []
    )


async def test_patch_accepts_and_keeps_resent_stored_nonmember(db: AsyncSession, player: CampaignMember) -> None:
    former_member_id = uuid.uuid4()
    assert await prepare_patch_audience(
        db,
        player,
        restricted=MISSING,
        audience_user_ids=[former_member_id, player.user_id],
        current_restricted=True,
        current_audience_user_ids=[former_member_id, player.user_id],
    ) == [former_member_id, player.user_id]


async def test_patch_rejects_new_nonmember(db: AsyncSession, player: CampaignMember) -> None:
    former_member_id = uuid.uuid4()
    new_nonmember_id = uuid.uuid4()
    with pytest.raises(AudienceValidationError, match="current campaign members"):
        await prepare_patch_audience(
            db,
            player,
            restricted=False,
            audience_user_ids=[former_member_id, new_nonmember_id],
            current_restricted=True,
            current_audience_user_ids=[former_member_id],
        )


async def test_patch_does_not_revalidate_stored_audience(db: AsyncSession, player: CampaignMember) -> None:
    former_member_id = uuid.uuid4()
    assert await prepare_patch_audience(
        db,
        player,
        restricted=MISSING,
        audience_user_ids=MISSING,
        current_restricted=True,
        current_audience_user_ids=[former_member_id, player.user_id],
    ) == [former_member_id, player.user_id]


async def test_patch_unrestricting_preserves_stored_audience(db: AsyncSession, player: CampaignMember) -> None:
    former_member_id = uuid.uuid4()
    assert await prepare_patch_audience(
        db,
        player,
        restricted=False,
        audience_user_ids=MISSING,
        current_restricted=True,
        current_audience_user_ids=[former_member_id],
    ) == [former_member_id]


async def test_patch_unrestricting_accepts_audience_without_requester(db: AsyncSession, player: CampaignMember) -> None:
    assert (
        await prepare_patch_audience(
            db,
            player,
            restricted=False,
            audience_user_ids=[],
            current_restricted=True,
            current_audience_user_ids=[player.user_id],
        )
        == []
    )

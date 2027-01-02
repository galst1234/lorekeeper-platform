from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from api.models import MemberRole
from api.services import maps as map_service
from api.services import tags as tag_service
from api.services.maps import MapSlugConflictError
from api.storage import LocalDiskStorage
from tests.helpers import build_member, make_campaign, make_map, make_user


async def test_list_maps_empty(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-list-empty", email="svc-loc-list-empty@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locl0001")
    result = await map_service.list_maps(db, campaign.id, build_member(role=MemberRole.GM))
    assert result == []


async def test_list_maps_returns_all(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-list-all", email="svc-loc-list-all@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locl0002")
    tavern = await make_map(db, campaign_id=campaign.id, slug="tavern", name="Tavern")
    dungeon = await make_map(db, campaign_id=campaign.id, slug="dungeon", name="Dungeon")
    result = await map_service.list_maps(db, campaign.id, build_member(role=MemberRole.GM))
    map_ids = [campaign_map.id for campaign_map in result]
    assert tavern.id in map_ids
    assert dungeon.id in map_ids


async def test_list_maps_ordered_by_name(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-list-ord", email="svc-loc-list-ord@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locl0003")
    zebra_tavern = await make_map(db, campaign_id=campaign.id, slug="zebra-tavern", name="Zebra Tavern")
    apple_inn = await make_map(db, campaign_id=campaign.id, slug="apple-inn", name="Apple Inn")
    result = await map_service.list_maps(db, campaign.id, build_member(role=MemberRole.GM))
    assert result[0].id == apple_inn.id
    assert result[1].id == zebra_tavern.id


async def test_list_maps_excludes_other_campaign(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-list-iso", email="svc-loc-list-iso@test.com")
    campaign_a = await make_campaign(db, owner_id=user.id, slug_id="locla001")
    campaign_b = await make_campaign(db, owner_id=user.id, slug_id="loclb001")
    await make_map(db, campaign_id=campaign_b.id, name="Other")
    result = await map_service.list_maps(db, campaign_a.id, build_member(role=MemberRole.GM))
    assert result == []


async def test_create_map_persists(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-cr-ok", email="svc-loc-cr-ok@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locc0001")
    campaign_map = await map_service.create_map(
        db,
        campaign_id=campaign.id,
        slug="moonlit-tavern",
        name="Moonlit Tavern",
        description="A cozy inn.",
    )
    assert campaign_map.slug == "moonlit-tavern"
    assert campaign_map.name == "Moonlit Tavern"
    assert campaign_map.description == "A cozy inn."
    assert campaign_map.campaign_id == campaign.id
    assert campaign_map.id is not None
    assert campaign_map.restricted is False


async def test_create_map_restricted_true_persists(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-cr-restr", email="svc-loc-cr-restr@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locc0004")
    campaign_map = await map_service.create_map(
        db,
        campaign_id=campaign.id,
        slug="secret",
        name="Secret Room",
        description=None,
        restricted=True,
    )
    assert campaign_map.restricted is True


async def test_create_map_no_description(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-cr-nodesc", email="svc-loc-cr-nodesc@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locc0002")
    campaign_map = await map_service.create_map(
        db,
        campaign_id=campaign.id,
        slug="plains",
        name="Open Plains",
        description=None,
    )
    assert campaign_map.description is None


async def test_create_map_slug_conflict_raises(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-cr-conflict", email="svc-loc-cr-conflict@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locc0003")
    await map_service.create_map(
        db,
        campaign_id=campaign.id,
        slug="tavern",
        name="Tavern",
        description=None,
    )
    with pytest.raises(MapSlugConflictError):
        await map_service.create_map(
            db,
            campaign_id=campaign.id,
            slug="tavern",
            name="Another Tavern",
            description=None,
        )


async def test_create_map_same_slug_different_campaigns_ok(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-cr-xcamp", email="svc-loc-cr-xcamp@test.com")
    campaign_a = await make_campaign(db, owner_id=user.id, slug_id="locca001")
    campaign_b = await make_campaign(db, owner_id=user.id, slug_id="loccb001")
    await map_service.create_map(
        db,
        campaign_id=campaign_a.id,
        slug="tavern",
        name="Tavern",
        description=None,
    )
    campaign_map = await map_service.create_map(
        db,
        campaign_id=campaign_b.id,
        slug="tavern",
        name="Tavern",
        description=None,
    )
    assert campaign_map.slug == "tavern"


async def test_get_map_by_slug_found(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-gbs-ok", email="svc-loc-gbs-ok@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locs0001")
    await make_map(db, campaign_id=campaign.id, slug="tavern")
    result = await map_service.get_map_by_slug(db, campaign.id, "tavern", build_member(role=MemberRole.GM))
    assert result is not None
    assert result.slug == "tavern"


async def test_get_map_by_slug_not_found(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-gbs-404", email="svc-loc-gbs-404@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locs0002")
    result = await map_service.get_map_by_slug(db, campaign.id, "nonexistent", build_member(role=MemberRole.GM))
    assert result is None


async def test_get_map_by_slug_wrong_campaign_returns_none(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-gbs-iso", email="svc-loc-gbs-iso@test.com")
    campaign_a = await make_campaign(db, owner_id=user.id, slug_id="locga001")
    campaign_b = await make_campaign(db, owner_id=user.id, slug_id="locgb001")
    await make_map(db, campaign_id=campaign_b.id, slug="tavern")
    result = await map_service.get_map_by_slug(db, campaign_a.id, "tavern", build_member(role=MemberRole.GM))
    assert result is None


async def test_update_map_name(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-upd-name", email="svc-loc-upd-name@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locp0001")
    campaign_map = await make_map(db, campaign_id=campaign.id, name="Old Name")
    updated = await map_service.update_map(db, campaign_map, name="New Name")
    assert updated.name == "New Name"


async def test_update_map_description(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-upd-desc", email="svc-loc-upd-desc@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locp0002")
    campaign_map = await make_map(db, campaign_id=campaign.id, description="Old description")
    updated = await map_service.update_map(db, campaign_map, description="New description")
    assert updated.description == "New description"


async def test_update_map_missing_fields_unchanged(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-upd-miss", email="svc-loc-upd-miss@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locp0004")
    campaign_map = await make_map(
        db,
        campaign_id=campaign.id,
        name="Keep Me",
        description="Also keep",
    )
    updated = await map_service.update_map(db, campaign_map, description="Changed")
    assert updated.name == "Keep Me"
    assert updated.description == "Changed"


async def test_update_map_restricted_toggles(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-upd-restr", email="svc-loc-upd-restr@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locp0005")
    campaign_map = await make_map(db, campaign_id=campaign.id, restricted=False)
    updated = await map_service.update_map(db, campaign_map, restricted=True)
    assert updated.restricted is True


async def test_list_maps_includes_restricted_for_audience_member(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    campaign_map = await make_map(
        db,
        campaign_id=campaign.id,
        slug="shared",
        restricted=True,
        audience_user_ids=[player.id],
    )

    result = await map_service.list_maps(db, campaign.id, member)

    assert result == [campaign_map]


async def test_get_map_includes_restricted_for_audience_member(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    campaign_map = await make_map(
        db,
        campaign_id=campaign.id,
        slug="shared",
        restricted=True,
        audience_user_ids=[player.id],
    )

    result = await map_service.get_map_by_slug(db, campaign.id, "shared", member)

    assert result == campaign_map


async def test_create_map_persists_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)

    campaign_map = await map_service.create_map(
        db,
        campaign_id=campaign.id,
        slug="shared",
        name="Shared",
        description=None,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await db.refresh(campaign_map)
    assert campaign_map.audience_user_ids == [player.id]


async def test_update_map_replaces_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    campaign_map = await make_map(
        db,
        campaign_id=campaign.id,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await map_service.update_map(db, campaign_map, audience_user_ids=[owner.id])

    await db.refresh(campaign_map)
    assert campaign_map.audience_user_ids == [owner.id]


async def test_update_map_preserves_when_omitted_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    campaign_map = await make_map(
        db,
        campaign_id=campaign.id,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await map_service.update_map(db, campaign_map, description="Updated")

    await db.refresh(campaign_map)
    assert campaign_map.audience_user_ids == [player.id]


async def test_update_map_clears_audience_user_ids(db: AsyncSession) -> None:
    owner = await make_user(db, supertokens_user_id="audience-owner", email="audience-owner@test.com")
    player = await make_user(db, supertokens_user_id="audience-player", email="audience-player@test.com")
    campaign = await make_campaign(db, owner_id=owner.id)
    member = build_member(campaign_id=campaign.id, user_id=player.id, role=MemberRole.PLAYER)
    campaign_map = await make_map(
        db,
        campaign_id=campaign.id,
        restricted=True,
        audience_user_ids=[member.user_id],
    )

    await map_service.update_map(db, campaign_map, audience_user_ids=[])

    await db.refresh(campaign_map)
    assert campaign_map.audience_user_ids == []


async def test_list_maps_excludes_restricted_for_player(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-vis-list-p", email="svc-loc-vis-list-p@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locv0001")
    await make_map(db, campaign_id=campaign.id, slug="public", name="Public")
    await make_map(db, campaign_id=campaign.id, slug="secret", name="Secret", restricted=True)
    result = await map_service.list_maps(db, campaign.id, build_member(role=MemberRole.PLAYER))
    assert len(result) == 1
    assert result[0].slug == "public"


async def test_list_maps_includes_restricted_for_gm(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-vis-list-g", email="svc-loc-vis-list-g@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locv0002")
    secret = await make_map(db, campaign_id=campaign.id, slug="secret", name="Secret", restricted=True)
    result = await map_service.list_maps(db, campaign.id, build_member(role=MemberRole.GM))
    assert secret.id in [campaign_map.id for campaign_map in result]


async def test_get_map_by_slug_restricted_returns_none_for_player(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-vis-get-p", email="svc-loc-vis-get-p@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locv0003")
    await make_map(db, campaign_id=campaign.id, slug="secret", restricted=True)
    result = await map_service.get_map_by_slug(db, campaign.id, "secret", build_member(role=MemberRole.PLAYER))
    assert result is None


async def test_get_map_by_slug_restricted_returns_value_for_gm(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-vis-get-g", email="svc-loc-vis-get-g@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locv0004")
    await make_map(db, campaign_id=campaign.id, slug="secret", restricted=True)
    result = await map_service.get_map_by_slug(db, campaign.id, "secret", build_member(role=MemberRole.GM))
    assert result is not None


async def test_delete_map_removes_record(db: AsyncSession, tmp_path: Path) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-del-ok", email="svc-loc-del-ok@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locd0001")
    campaign_map = await make_map(db, campaign_id=campaign.id)
    map_slug = campaign_map.slug
    image_storage = LocalDiskStorage(root=str(tmp_path))
    await map_service.delete_map(db, campaign_map, image_storage)
    result = await map_service.get_map_by_slug(db, campaign.id, map_slug, build_member(role=MemberRole.GM))
    assert result is None


async def test_delete_map_removes_image_file(db: AsyncSession, tmp_path: Path) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-del-img", email="svc-loc-del-img@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="locd0002")
    campaign_map = await make_map(db, campaign_id=campaign.id)
    image_storage = LocalDiskStorage(root=str(tmp_path))
    key = await image_storage.save(b"map-bytes", "image/png")
    campaign_map.image_key = key
    await db.commit()
    await map_service.delete_map(db, campaign_map, image_storage)
    assert not (tmp_path / key).exists()


async def test_set_map_image_sets_key(db: AsyncSession, tmp_path: Path) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-img-set", email="svc-loc-img-set@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="loci0001")
    campaign_map = await make_map(db, campaign_id=campaign.id)
    image_storage = LocalDiskStorage(root=str(tmp_path))
    updated = await map_service.set_map_image(db, campaign_map, "new-key.png", image_storage)
    assert updated.image_key == "new-key.png"


async def test_set_map_image_deletes_old_file_after_replacing(db: AsyncSession, tmp_path: Path) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-img-replace", email="svc-loc-img-replace@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="loci0002")
    campaign_map = await make_map(db, campaign_id=campaign.id)
    image_storage = LocalDiskStorage(root=str(tmp_path))
    old_key = await image_storage.save(b"old-bytes", "image/png")
    campaign_map.image_key = old_key
    await db.commit()
    await map_service.set_map_image(db, campaign_map, "new-key.png", image_storage)
    assert not (tmp_path / old_key).exists()


async def test_clear_map_image_clears_key_and_deletes_file(db: AsyncSession, tmp_path: Path) -> None:
    user = await make_user(db, supertokens_user_id="svc-loc-img-clear", email="svc-loc-img-clear@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="loci0003")
    campaign_map = await make_map(db, campaign_id=campaign.id)
    image_storage = LocalDiskStorage(root=str(tmp_path))
    key = await image_storage.save(b"map-bytes", "image/png")
    campaign_map.image_key = key
    await db.commit()
    updated = await map_service.clear_map_image(db, campaign_map, image_storage)
    assert updated.image_key is None
    assert not (tmp_path / key).exists()


async def test_map_tags_are_persisted_updated_and_in_campaign_vocabulary(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="map-tags", email="map-tags@test.com")
    campaign = await make_campaign(db, owner_id=user.id)
    campaign_map = await map_service.create_map(db, campaign.id, "region", "Region", None, tags=["region", "forest"])

    await db.refresh(campaign_map)
    assert campaign_map.tags == ["region", "forest"]

    await map_service.update_map(db, campaign_map, tags=["dungeon"])
    await db.refresh(campaign_map)
    assert campaign_map.tags == ["dungeon"]
    requester = build_member(campaign_id=campaign.id, user_id=user.id, role=MemberRole.GM)
    assert await tag_service.list_campaign_tags(db, campaign.id, requester) == ["dungeon"]


async def test_list_map_image_keys_excludes_empty_and_other_campaigns(db: AsyncSession) -> None:
    user = await make_user(db, supertokens_user_id="map-image-keys", email="map-image-keys@test.com")
    campaign = await make_campaign(db, owner_id=user.id, slug_id="maps0001")
    other_campaign = await make_campaign(db, owner_id=user.id, slug_id="maps0002")
    await make_map(db, campaign_id=campaign.id, slug="region", image_key="region.png")
    await make_map(db, campaign_id=campaign.id, slug="empty")
    await make_map(db, campaign_id=other_campaign.id, image_key="other.png")

    assert await map_service.list_map_image_keys(db, campaign.id) == ["region.png"]

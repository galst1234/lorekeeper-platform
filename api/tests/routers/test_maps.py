import uuid
from unittest.mock import ANY

import pytest
from fastapi import FastAPI, HTTPException
from httpx import AsyncClient
from pydantic_core import MISSING
from pytest_mock import MockerFixture

from api.models import Campaign, CampaignMember, MemberRole
from api.routers.campaigns.dependencies import require_campaign_member
from api.services.common.audience import AudienceValidationError
from api.services.maps import MapSlugConflictError
from api.storage import ImageStorage, get_image_storage
from tests.helpers import build_campaign, build_map, build_member


@pytest.fixture(autouse=True)
def mock_audience_services(mocker: MockerFixture) -> None:
    mocker.patch("api.services.common.audience.prepare_create_audience", return_value=[])
    mocker.patch("api.services.common.audience.prepare_patch_audience", return_value=[])


def _allow_member(inner_app: FastAPI, campaign: Campaign, *, role: MemberRole = MemberRole.GM) -> CampaignMember:
    member = build_member(campaign_id=campaign.id, role=role)
    inner_app.dependency_overrides[require_campaign_member] = lambda: member
    return member


def _forbid_member(inner_app: FastAPI) -> None:
    def _raise() -> CampaignMember:
        raise HTTPException(status_code=403, detail="Forbidden")

    inner_app.dependency_overrides[require_campaign_member] = _raise


async def test_list_maps_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern")
    member = _allow_member(inner_app, campaign)
    mock_list = mocker.patch("api.services.maps.list_maps", return_value=[campaign_map])

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/maps")

    assert response.status_code == 200
    data = response.json()
    assert len(data) == 1
    assert data[0]["name"] == "Tavern"
    assert data[0]["slug"] == "tavern"
    mock_list.assert_awaited_once_with(ANY, campaign.id, member)


async def test_list_maps_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_list = mocker.patch("api.services.maps.list_maps")

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/maps")

    assert response.status_code == 403
    mock_list.assert_not_called()


async def test_create_map_returns_201(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", description=None)
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.maps.create_map", return_value=campaign_map)

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "tavern", "name": "Tavern"},
    )

    assert response.status_code == 201
    data = response.json()
    assert data["slug"] == "tavern"
    assert data["name"] == "Tavern"
    assert data["description"] is None
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="tavern",
        name="Tavern",
        description=None,
        restricted=False,
        audience_user_ids=[],
        tags=[],
    )


async def test_create_map_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_create = mocker.patch("api.services.maps.create_map")

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "tavern", "name": "Tavern"},
    )

    assert response.status_code == 403
    mock_create.assert_not_called()


async def test_create_map_empty_name_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.maps.create_map")

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "tavern", "name": "  "},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_map_invalid_slug_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.maps.create_map")

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "Tavern Square", "name": "Tavern"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_map_reserved_slug_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.maps.create_map")

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "new", "name": "New Map"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_map_slug_conflict_returns_409(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.maps.create_map", side_effect=MapSlugConflictError())

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "tavern", "name": "Another Tavern"},
    )

    assert response.status_code == 409
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="tavern",
        name="Another Tavern",
        description=None,
        restricted=False,
        audience_user_ids=[],
        tags=[],
    )


async def test_create_map_player_member_can_create(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern")
    _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_create = mocker.patch("api.services.maps.create_map", return_value=campaign_map)

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "tavern", "name": "Tavern"},
    )

    assert response.status_code == 201
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="tavern",
        name="Tavern",
        description=None,
        restricted=False,
        audience_user_ids=[],
        tags=[],
    )


async def test_create_map_restricted_defaults_false(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", restricted=False)
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.maps.create_map", return_value=campaign_map)

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "tavern", "name": "Tavern"},
    )

    assert response.status_code == 201
    assert response.json()["restricted"] is False
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="tavern",
        name="Tavern",
        description=None,
        restricted=False,
        audience_user_ids=[],
        tags=[],
    )


async def test_create_map_gm_can_set_restricted_true(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", restricted=True)
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.maps.create_map", return_value=campaign_map)

    response = await client.post(
        f"/api/v1/campaigns/{campaign.slug}/maps",
        json={"slug": "tavern", "name": "Tavern", "restricted": True},
    )

    assert response.status_code == 201
    assert response.json()["restricted"] is True
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="tavern",
        name="Tavern",
        description=None,
        restricted=True,
        audience_user_ids=[],
        tags=[],
    )


async def test_get_map_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", description="First stop")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_pins = mocker.patch("api.services.map_pins.list_map_pins", return_value=[])

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/maps/tavern")

    assert response.status_code == 200
    data = response.json()
    assert data["name"] == "Tavern"
    assert data["slug"] == "tavern"
    assert data["description"] == "First stop"
    assert data["pins"] == []
    mock_pins.assert_awaited_once_with(ANY, campaign_map.id, member)
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member)


async def test_get_map_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug")

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/maps/tavern")

    assert response.status_code == 403
    mock_get.assert_not_called()


async def test_get_map_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=None)

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/maps/nonexistent-map")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-map", member)


async def test_get_map_returns_404_for_wrong_campaign(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=None)

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/maps/tavern")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member)


async def test_patch_map_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", description="Original")
    updated = build_map(
        campaign_id=campaign.id, slug="tavern", name="Rebuilt Tavern", description="Updated description"
    )
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_update = mocker.patch("api.services.maps.update_map", return_value=updated)

    response = await client.patch(
        f"/api/v1/campaigns/{campaign.slug}/maps/tavern",
        json={"name": "Rebuilt Tavern", "description": "Updated description"},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["name"] == "Rebuilt Tavern"
    assert data["description"] == "Updated description"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        campaign_map,
        name="Rebuilt Tavern",
        description="Updated description",
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
    )


async def test_patch_map_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug")
    mock_update = mocker.patch("api.services.maps.update_map")

    response = await client.patch(
        f"/api/v1/campaigns/{campaign.slug}/maps/tavern",
        json={"name": "Rebuilt Tavern"},
    )

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_update.assert_not_called()


async def test_patch_map_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=None)
    mock_update = mocker.patch("api.services.maps.update_map")

    response = await client.patch(
        f"/api/v1/campaigns/{campaign.slug}/maps/nonexistent-map",
        json={"name": "Rebuilt Tavern"},
    )

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-map", member, for_update=True)
    mock_update.assert_not_called()


async def test_patch_map_returns_404_for_wrong_campaign(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=None)
    mock_update = mocker.patch("api.services.maps.update_map")

    response = await client.patch(
        f"/api/v1/campaigns/{campaign.slug}/maps/tavern",
        json={"name": "Rebuilt Tavern"},
    )

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member, for_update=True)
    mock_update.assert_not_called()


async def test_patch_map_player_member_can_patch(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern")
    updated = build_map(campaign_id=campaign.id, slug="tavern", description="Player update")
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_update = mocker.patch("api.services.maps.update_map", return_value=updated)

    response = await client.patch(
        f"/api/v1/campaigns/{campaign.slug}/maps/tavern",
        json={"description": "Player update"},
    )

    assert response.status_code == 200
    assert response.json()["description"] == "Player update"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        campaign_map,
        name=MISSING,
        description="Player update",
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
    )


async def test_patch_map_gm_can_set_restricted_true(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", restricted=False)
    updated = build_map(campaign_id=campaign.id, slug="tavern", restricted=True)
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_update = mocker.patch("api.services.maps.update_map", return_value=updated)

    response = await client.patch(
        f"/api/v1/campaigns/{campaign.slug}/maps/tavern",
        json={"restricted": True},
    )

    assert response.status_code == 200
    assert response.json()["restricted"] is True
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY, campaign_map, name=MISSING, description=MISSING, restricted=True, audience_user_ids=[], tags=MISSING
    )


async def test_delete_map_returns_204(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_delete = mocker.patch("api.services.maps.delete_map")

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/tavern")

    assert response.status_code == 204
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member, for_update=True)
    mock_delete.assert_awaited_once_with(ANY, campaign_map, ANY)


async def test_delete_map_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug")
    mock_delete = mocker.patch("api.services.maps.delete_map")

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/tavern")

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_delete.assert_not_called()


async def test_delete_map_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=None)
    mock_delete = mocker.patch("api.services.maps.delete_map")

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/nonexistent-map")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-map", member, for_update=True)
    mock_delete.assert_not_called()


async def test_delete_map_returns_404_for_wrong_campaign(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=None)
    mock_delete = mocker.patch("api.services.maps.delete_map")

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/tavern")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member, for_update=True)
    mock_delete.assert_not_called()


async def test_delete_map_player_member_can_delete(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern")
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_delete = mocker.patch("api.services.maps.delete_map")

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/tavern")

    assert response.status_code == 204
    mock_get.assert_awaited_once_with(ANY, campaign.id, "tavern", member, for_update=True)
    mock_delete.assert_awaited_once_with(ANY, campaign_map, ANY)


@pytest.fixture
def image_client(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> tuple[AsyncClient, FastAPI, ImageStorage]:
    client, inner_app = campaigns_client
    image_storage = mocker.create_autospec(ImageStorage, instance=True)
    inner_app.dependency_overrides[get_image_storage] = lambda: image_storage
    return client, inner_app, image_storage


async def test_upload_map_image_returns_200_with_image_url(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern")
    updated = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", image_key="new-key.jpg")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_set = mocker.patch("api.services.maps.set_map_image", return_value=updated)
    image_storage.save.return_value = "new-key.jpg"
    image_storage.url_for.return_value = "/media/new-key.jpg"

    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/maps/{campaign_map.slug}/image",
        files={"file": ("tavern.jpg", b"fake-jpeg-bytes", "image/jpeg")},
    )

    assert response.status_code == 200
    assert response.json()["image_url"] == "/media/new-key.jpg"
    image_storage.save.assert_awaited_once_with(b"fake-jpeg-bytes", "image/jpeg")
    mock_set.assert_awaited_once_with(ANY, campaign_map, "new-key.jpg", image_storage)


async def test_upload_map_image_rejects_invalid_content_type(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_set = mocker.patch("api.services.maps.set_map_image")

    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/maps/{campaign_map.slug}/image",
        files={"file": ("notes.txt", b"not an image", "text/plain")},
    )

    assert response.status_code == 400
    image_storage.save.assert_not_called()
    mock_set.assert_not_called()


async def test_upload_map_image_rejects_oversized_file(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_set = mocker.patch("api.services.maps.set_map_image")
    oversized_content = b"x" * (25 * 1024 * 1024 + 1)

    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/maps/{campaign_map.slug}/image",
        files={"file": ("tavern.jpg", oversized_content, "image/jpeg")},
    )

    assert response.status_code == 400
    image_storage.save.assert_not_called()
    mock_set.assert_not_called()


async def test_upload_map_image_returns_403_for_non_member(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug")
    mock_set = mocker.patch("api.services.maps.set_map_image")

    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/maps/tavern/image",
        files={"file": ("tavern.jpg", b"bytes", "image/jpeg")},
    )

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_set.assert_not_called()
    image_storage.save.assert_not_called()


async def test_upload_map_image_returns_404_not_found(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=None)
    mock_set = mocker.patch("api.services.maps.set_map_image")

    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/maps/nonexistent-map/image",
        files={"file": ("tavern.jpg", b"bytes", "image/jpeg")},
    )

    assert response.status_code == 404
    image_storage.save.assert_not_called()
    mock_set.assert_not_called()


async def test_delete_map_image_returns_204(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", image_key="existing-key.jpg")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_clear = mocker.patch("api.services.maps.clear_map_image", return_value=campaign_map)

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/{campaign_map.slug}/image")

    assert response.status_code == 204
    mock_clear.assert_awaited_once_with(ANY, campaign_map, image_storage)


async def test_delete_map_image_returns_403_for_non_member(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, _image_storage = image_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug")
    mock_clear = mocker.patch("api.services.maps.clear_map_image")

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/tavern/image")

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_clear.assert_not_called()


async def test_delete_map_also_removes_image_file(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="tavern", name="Tavern", image_key="existing-key.jpg")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_delete = mocker.patch("api.services.maps.delete_map")

    response = await client.delete(f"/api/v1/campaigns/{campaign.slug}/maps/{campaign_map.slug}")

    assert response.status_code == 204
    mock_delete.assert_awaited_once_with(ANY, campaign_map, image_storage)


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_audience_preparation_is_delegated_for_restricted_player(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, method: str
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    stored_audience = [uuid.uuid4()]
    entity = build_map(campaign_id=campaign.id, slug="test-entry", audience_user_ids=stored_audience)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=entity)
    mock_create = mocker.patch("api.services.maps.create_map", return_value=entity)
    mock_update = mocker.patch("api.services.maps.update_map", return_value=entity)
    supplied_audience = [uuid.uuid4()]
    prepared_audience = [*supplied_audience, member.user_id]
    preparation = mocker.patch(
        f"api.services.common.audience.prepare_{'create' if method == 'post' else 'patch'}_audience",
        return_value=prepared_audience,
    )
    payload = {"slug": "test-entry", "name": "Test Entry", "restricted": True}
    payload["audience_user_ids"] = [str(user_id) for user_id in supplied_audience]
    path = f"/api/v1/campaigns/{campaign.slug}/maps"
    if method == "patch":
        path += "/test-entry"

    response = await client.request(method, path, json=payload)

    assert response.status_code == (201 if method == "post" else 200)
    if method == "post":
        preparation.assert_awaited_once_with(ANY, member, restricted=True, audience_user_ids=supplied_audience)
        assert mock_create.await_args.kwargs["audience_user_ids"] == prepared_audience
        mock_update.assert_not_called()
    else:
        preparation.assert_awaited_once_with(
            ANY,
            member,
            restricted=True,
            audience_user_ids=supplied_audience,
            current_restricted=False,
            current_audience_user_ids=stored_audience,
        )
        assert mock_update.await_args.kwargs["audience_user_ids"] == prepared_audience
        mock_create.assert_not_called()


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_audience_validation_error_maps_to_422(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, method: str
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    entity = build_map(campaign_id=campaign.id, slug="test-entry")
    mocker.patch("api.services.maps.get_map_by_slug", return_value=entity)
    mock_create = mocker.patch("api.services.maps.create_map")
    mock_update = mocker.patch("api.services.maps.update_map")
    preparation = mocker.patch(
        f"api.services.common.audience.prepare_{'create' if method == 'post' else 'patch'}_audience",
        side_effect=AudienceValidationError("Invalid audience"),
    )
    path = f"/api/v1/campaigns/{campaign.slug}/maps"
    if method == "patch":
        path += "/test-entry"

    response = await client.request(method, path, json={"slug": "test-entry", "name": "Test Entry", "restricted": True})

    assert response.status_code == 422
    assert response.json()["detail"] == "Invalid audience"
    preparation.assert_awaited_once()
    mock_create.assert_not_called()
    mock_update.assert_not_called()


async def test_response_includes_audience(campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    entity = build_map(campaign_id=campaign.id, slug="test-entry", audience_user_ids=[member.user_id])
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=entity)

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/maps/test-entry")

    assert response.status_code == 200
    assert response.json()["audience_user_ids"] == [str(member.user_id)]
    mock_get.assert_awaited_once_with(ANY, campaign.id, "test-entry", member)


@pytest.mark.parametrize("image_size", [5 * 1024 * 1024 + 1, 25 * 1024 * 1024])
async def test_upload_map_image_accepts_large_images_up_to_limit(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
    image_size: int,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="region")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_set = mocker.patch("api.services.maps.set_map_image", return_value=campaign_map)
    image_storage.save.return_value = "large-map.png"
    content = b"x" * image_size

    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/maps/region/image",
        files={"file": ("region.png", content, "image/png")},
    )

    assert response.status_code == 200
    mock_get.assert_awaited_once_with(ANY, campaign.id, "region", member, for_update=True)
    image_storage.save.assert_awaited_once_with(content, "image/png")
    mock_set.assert_awaited_once_with(ANY, campaign_map, "large-map.png", image_storage)


async def test_upload_map_image_uses_configured_limit(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="region")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_set = mocker.patch("api.services.maps.set_map_image")
    mocker.patch("api.config.settings.map_image_max_size_bytes", 10)

    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/maps/region/image",
        files={"file": ("region.png", b"x" * 11, "image/png")},
    )

    assert response.status_code == 400
    image_storage.save.assert_not_called()
    mock_set.assert_not_called()


async def test_upload_map_image_cleans_up_new_file_on_save_failure(
    image_client: tuple[AsyncClient, FastAPI, ImageStorage],
    mocker: MockerFixture,
) -> None:
    client, inner_app, image_storage = image_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id, slug="region")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    mock_set = mocker.patch("api.services.maps.set_map_image", side_effect=RuntimeError("Database failure"))
    image_storage.save.return_value = "new-map.png"

    with pytest.raises(RuntimeError, match="Database failure"):
        await client.put(
            f"/api/v1/campaigns/{campaign.slug}/maps/region/image",
            files={"file": ("region.png", b"image-content", "image/png")},
        )

    mock_set.assert_awaited_once_with(ANY, campaign_map, "new-map.png", image_storage)
    image_storage.delete.assert_awaited_once_with("new-map.png")

import uuid
from unittest.mock import ANY

import pytest
from fastapi import FastAPI, HTTPException
from httpx import AsyncClient
from pydantic_core import MISSING
from pytest_mock import MockerFixture

from api.models import CampaignMember, Map, MemberRole
from api.routers.campaigns.dependencies import require_campaign_member
from api.services.map_pins import MapPinLocationError
from api.storage import ImageStorage, get_image_storage
from tests.helpers import build_campaign, build_location, build_map, build_map_pin, build_member


@pytest.fixture
def pin_context(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> tuple[str, Map, CampaignMember]:
    _, inner_app = campaigns_client
    campaign = build_campaign()
    campaign_map = build_map(campaign_id=campaign.id)
    member = build_member(campaign_id=campaign.id, role=MemberRole.PLAYER)
    inner_app.dependency_overrides[require_campaign_member] = lambda: member
    mocker.patch("api.services.maps.get_map_by_slug", return_value=campaign_map)
    image_storage = mocker.create_autospec(ImageStorage, instance=True)
    inner_app.dependency_overrides[get_image_storage] = lambda: image_storage
    return f"/api/v1/campaigns/{campaign.slug}/maps/{campaign_map.slug}", campaign_map, member


async def test_list_pins(
    campaigns_client: tuple[AsyncClient, FastAPI], pin_context: tuple[str, Map, CampaignMember], mocker: MockerFixture
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    location = build_location(campaign_id=campaign_map.campaign_id)
    pin = build_map_pin(map_id=campaign_map.id, location=location, label="Meet here")
    mock_list = mocker.patch("api.services.map_pins.list_map_pins", return_value=[pin])

    response = await client.get(f"{path}/pins")

    assert response.status_code == 200
    assert response.json()[0] == {
        "id": str(pin.id),
        "x": pin.x,
        "y": pin.y,
        "label": "Meet here",
        "color": None,
        "icon": None,
        "location": {"slug": location.slug, "name": location.name},
        "created_at": pin.created_at.isoformat().replace("+00:00", "Z"),
        "updated_at": pin.updated_at.isoformat().replace("+00:00", "Z"),
    }
    mock_list.assert_awaited_once_with(ANY, campaign_map.id, member)


@pytest.mark.parametrize("viewer", ["gm", "audience", "other"])
async def test_detail_embeds_only_service_visible_pins(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    viewer: str,
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    member.role = MemberRole.GM if viewer == "gm" else MemberRole.PLAYER
    public_pin = build_map_pin(map_id=campaign_map.id)
    public_pin.color = "#a83232"
    public_pin.icon = "castle"
    restricted_location = build_location(
        restricted=True, audience_user_ids=[member.user_id] if viewer == "audience" else []
    )
    restricted_pin = build_map_pin(map_id=campaign_map.id, location=restricted_location)
    visible_pins = [public_pin] if viewer == "other" else [public_pin, restricted_pin]
    mock_list = mocker.patch("api.services.map_pins.list_map_pins", return_value=visible_pins)

    response = await client.get(path)

    assert response.status_code == 200
    assert [pin["id"] for pin in response.json()["pins"]] == [str(pin.id) for pin in visible_pins]
    assert response.json()["pins"][0]["color"] == "#a83232"
    assert response.json()["pins"][0]["icon"] == "castle"
    mock_list.assert_awaited_once_with(ANY, campaign_map.id, member)


async def test_map_list_has_no_pins(
    campaigns_client: tuple[AsyncClient, FastAPI], pin_context: tuple[str, Map, CampaignMember], mocker: MockerFixture
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    mock_maps = mocker.patch("api.services.maps.list_maps", return_value=[campaign_map])
    mock_pins = mocker.patch("api.services.map_pins.list_map_pins")

    response = await client.get(path.rsplit("/", 1)[0])

    assert response.status_code == 200
    assert "pins" not in response.json()[0]
    mock_maps.assert_awaited_once_with(ANY, campaign_map.campaign_id, member)
    mock_pins.assert_not_called()


@pytest.mark.parametrize("coordinates", [(0, 1), (1, 0), (0.25, 0.75)])
async def test_create_pin(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    coordinates: tuple[float, float],
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    horizontal, vertical = coordinates
    pin = build_map_pin(map_id=campaign_map.id, x=horizontal, y=vertical)
    mock_create = mocker.patch("api.services.map_pins.create_map_pin", return_value=pin)

    response = await client.post(f"{path}/pins", json={"x": horizontal, "y": vertical})

    assert response.status_code == 201
    assert response.json()["location"] is None
    assert response.json()["color"] is None
    assert response.json()["icon"] is None
    assert (response.json()["x"], response.json()["y"]) == coordinates
    mock_create.assert_awaited_once_with(
        ANY, campaign_map, member, x=horizontal, y=vertical, label=None, location_id=None, color=None, icon=None
    )


async def test_patch_pin_partial_update_and_explicit_unlink(
    campaigns_client: tuple[AsyncClient, FastAPI], pin_context: tuple[str, Map, CampaignMember], mocker: MockerFixture
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    pin = build_map_pin(map_id=campaign_map.id)
    mock_get = mocker.patch("api.services.map_pins.get_map_pin", return_value=pin)
    mock_update = mocker.patch("api.services.map_pins.update_map_pin", return_value=pin)

    response = await client.patch(f"{path}/pins/{pin.id}", json={"x": 1, "location_id": None})

    assert response.status_code == 200
    assert response.json()["location"] is None
    mock_get.assert_awaited_once_with(ANY, campaign_map.id, pin.id, member)
    mock_update.assert_awaited_once_with(
        ANY, campaign_map, pin, member, x=1, y=MISSING, label=MISSING, location_id=None, color=MISSING, icon=MISSING
    )


async def test_patch_pin_omitted_location_preserved(
    campaigns_client: tuple[AsyncClient, FastAPI], pin_context: tuple[str, Map, CampaignMember], mocker: MockerFixture
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    pin = build_map_pin(map_id=campaign_map.id, location=build_location())
    mock_get = mocker.patch("api.services.map_pins.get_map_pin", return_value=pin)
    mock_update = mocker.patch("api.services.map_pins.update_map_pin", return_value=pin)

    response = await client.patch(f"{path}/pins/{pin.id}", json={"label": None})

    assert response.status_code == 200
    assert response.json()["location"] is not None
    mock_get.assert_awaited_once_with(ANY, campaign_map.id, pin.id, member)
    mock_update.assert_awaited_once_with(
        ANY,
        campaign_map,
        pin,
        member,
        x=MISSING,
        y=MISSING,
        label=None,
        location_id=MISSING,
        color=MISSING,
        icon=MISSING,
    )


async def test_delete_pin(
    campaigns_client: tuple[AsyncClient, FastAPI], pin_context: tuple[str, Map, CampaignMember], mocker: MockerFixture
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    pin = build_map_pin(map_id=campaign_map.id)
    mock_get = mocker.patch("api.services.map_pins.get_map_pin", return_value=pin)
    mock_delete = mocker.patch("api.services.map_pins.delete_map_pin")

    response = await client.delete(f"{path}/pins/{pin.id}")

    assert response.status_code == 204
    assert response.content == b""
    mock_get.assert_awaited_once_with(ANY, campaign_map.id, pin.id, member)
    mock_delete.assert_awaited_once_with(ANY, pin)


@pytest.mark.parametrize("method", ["post", "patch"])
@pytest.mark.parametrize("color", ["#A832BC", "#a832bc", "#000000", "#FFFFFF", None])
@pytest.mark.parametrize("icon", ["castle", "arrow-down-0-1", "unknown-icon", "a" * 64, "123", None])
async def test_pin_appearance_set_and_clear(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    method: str,
    color: str | None,
    icon: str | None,
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    normalized_color = color.lower() if color else None
    pin = build_map_pin(map_id=campaign_map.id)
    pin.color = normalized_color
    pin.icon = icon
    mocker.patch("api.services.map_pins.get_map_pin", return_value=pin)
    service_name = "create_map_pin" if method == "post" else "update_map_pin"
    mock_mutate = mocker.patch(f"api.services.map_pins.{service_name}", return_value=pin)
    body = {"color": color, "icon": icon}
    if method == "post":
        body.update(x=0.25, y=0.75)
    url = f"{path}/pins" + (f"/{pin.id}" if method == "patch" else "")

    response = await client.request(method, url, json=body)

    assert response.status_code == (201 if method == "post" else 200)
    assert response.json()["color"] == normalized_color
    assert response.json()["icon"] == icon
    arguments = (ANY, campaign_map, member) if method == "post" else (ANY, campaign_map, pin, member)
    mock_mutate.assert_awaited_once_with(
        *arguments,
        x=0.25 if method == "post" else MISSING,
        y=0.75 if method == "post" else MISSING,
        label=None if method == "post" else MISSING,
        location_id=None if method == "post" else MISSING,
        color=normalized_color,
        icon=icon,
    )


async def test_patch_pin_omitted_appearance_preserved(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    pin = build_map_pin(map_id=campaign_map.id)
    pin.color = "#a83232"
    pin.icon = "castle"
    mocker.patch("api.services.map_pins.get_map_pin", return_value=pin)
    mock_update = mocker.patch("api.services.map_pins.update_map_pin", return_value=pin)

    response = await client.patch(f"{path}/pins/{pin.id}", json={"label": "Keep appearance"})

    assert response.status_code == 200
    assert response.json()["color"] == "#a83232"
    assert response.json()["icon"] == "castle"
    mock_update.assert_awaited_once_with(
        ANY,
        campaign_map,
        pin,
        member,
        x=MISSING,
        y=MISSING,
        label="Keep appearance",
        location_id=MISSING,
        color=MISSING,
        icon=MISSING,
    )


@pytest.mark.parametrize("method", ["post", "patch"])
@pytest.mark.parametrize(
    ("field", "value"),
    [("color", value) for value in ["", "a83232", "#abc", "#1234567", "#gg0000", " #a83232", "#a83232\n", 123, False]]
    + [
        ("icon", value)
        for value in [
            "",
            "Castle",
            "arrow--down",
            "-castle",
            "castle-",
            "arrow_down",
            "castle town",
            "castle\n",
            "café",
            "a" * 65,
            123,
            False,
        ]
    ],
)
async def test_invalid_pin_appearance_returns_422(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    method: str,
    field: str,
    value: str | int | bool,
) -> None:
    client, _ = campaigns_client
    path, _, _ = pin_context
    mock_create = mocker.patch("api.services.map_pins.create_map_pin")
    mock_update = mocker.patch("api.services.map_pins.update_map_pin")
    mock_get = mocker.patch("api.services.map_pins.get_map_pin")
    url = f"{path}/pins" + (f"/{uuid.uuid4()}" if method == "patch" else "")

    response = await client.request(method, url, json={"x": 0.5, "y": 0.5, field: value})

    assert response.status_code == 422
    mock_create.assert_not_called()
    mock_update.assert_not_called()
    mock_get.assert_not_called()


@pytest.mark.parametrize("method", ["post", "patch"])
@pytest.mark.parametrize("field", ["x", "y"])
@pytest.mark.parametrize("value", [-0.001, 1.001, None])
async def test_coordinate_validation(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    method: str,
    field: str,
    value: float | None,
) -> None:
    client, _ = campaigns_client
    path, _, _ = pin_context
    mock_create = mocker.patch("api.services.map_pins.create_map_pin")
    mock_update = mocker.patch("api.services.map_pins.update_map_pin")
    body = {"x": 0.5, "y": 0.5, field: value}
    url = f"{path}/pins" + (f"/{uuid.uuid4()}" if method == "patch" else "")

    response = await client.request(method, url, json=body)

    assert response.status_code == 422
    mock_create.assert_not_called()
    mock_update.assert_not_called()


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_invalid_location_returns_400(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    method: str,
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    pin = build_map_pin(map_id=campaign_map.id)
    location_id = uuid.uuid4()
    mocker.patch("api.services.map_pins.get_map_pin", return_value=pin)
    service_name = "create_map_pin" if method == "post" else "update_map_pin"
    mock_mutate = mocker.patch(
        f"api.services.map_pins.{service_name}", side_effect=MapPinLocationError("Invalid location")
    )
    url = f"{path}/pins" + (f"/{pin.id}" if method == "patch" else "")

    response = await client.request(method, url, json={"x": 0.5, "y": 0.5, "location_id": str(location_id)})

    assert response.status_code == 400
    arguments = (ANY, campaign_map, member) if method == "post" else (ANY, campaign_map, pin, member)
    mock_mutate.assert_awaited_once_with(
        *arguments,
        x=0.5,
        y=0.5,
        label=None if method == "post" else MISSING,
        location_id=location_id,
        color=None if method == "post" else MISSING,
        icon=None if method == "post" else MISSING,
    )


@pytest.mark.parametrize("method", ["patch", "delete"])
async def test_missing_or_hidden_pin_returns_404(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    method: str,
) -> None:
    client, _ = campaigns_client
    path, campaign_map, member = pin_context
    pin_id = uuid.uuid4()
    mock_get = mocker.patch("api.services.map_pins.get_map_pin", return_value=None)
    mock_update = mocker.patch("api.services.map_pins.update_map_pin")
    mock_delete = mocker.patch("api.services.map_pins.delete_map_pin")

    response = await client.request(method, f"{path}/pins/{pin_id}", json={})

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign_map.id, pin_id, member)
    mock_update.assert_not_called()
    mock_delete.assert_not_called()


@pytest.mark.parametrize("method", ["get", "post", "patch", "delete"])
@pytest.mark.parametrize("status_code", [401, 403, 404])
async def test_access_errors_short_circuit_pin_services(
    campaigns_client: tuple[AsyncClient, FastAPI],
    pin_context: tuple[str, Map, CampaignMember],
    mocker: MockerFixture,
    method: str,
    status_code: int,
) -> None:
    client, inner_app = campaigns_client
    path, campaign_map, member = pin_context
    mock_map = mocker.patch("api.services.maps.get_map_by_slug", return_value=None)
    if status_code != 404:

        def deny_member() -> CampaignMember:
            raise HTTPException(status_code=status_code)

        inner_app.dependency_overrides[require_campaign_member] = deny_member
    mock_list = mocker.patch("api.services.map_pins.list_map_pins")
    mock_create = mocker.patch("api.services.map_pins.create_map_pin")
    mock_get = mocker.patch("api.services.map_pins.get_map_pin")
    mock_update = mocker.patch("api.services.map_pins.update_map_pin")
    mock_delete = mocker.patch("api.services.map_pins.delete_map_pin")
    url = f"{path}/pins" + (f"/{uuid.uuid4()}" if method in {"patch", "delete"} else "")

    response = await client.request(method, url, json={"x": 0.5, "y": 0.5})

    assert response.status_code == status_code
    if status_code == 404:
        mock_map.assert_awaited_once_with(ANY, campaign_map.campaign_id, campaign_map.slug, member)
    else:
        mock_map.assert_not_called()
    for collaborator in (mock_list, mock_create, mock_get, mock_update, mock_delete):
        collaborator.assert_not_called()

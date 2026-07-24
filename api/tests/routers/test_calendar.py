from unittest.mock import ANY

from fastapi import FastAPI, HTTPException
from httpx import AsyncClient
from pytest_mock import MockerFixture

from api.models import Campaign, MemberRole
from api.routers.campaigns.dependencies import require_campaign_member, require_campaign_owner
from tests.helpers import build_campaign, build_campaign_calendar, build_member

_VALID_DEFINITION = {
    "schema_version": 1,
    "name": "Calendar of Harptos",
    "weekdays": ["1st", "2nd"],
    "months": [{"name": "Hammer", "days": 30}],
    "special_days": [],
    "leap": None,
    "default_year": 1372,
    "default_month": 1,
}


def _allow_member(inner_app: FastAPI, campaign: Campaign, *, role: MemberRole = MemberRole.GM) -> None:
    inner_app.dependency_overrides[require_campaign_member] = lambda: build_member(campaign_id=campaign.id, role=role)


def _allow_owner(inner_app: FastAPI, campaign: Campaign) -> None:
    inner_app.dependency_overrides[require_campaign_owner] = lambda: campaign


def _forbid_owner(inner_app: FastAPI) -> None:
    def _raise() -> Campaign:
        raise HTTPException(status_code=403, detail="Forbidden")

    inner_app.dependency_overrides[require_campaign_owner] = _raise


async def test_get_calendar_returns_200_with_definition(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    calendar = build_campaign_calendar(campaign_id=campaign.id, definition=_VALID_DEFINITION)
    _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.calendars.get_calendar", return_value=calendar)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/calendar")

    assert response.status_code == 200
    body = response.json()
    assert body["definition"]["name"] == "Calendar of Harptos"
    assert "created_at" in body and "id" in body
    mock_get.assert_awaited_once_with(ANY, campaign.id)


async def test_get_calendar_allowed_for_player(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    calendar = build_campaign_calendar(campaign_id=campaign.id, definition=_VALID_DEFINITION)
    _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mocker.patch("api.services.calendars.get_calendar", return_value=calendar)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/calendar")
    assert response.status_code == 200


async def test_get_calendar_returns_404_when_absent(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.calendars.get_calendar", return_value=None)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/calendar")
    assert response.status_code == 404


async def test_put_calendar_upserts_as_owner(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    calendar = build_campaign_calendar(campaign_id=campaign.id, definition=_VALID_DEFINITION)
    _allow_owner(inner_app, campaign)
    mock_upsert = mocker.patch("api.services.calendars.upsert_calendar", return_value=calendar)

    response = await ac.put(f"/api/v1/campaigns/{campaign.slug}/calendar", json=_VALID_DEFINITION)

    assert response.status_code == 200
    mock_upsert.assert_awaited_once_with(ANY, campaign.id, ANY)


async def test_put_calendar_forbidden_for_non_owner(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_owner(inner_app)
    mock_upsert = mocker.patch("api.services.calendars.upsert_calendar")

    response = await ac.put(f"/api/v1/campaigns/{campaign.slug}/calendar", json=_VALID_DEFINITION)

    assert response.status_code == 403
    mock_upsert.assert_not_called()


async def test_put_calendar_rejects_invalid_definition(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_owner(inner_app, campaign)
    mock_upsert = mocker.patch("api.services.calendars.upsert_calendar")

    response = await ac.put(f"/api/v1/campaigns/{campaign.slug}/calendar", json=_VALID_DEFINITION | {"weekdays": []})

    assert response.status_code == 422
    mock_upsert.assert_not_called()


async def test_delete_calendar_as_owner(campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    calendar = build_campaign_calendar(campaign_id=campaign.id)
    _allow_owner(inner_app, campaign)
    mocker.patch("api.services.calendars.get_calendar", return_value=calendar)
    mock_delete = mocker.patch("api.services.calendars.delete_calendar")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/calendar")

    assert response.status_code == 204
    mock_delete.assert_awaited_once_with(ANY, calendar)


async def test_delete_calendar_returns_404_when_absent(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_owner(inner_app, campaign)
    mocker.patch("api.services.calendars.get_calendar", return_value=None)

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/calendar")
    assert response.status_code == 404


async def test_delete_calendar_forbidden_for_non_owner(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_owner(inner_app)
    mock_delete = mocker.patch("api.services.calendars.delete_calendar")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/calendar")

    assert response.status_code == 403
    mock_delete.assert_not_called()

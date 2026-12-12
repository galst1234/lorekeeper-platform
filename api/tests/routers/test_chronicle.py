import uuid
from datetime import UTC, datetime
from unittest.mock import ANY

import pytest
from fastapi import FastAPI, HTTPException
from httpx import AsyncClient
from pydantic_core import MISSING
from pytest_mock import MockerFixture

from api.auth import get_current_user
from api.models import Campaign, CampaignMember, MemberRole, User
from api.routers.campaigns.dependencies import require_campaign_member
from api.services.chronicle import EntrySlugConflictError, InvalidInWorldDateError
from api.services.common.audience import AudienceValidationError
from api.services.common.in_world_date import InWorldDate
from tests.helpers import build_campaign, build_chronicle_entry, build_member, build_user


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


def _authenticate(inner_app: FastAPI, user: User) -> None:
    inner_app.dependency_overrides[get_current_user] = lambda: user


# The `Z`-suffixed timestamp used in request bodies below, parsed to the aware
# datetime Pydantic hands to the service layer — used for exact (non-ANY) assertions.
_OCCURRED_AT = datetime(2024, 1, 15, 19, 0, 0, tzinfo=UTC)


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_in_world_date_rejects_reversed_range(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, method: str
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id)
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, build_user())
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entry)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry", return_value=entry)
    path = f"/api/v1/campaigns/{campaign.slug}/chronicle/entries"
    if method == "patch":
        path += f"/{entry.slug}"

    response = await client.request(
        method,
        path,
        json={
            "slug": entry.slug,
            "title": entry.title,
            "occurred_at": "2024-01-15T19:00:00Z",
            "in_world_date": {"start_day": 10, "end_day": 9},
        },
    )

    assert response.status_code == 422
    assert "end_day" in str(response.json()["detail"])
    mock_create.assert_not_called()
    mock_get.assert_not_called()
    mock_update.assert_not_called()


@pytest.mark.parametrize("method", ["post", "patch"])
@pytest.mark.parametrize("date_payload", [{"start_day": -3, "end_day": 5}, None, "missing"])
async def test_in_world_date_write_delegates_for_player(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
    method: str,
    date_payload: dict | str | None,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    user = build_user()
    entry = build_chronicle_entry(campaign_id=campaign.id, occurred_at=_OCCURRED_AT)
    if isinstance(date_payload, dict):
        entry.in_world_start_day = -3
        entry.in_world_end_day = 5
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entry)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry", return_value=entry)
    payload = {
        "slug": entry.slug,
        "title": entry.title,
        "occurred_at": "2024-01-15T19:00:00Z",
        "advance_current_date": True,
    }
    if date_payload != "missing":
        payload["in_world_date"] = date_payload
    path = f"/api/v1/campaigns/{campaign.slug}/chronicle/entries"
    if method == "patch":
        path += f"/{entry.slug}"

    response = await client.request(method, path, json=payload)

    assert response.status_code == (201 if method == "post" else 200)
    assert response.json()["in_world_date"] == (date_payload if isinstance(date_payload, dict) else None)
    expected_date = InWorldDate(start_day=-3, end_day=5) if isinstance(date_payload, dict) else None
    if method == "post":
        mock_create.assert_awaited_once_with(
            ANY,
            campaign_id=campaign.id,
            slug=entry.slug,
            title=entry.title,
            occurred_at=_OCCURRED_AT,
            body=None,
            author_id=user.id,
            restricted=False,
            audience_user_ids=[],
            tags=[],
            in_world_date=expected_date,
            advance_current_date=True,
        )
        mock_update.assert_not_called()
    else:
        mock_get.assert_awaited_once_with(ANY, campaign.id, entry.slug, member, for_update=True)
        mock_update.assert_awaited_once_with(
            ANY,
            entry,
            title=entry.title,
            occurred_at=_OCCURRED_AT,
            body=MISSING,
            restricted=MISSING,
            audience_user_ids=[],
            tags=MISSING,
            in_world_date=MISSING if date_payload == "missing" else expected_date,
            advance_current_date=True,
        )
        mock_create.assert_not_called()


@pytest.mark.parametrize("method", ["post", "patch"])
@pytest.mark.parametrize(
    "detail",
    [
        "An in-world date requires a calendar configured for this campaign",
        "in_world_date days must be within -10000000..10000009",
    ],
)
async def test_in_world_date_service_error_returns_422(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
    method: str,
    detail: str,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    user = build_user()
    entry = build_chronicle_entry(campaign_id=campaign.id, occurred_at=_OCCURRED_AT)
    member = _allow_member(inner_app, campaign)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", side_effect=InvalidInWorldDateError(detail))
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry", side_effect=InvalidInWorldDateError(detail))
    path = f"/api/v1/campaigns/{campaign.slug}/chronicle/entries"
    if method == "patch":
        path += f"/{entry.slug}"

    response = await client.request(
        method,
        path,
        json={
            "slug": entry.slug,
            "title": entry.title,
            "occurred_at": "2024-01-15T19:00:00Z",
            "in_world_date": {"start_day": 1, "end_day": 2},
        },
    )

    assert response.status_code == 422
    assert response.json()["detail"] == detail
    if method == "post":
        mock_create.assert_awaited_once_with(
            ANY,
            campaign_id=campaign.id,
            slug=entry.slug,
            title=entry.title,
            occurred_at=_OCCURRED_AT,
            body=None,
            author_id=user.id,
            restricted=False,
            audience_user_ids=[],
            tags=[],
            in_world_date=InWorldDate(start_day=1, end_day=2),
            advance_current_date=False,
        )
        mock_update.assert_not_called()
    else:
        mock_get.assert_awaited_once_with(ANY, campaign.id, entry.slug, member, for_update=True)
        mock_update.assert_awaited_once_with(
            ANY,
            entry,
            title=entry.title,
            occurred_at=_OCCURRED_AT,
            body=MISSING,
            restricted=MISSING,
            audience_user_ids=[],
            tags=MISSING,
            in_world_date=InWorldDate(start_day=1, end_day=2),
            advance_current_date=False,
        )
        mock_create.assert_not_called()


@pytest.mark.parametrize("dated", [False, True])
async def test_in_world_date_list_and_detail_shape(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
    dated: bool,
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id)
    if dated:
        entry.in_world_start_day = 0
        entry.in_world_end_day = 0
    member = _allow_member(inner_app, campaign)
    mock_list = mocker.patch("api.services.chronicle.list_entries", return_value=[entry])
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    path = f"/api/v1/campaigns/{campaign.slug}/chronicle/entries"

    list_response = await client.get(path)
    detail_response = await client.get(f"{path}/{entry.slug}")

    assert list_response.status_code == 200
    assert detail_response.status_code == 200
    expected_date = {"start_day": 0, "end_day": 0} if dated else None
    assert list_response.json()[0]["in_world_date"] == expected_date
    assert detail_response.json()["in_world_date"] == expected_date
    mock_list.assert_awaited_once_with(ANY, campaign.id, member)
    mock_get.assert_awaited_once_with(ANY, campaign.id, entry.slug, member)


# --- List ---
#
# Ordering (`list_entries` sorts by `occurred_at.desc()`) is not re-tested here:
# a mocked router test can only prove the mock returns what it was told to
# return. That guarantee is covered by the sociable test in
# tests/services/test_chronicle.py.


async def test_list_chronicle_entries_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", title="Session One")
    member = _allow_member(inner_app, campaign)
    mock_list = mocker.patch("api.services.chronicle.list_entries", return_value=[entry])

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries")

    assert response.status_code == 200
    data = response.json()
    assert len(data) == 1
    assert data[0]["title"] == "Session One"
    assert data[0]["slug"] == "session-one"
    assert "author" not in data[0]
    mock_list.assert_awaited_once_with(ANY, campaign.id, member)


async def test_list_chronicle_entries_delegates_member_for_player(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_list = mocker.patch("api.services.chronicle.list_entries", return_value=[])

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries")

    assert response.status_code == 200
    mock_list.assert_awaited_once_with(ANY, campaign.id, member)


async def test_list_chronicle_entries_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_list = mocker.patch("api.services.chronicle.list_entries")

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries")

    assert response.status_code == 403
    mock_list.assert_not_called()


# --- Create ---


async def test_create_chronicle_entry_returns_201(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(
        campaign_id=campaign.id,
        slug="the-fall-of-blackspire",
        title="The Fall of Blackspire",
        body="The party stormed the keep at dusk.",
    )
    user = build_user()
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entry)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={
            "slug": "the-fall-of-blackspire",
            "title": "The Fall of Blackspire",
            "occurred_at": "2024-01-15T19:00:00Z",
            "body": "The party stormed the keep at dusk.",
        },
    )

    assert response.status_code == 201
    data = response.json()
    assert data["slug"] == "the-fall-of-blackspire"
    assert data["title"] == "The Fall of Blackspire"
    assert data["body"] == "The party stormed the keep at dusk."
    assert "author" not in data
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="the-fall-of-blackspire",
        title="The Fall of Blackspire",
        occurred_at=_OCCURRED_AT,
        body="The party stormed the keep at dusk.",
        author_id=user.id,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        in_world_date=None,
        advance_current_date=False,
    )


async def test_create_chronicle_entry_sets_author_to_current_user(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    user = build_user(display_name="Bram")
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", title="Session One")
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entry)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "session-one", "title": "Session One", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 201
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="session-one",
        title="Session One",
        occurred_at=_OCCURRED_AT,
        body=None,
        author_id=user.id,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        in_world_date=None,
        advance_current_date=False,
    )


async def test_create_chronicle_entry_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    _authenticate(inner_app, build_user())
    mock_create = mocker.patch("api.services.chronicle.create_entry")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "session-one", "title": "Session One", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 403
    mock_create.assert_not_called()


async def test_create_chronicle_entry_empty_title_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, build_user())
    mock_create = mocker.patch("api.services.chronicle.create_entry")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "session-one", "title": "  ", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_chronicle_entry_invalid_slug_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, build_user())
    mock_create = mocker.patch("api.services.chronicle.create_entry")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "Session One!", "title": "Session One", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_chronicle_entry_naive_occurred_at_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, build_user())
    mock_create = mocker.patch("api.services.chronicle.create_entry")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "session-one", "title": "Session One", "occurred_at": "2024-01-15T19:00:00"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_chronicle_entry_reserved_slug_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, build_user())
    mock_create = mocker.patch("api.services.chronicle.create_entry")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "new", "title": "New Entry", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_chronicle_entry_slug_conflict_returns_409(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    user = build_user()
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", side_effect=EntrySlugConflictError())

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "session-one", "title": "Another Session One", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 409
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="session-one",
        title="Another Session One",
        occurred_at=_OCCURRED_AT,
        body=None,
        author_id=user.id,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        in_world_date=None,
        advance_current_date=False,
    )


async def test_create_chronicle_entry_player_member_can_create(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    user = build_user()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", title="Session One")
    _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entry)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "session-one", "title": "Session One", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 201
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="session-one",
        title="Session One",
        occurred_at=_OCCURRED_AT,
        body=None,
        author_id=user.id,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        in_world_date=None,
        advance_current_date=False,
    )


async def test_create_chronicle_entry_restricted_defaults_false(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    user = build_user()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", restricted=False)
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entry)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={"slug": "session-one", "title": "Session One", "occurred_at": "2024-01-15T19:00:00Z"},
    )

    assert response.status_code == 201
    assert response.json()["restricted"] is False
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="session-one",
        title="Session One",
        occurred_at=_OCCURRED_AT,
        body=None,
        author_id=user.id,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        in_world_date=None,
        advance_current_date=False,
    )


async def test_create_chronicle_entry_gm_can_set_restricted_true(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    user = build_user()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", restricted=True)
    _allow_member(inner_app, campaign)
    _authenticate(inner_app, user)
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entry)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries",
        json={
            "slug": "session-one",
            "title": "Session One",
            "occurred_at": "2024-01-15T19:00:00Z",
            "restricted": True,
        },
    )

    assert response.status_code == 201
    assert response.json()["restricted"] is True
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="session-one",
        title="Session One",
        occurred_at=_OCCURRED_AT,
        body=None,
        author_id=user.id,
        restricted=True,
        audience_user_ids=[],
        tags=[],
        in_world_date=None,
        advance_current_date=False,
    )


# --- Get ---


async def test_get_chronicle_entry_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", title="Session One")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/session-one")

    assert response.status_code == 200
    assert response.json()["title"] == "Session One"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "session-one", member)


async def test_get_chronicle_entry_delegates_member_for_player(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", title="Session One")
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/session-one")

    assert response.status_code == 200
    mock_get.assert_awaited_once_with(ANY, campaign.id, "session-one", member)


async def test_get_chronicle_entry_includes_author(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    author = build_user(display_name="Aria")
    entry = build_chronicle_entry(campaign_id=campaign.id, author_id=author.id, author=author)
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/{entry.slug}")

    assert response.status_code == 200
    assert response.json()["author"] == {"id": str(author.id), "display_name": "Aria"}
    mock_get.assert_awaited_once_with(ANY, campaign.id, entry.slug, member)


async def test_get_chronicle_entry_author_null_when_unset(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, author_id=None, author=None)
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/{entry.slug}")

    assert response.status_code == 200
    assert response.json()["author"] is None
    mock_get.assert_awaited_once_with(ANY, campaign.id, entry.slug, member)


async def test_get_chronicle_entry_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug")

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/session-one")

    assert response.status_code == 403
    mock_get.assert_not_called()


async def test_get_chronicle_entry_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=None)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/nonexistent-entry")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-entry", member)


# --- Patch ---


async def test_patch_chronicle_entry_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="old-entry", title="Old")
    updated = build_chronicle_entry(campaign_id=campaign.id, slug="old-entry", title="New")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/old-entry",
        json={"title": "New"},
    )

    assert response.status_code == 200
    assert response.json()["title"] == "New"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "old-entry", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        entry,
        title="New",
        occurred_at=MISSING,
        body=MISSING,
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
        in_world_date=MISSING,
        advance_current_date=False,
    )


async def test_patch_chronicle_entry_ignores_slug_and_author_id(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="original-slug")
    updated = build_chronicle_entry(campaign_id=campaign.id, slug="original-slug", title="Updated Title")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/original-slug",
        json={"slug": "new-slug", "author_id": str(uuid.uuid4()), "title": "Updated Title"},
    )

    assert response.status_code == 200
    assert response.json()["slug"] == "original-slug"
    assert response.json()["title"] == "Updated Title"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "original-slug", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        entry,
        title="Updated Title",
        occurred_at=MISSING,
        body=MISSING,
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
        in_world_date=MISSING,
        advance_current_date=False,
    )


async def test_patch_chronicle_entry_naive_occurred_at_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="old-entry")
    _allow_member(inner_app, campaign)
    mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry")

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/old-entry",
        json={"occurred_at": "2024-01-15T19:00:00"},
    )

    assert response.status_code == 422
    mock_update.assert_not_called()


async def test_patch_chronicle_entry_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug")
    mock_update = mocker.patch("api.services.chronicle.update_entry")

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/session-one",
        json={"title": "New"},
    )

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_update.assert_not_called()


async def test_patch_chronicle_entry_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=None)
    mock_update = mocker.patch("api.services.chronicle.update_entry")

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/nonexistent-entry",
        json={"title": "New"},
    )

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-entry", member, for_update=True)
    mock_update.assert_not_called()


async def test_patch_chronicle_entry_gm_can_set_restricted_true(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", restricted=False)
    updated = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", restricted=True)
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/session-one",
        json={"restricted": True},
    )

    assert response.status_code == 200
    assert response.json()["restricted"] is True
    mock_get.assert_awaited_once_with(ANY, campaign.id, "session-one", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        entry,
        title=MISSING,
        occurred_at=MISSING,
        body=MISSING,
        restricted=True,
        audience_user_ids=[],
        tags=MISSING,
        in_world_date=MISSING,
        advance_current_date=False,
    )


async def test_patch_chronicle_entry_player_can_update_non_restricted_fields(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", title="Old")
    updated = build_chronicle_entry(campaign_id=campaign.id, slug="session-one", title="New")
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_update = mocker.patch("api.services.chronicle.update_entry", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/session-one",
        json={"title": "New"},
    )

    assert response.status_code == 200
    assert response.json()["title"] == "New"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "session-one", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        entry,
        title="New",
        occurred_at=MISSING,
        body=MISSING,
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
        in_world_date=MISSING,
        advance_current_date=False,
    )


# --- Delete ---


async def test_delete_chronicle_entry_returns_204(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id)
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_delete = mocker.patch("api.services.chronicle.delete_entry")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/{entry.slug}")

    assert response.status_code == 204
    mock_get.assert_awaited_once_with(ANY, campaign.id, entry.slug, member, for_update=True)
    mock_delete.assert_awaited_once_with(ANY, entry)


async def test_delete_chronicle_entry_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug")
    mock_delete = mocker.patch("api.services.chronicle.delete_entry")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/session-one")

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_delete.assert_not_called()


async def test_delete_chronicle_entry_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=None)
    mock_delete = mocker.patch("api.services.chronicle.delete_entry")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/nonexistent-entry")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-entry", member, for_update=True)
    mock_delete.assert_not_called()


async def test_delete_chronicle_entry_player_member_can_delete(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    entry = build_chronicle_entry(campaign_id=campaign.id)
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entry)
    mock_delete = mocker.patch("api.services.chronicle.delete_entry")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/{entry.slug}")

    assert response.status_code == 204
    mock_get.assert_awaited_once_with(ANY, campaign.id, entry.slug, member, for_update=True)
    mock_delete.assert_awaited_once_with(ANY, entry)


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_audience_preparation_is_delegated_for_restricted_player(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, method: str
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    _authenticate(inner_app, build_user())
    stored_audience = [uuid.uuid4()]
    entity = build_chronicle_entry(campaign_id=campaign.id, slug="test-entry", audience_user_ids=stored_audience)
    mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entity)
    mock_create = mocker.patch("api.services.chronicle.create_entry", return_value=entity)
    mock_update = mocker.patch("api.services.chronicle.update_entry", return_value=entity)
    supplied_audience = [uuid.uuid4()]
    prepared_audience = [*supplied_audience, member.user_id]
    preparation = mocker.patch(
        f"api.services.common.audience.prepare_{'create' if method == 'post' else 'patch'}_audience",
        return_value=prepared_audience,
    )
    payload = {"slug": "test-entry", "title": "Test Entry", "occurred_at": "2024-01-15T19:00:00Z", "restricted": True}
    payload["audience_user_ids"] = [str(user_id) for user_id in supplied_audience]
    path = f"/api/v1/campaigns/{campaign.slug}/chronicle/entries"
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
    _authenticate(inner_app, build_user())
    entity = build_chronicle_entry(campaign_id=campaign.id, slug="test-entry")
    mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entity)
    mock_create = mocker.patch("api.services.chronicle.create_entry")
    mock_update = mocker.patch("api.services.chronicle.update_entry")
    preparation = mocker.patch(
        f"api.services.common.audience.prepare_{'create' if method == 'post' else 'patch'}_audience",
        side_effect=AudienceValidationError("Invalid audience"),
    )
    path = f"/api/v1/campaigns/{campaign.slug}/chronicle/entries"
    if method == "patch":
        path += "/test-entry"

    response = await client.request(
        method,
        path,
        json={"slug": "test-entry", "title": "Test Entry", "occurred_at": "2024-01-15T19:00:00Z", "restricted": True},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "Invalid audience"
    preparation.assert_awaited_once()
    mock_create.assert_not_called()
    mock_update.assert_not_called()


async def test_response_includes_audience(campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    entity = build_chronicle_entry(campaign_id=campaign.id, slug="test-entry", audience_user_ids=[member.user_id])
    mock_get = mocker.patch("api.services.chronicle.get_entry_by_slug", return_value=entity)

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/chronicle/entries/test-entry")

    assert response.status_code == 200
    assert response.json()["audience_user_ids"] == [str(member.user_id)]
    mock_get.assert_awaited_once_with(ANY, campaign.id, "test-entry", member)

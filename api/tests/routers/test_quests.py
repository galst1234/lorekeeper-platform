import uuid
from unittest.mock import ANY

import pytest
from fastapi import FastAPI, HTTPException
from httpx import AsyncClient
from pydantic_core import MISSING
from pytest_mock import MockerFixture

from api.models import Campaign, CampaignMember, MemberRole, QuestStatus
from api.routers.campaigns.dependencies import require_campaign_member
from api.services.common.audience import AudienceValidationError
from api.services.quest_groups import QuestGroupValidationError
from api.services.quests import QuestSlugConflictError
from tests.helpers import build_campaign, build_member, build_quest


@pytest.mark.parametrize("method", ["post", "patch"])
@pytest.mark.parametrize("group_id", [None, uuid.uuid4()])
async def test_quest_group_assignment_delegated(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, method: str, group_id: uuid.UUID | None
) -> None:
    client, application = campaigns_client
    campaign = build_campaign()
    member = _allow_member(application, campaign)
    quest = build_quest(campaign_id=campaign.id, group_id=group_id)
    mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    operation = "create_quest" if method == "post" else "update_quest"
    service = mocker.patch(f"api.services.quests.{operation}", return_value=quest)
    body = {"group_id": str(group_id) if group_id else None}
    path = f"/api/v1/campaigns/{campaign.slug}/quests"
    if method == "post":
        body.update({"slug": quest.slug, "title": quest.title})
    else:
        path += f"/{quest.slug}"
    response = await client.request(method, path, json=body)
    assert response.status_code == (201 if method == "post" else 200)
    assert response.json()["group_id"] == body["group_id"]
    if method == "post":
        service.assert_awaited_once_with(
            ANY,
            campaign_id=member.campaign_id,
            slug=quest.slug,
            title=quest.title,
            description=None,
            status=QuestStatus.ACTIVE,
            group_id=group_id,
            restricted=False,
            audience_user_ids=[],
            tags=[],
        )
    else:
        service.assert_awaited_once_with(
            ANY,
            quest,
            title=MISSING,
            description=MISSING,
            status=MISSING,
            group_id=group_id,
            restricted=MISSING,
            audience_user_ids=[],
            tags=MISSING,
        )


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_invalid_quest_group_maps_to_422(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, method: str
) -> None:
    client, application = campaigns_client
    campaign = build_campaign()
    _allow_member(application, campaign)
    quest = build_quest(campaign_id=campaign.id)
    mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    operation = "create_quest" if method == "post" else "update_quest"
    service = mocker.patch(
        f"api.services.quests.{operation}", side_effect=QuestGroupValidationError("Invalid quest group")
    )
    path = f"/api/v1/campaigns/{campaign.slug}/quests"
    if method == "patch":
        path += f"/{quest.slug}"
    group_id = uuid.uuid4()
    response = await client.request(
        method, path, json={"slug": quest.slug, "title": quest.title, "group_id": str(group_id)}
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "Invalid quest group"
    service.assert_awaited_once()
    assert service.call_args.kwargs["group_id"] == group_id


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


# --- List ---


async def test_list_quests_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue", status=QuestStatus.COMPLETED)
    member = _allow_member(inner_app, campaign)
    mock_list = mocker.patch("api.services.quests.list_quests", return_value=[quest])

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/quests")

    assert response.status_code == 200
    data = response.json()
    assert len(data) == 1
    assert data[0]["title"] == "Rescue"
    assert data[0]["slug"] == "rescue"
    assert data[0]["status"] == "completed"
    assert "image_url" not in data[0]
    mock_list.assert_awaited_once_with(ANY, campaign.id, member)


async def test_list_quests_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_list = mocker.patch("api.services.quests.list_quests")

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/quests")

    assert response.status_code == 403
    mock_list.assert_not_called()


# --- Create ---


async def test_create_quest_returns_201(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue", description=None)
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest", return_value=quest)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "Rescue"},
    )

    assert response.status_code == 201
    data = response.json()
    assert data["slug"] == "rescue"
    assert data["title"] == "Rescue"
    assert data["description"] is None
    assert data["status"] == "active"
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="rescue",
        title="Rescue",
        description=None,
        status=QuestStatus.ACTIVE,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        group_id=None,
    )


async def test_create_quest_with_status_passes_status(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue", status=QuestStatus.FAILED)
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest", return_value=quest)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "Rescue", "status": "failed"},
    )

    assert response.status_code == 201
    assert response.json()["status"] == "failed"
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="rescue",
        title="Rescue",
        description=None,
        status=QuestStatus.FAILED,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        group_id=None,
    )


async def test_create_quest_invalid_status_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "Rescue", "status": "pending"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_quest_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_create = mocker.patch("api.services.quests.create_quest")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "Rescue"},
    )

    assert response.status_code == 403
    mock_create.assert_not_called()


async def test_create_quest_empty_title_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "  "},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_quest_invalid_slug_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "Rescue The Miller", "title": "Rescue"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_quest_reserved_slug_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest")

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "new", "title": "New Quest"},
    )

    assert response.status_code == 422
    mock_create.assert_not_called()


async def test_create_quest_slug_conflict_returns_409(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest", side_effect=QuestSlugConflictError())

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "Another Rescue"},
    )

    assert response.status_code == 409
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="rescue",
        title="Another Rescue",
        description=None,
        status=QuestStatus.ACTIVE,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        group_id=None,
    )


async def test_create_quest_player_member_can_create(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue")
    _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_create = mocker.patch("api.services.quests.create_quest", return_value=quest)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "Rescue"},
    )

    assert response.status_code == 201
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="rescue",
        title="Rescue",
        description=None,
        status=QuestStatus.ACTIVE,
        restricted=False,
        audience_user_ids=[],
        tags=[],
        group_id=None,
    )


async def test_create_quest_gm_can_set_restricted_true(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue", restricted=True)
    _allow_member(inner_app, campaign)
    mock_create = mocker.patch("api.services.quests.create_quest", return_value=quest)

    response = await ac.post(
        f"/api/v1/campaigns/{campaign.slug}/quests",
        json={"slug": "rescue", "title": "Rescue", "restricted": True},
    )

    assert response.status_code == 201
    assert response.json()["restricted"] is True
    mock_create.assert_awaited_once_with(
        ANY,
        campaign_id=campaign.id,
        slug="rescue",
        title="Rescue",
        description=None,
        status=QuestStatus.ACTIVE,
        restricted=True,
        audience_user_ids=[],
        tags=[],
        group_id=None,
    )


# --- Get ---


async def test_get_quest_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue", description="Goblins took him")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/quests/rescue")

    assert response.status_code == 200
    data = response.json()
    assert data["title"] == "Rescue"
    assert data["slug"] == "rescue"
    assert data["description"] == "Goblins took him"
    assert data["status"] == "active"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "rescue", member)


async def test_get_quest_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug")

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/quests/rescue")

    assert response.status_code == 403
    mock_get.assert_not_called()


async def test_get_quest_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=None)

    response = await ac.get(f"/api/v1/campaigns/{campaign.slug}/quests/nonexistent-quest")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-quest", member)


# --- Patch ---


async def test_patch_quest_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue", description="Original")
    updated = build_quest(campaign_id=campaign.id, slug="rescue", title="Rescue Again", description="Updated")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    mock_update = mocker.patch("api.services.quests.update_quest", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/quests/rescue",
        json={"title": "Rescue Again", "description": "Updated"},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["title"] == "Rescue Again"
    assert data["description"] == "Updated"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "rescue", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        quest,
        title="Rescue Again",
        description="Updated",
        status=MISSING,
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
        group_id=MISSING,
    )


async def test_patch_quest_status_returns_200(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue")
    updated = build_quest(campaign_id=campaign.id, slug="rescue", status=QuestStatus.COMPLETED)
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    mock_update = mocker.patch("api.services.quests.update_quest", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/quests/rescue",
        json={"status": "completed"},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "rescue", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        quest,
        title=MISSING,
        description=MISSING,
        status=QuestStatus.COMPLETED,
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
        group_id=MISSING,
    )


async def test_patch_quest_invalid_status_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug")
    mock_update = mocker.patch("api.services.quests.update_quest")

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/quests/rescue",
        json={"status": "pending"},
    )

    assert response.status_code == 422
    mock_get.assert_not_called()
    mock_update.assert_not_called()


async def test_patch_quest_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug")
    mock_update = mocker.patch("api.services.quests.update_quest")

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/quests/rescue",
        json={"title": "Rescue Again"},
    )

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_update.assert_not_called()


async def test_patch_quest_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=None)
    mock_update = mocker.patch("api.services.quests.update_quest")

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/quests/nonexistent-quest",
        json={"title": "Rescue Again"},
    )

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-quest", member, for_update=True)
    mock_update.assert_not_called()


async def test_patch_quest_player_member_can_patch(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue")
    updated = build_quest(campaign_id=campaign.id, slug="rescue", description="Player update")
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    mock_update = mocker.patch("api.services.quests.update_quest", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/quests/rescue",
        json={"description": "Player update"},
    )

    assert response.status_code == 200
    assert response.json()["description"] == "Player update"
    mock_get.assert_awaited_once_with(ANY, campaign.id, "rescue", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        quest,
        title=MISSING,
        description="Player update",
        status=MISSING,
        restricted=MISSING,
        audience_user_ids=[],
        tags=MISSING,
        group_id=MISSING,
    )


async def test_patch_quest_gm_can_set_restricted_true(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue", restricted=False)
    updated = build_quest(campaign_id=campaign.id, slug="rescue", restricted=True)
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    mock_update = mocker.patch("api.services.quests.update_quest", return_value=updated)

    response = await ac.patch(
        f"/api/v1/campaigns/{campaign.slug}/quests/rescue",
        json={"restricted": True},
    )

    assert response.status_code == 200
    assert response.json()["restricted"] is True
    mock_get.assert_awaited_once_with(ANY, campaign.id, "rescue", member, for_update=True)
    mock_update.assert_awaited_once_with(
        ANY,
        quest,
        title=MISSING,
        description=MISSING,
        status=MISSING,
        restricted=True,
        audience_user_ids=[],
        tags=MISSING,
        group_id=MISSING,
    )


# --- Delete ---


async def test_delete_quest_returns_204(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue")
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    mock_delete = mocker.patch("api.services.quests.delete_quest")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/quests/rescue")

    assert response.status_code == 204
    mock_get.assert_awaited_once_with(ANY, campaign.id, "rescue", member, for_update=True)
    mock_delete.assert_awaited_once_with(ANY, quest)


async def test_delete_quest_returns_403_for_non_member(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    _forbid_member(inner_app)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug")
    mock_delete = mocker.patch("api.services.quests.delete_quest")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/quests/rescue")

    assert response.status_code == 403
    mock_get.assert_not_called()
    mock_delete.assert_not_called()


async def test_delete_quest_returns_404_not_found(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=None)
    mock_delete = mocker.patch("api.services.quests.delete_quest")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/quests/nonexistent-quest")

    assert response.status_code == 404
    mock_get.assert_awaited_once_with(ANY, campaign.id, "nonexistent-quest", member, for_update=True)
    mock_delete.assert_not_called()


async def test_delete_quest_player_member_can_delete(
    campaigns_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> None:
    ac, inner_app = campaigns_client
    campaign = build_campaign()
    quest = build_quest(campaign_id=campaign.id, slug="rescue")
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=quest)
    mock_delete = mocker.patch("api.services.quests.delete_quest")

    response = await ac.delete(f"/api/v1/campaigns/{campaign.slug}/quests/rescue")

    assert response.status_code == 204
    mock_get.assert_awaited_once_with(ANY, campaign.id, "rescue", member, for_update=True)
    mock_delete.assert_awaited_once_with(ANY, quest)


# --- Audience ---


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_audience_preparation_is_delegated_for_restricted_player(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, method: str
) -> None:
    client, inner_app = campaigns_client
    campaign = build_campaign()
    member = _allow_member(inner_app, campaign, role=MemberRole.PLAYER)
    stored_audience = [uuid.uuid4()]
    entity = build_quest(campaign_id=campaign.id, slug="test-quest", audience_user_ids=stored_audience)
    mocker.patch("api.services.quests.get_quest_by_slug", return_value=entity)
    mock_create = mocker.patch("api.services.quests.create_quest", return_value=entity)
    mock_update = mocker.patch("api.services.quests.update_quest", return_value=entity)
    supplied_audience = [uuid.uuid4()]
    prepared_audience = [*supplied_audience, member.user_id]
    preparation = mocker.patch(
        f"api.services.common.audience.prepare_{'create' if method == 'post' else 'patch'}_audience",
        return_value=prepared_audience,
    )
    payload = {"slug": "test-quest", "title": "Test Quest", "restricted": True}
    payload["audience_user_ids"] = [str(user_id) for user_id in supplied_audience]
    path = f"/api/v1/campaigns/{campaign.slug}/quests"
    if method == "patch":
        path += "/test-quest"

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
    entity = build_quest(campaign_id=campaign.id, slug="test-quest")
    mocker.patch("api.services.quests.get_quest_by_slug", return_value=entity)
    mock_create = mocker.patch("api.services.quests.create_quest")
    mock_update = mocker.patch("api.services.quests.update_quest")
    preparation = mocker.patch(
        f"api.services.common.audience.prepare_{'create' if method == 'post' else 'patch'}_audience",
        side_effect=AudienceValidationError("Invalid audience"),
    )
    path = f"/api/v1/campaigns/{campaign.slug}/quests"
    if method == "patch":
        path += "/test-quest"

    response = await client.request(
        method, path, json={"slug": "test-quest", "title": "Test Quest", "restricted": True}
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
    entity = build_quest(campaign_id=campaign.id, slug="test-quest", audience_user_ids=[member.user_id])
    mock_get = mocker.patch("api.services.quests.get_quest_by_slug", return_value=entity)

    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/quests/test-quest")

    assert response.status_code == 200
    assert response.json()["audience_user_ids"] == [str(member.user_id)]
    mock_get.assert_awaited_once_with(ANY, campaign.id, "test-quest", member)

from unittest.mock import ANY

import pytest
from fastapi import FastAPI, HTTPException
from httpx import AsyncClient
from pytest_mock import MockerFixture

from api.routers.campaigns.dependencies import require_campaign_member, require_campaign_owner
from api.services.quest_groups import QuestGroupData, QuestGroupTree, QuestGroupValidationError, QuestSubgroupData
from tests.helpers import build_campaign, build_member, build_quest_group


async def test_get_delegates_visibility_and_returns_tree(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture
) -> None:
    client, application = campaigns_client
    campaign = build_campaign()
    member = build_member(campaign_id=campaign.id)
    group = build_quest_group(campaign_id=campaign.id)
    subgroup = build_quest_group(campaign_id=campaign.id, parent_id=group.id, name="Main Quests")
    application.dependency_overrides[require_campaign_member] = lambda: member
    tree = [QuestGroupTree(group=group, subgroups=[subgroup])]
    service = mocker.patch("api.services.quest_groups.list_quest_groups", return_value=tree)
    response = await client.get(f"/api/v1/campaigns/{campaign.slug}/quest-groups")
    assert response.status_code == 200
    assert response.json() == {
        "groups": [
            {"id": str(group.id), "name": group.name, "subgroups": [{"id": str(subgroup.id), "name": subgroup.name}]}
        ]
    }
    service.assert_awaited_once_with(ANY, campaign.id, member)


async def test_put_trims_and_delegates(campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture) -> None:
    client, application = campaigns_client
    campaign = build_campaign()
    application.dependency_overrides[require_campaign_owner] = lambda: campaign
    group = build_quest_group(campaign_id=campaign.id)
    subgroup = build_quest_group(campaign_id=campaign.id, parent_id=group.id, name="Main Quests")
    service = mocker.patch(
        "api.services.quest_groups.replace_quest_groups",
        return_value=[QuestGroupTree(group=group, subgroups=[subgroup])],
    )
    response = await client.put(
        f"/api/v1/campaigns/{campaign.slug}/quest-groups",
        json={
            "groups": [
                {
                    "id": str(group.id),
                    "name": " Act One ",
                    "subgroups": [{"id": str(subgroup.id), "name": " Main Quests "}, {"name": " New subgroup "}],
                }
            ]
        },
    )
    assert response.status_code == 200
    assert response.json()["groups"][0]["id"] == str(group.id)
    assert response.json()["groups"][0]["subgroups"] == [{"id": str(subgroup.id), "name": subgroup.name}]
    service.assert_awaited_once_with(
        ANY,
        campaign.id,
        [
            QuestGroupData(
                id=group.id,
                name="Act One",
                subgroups=[
                    QuestSubgroupData(id=subgroup.id, name="Main Quests"),
                    QuestSubgroupData(name="New subgroup"),
                ],
            )
        ],
    )


@pytest.mark.parametrize("status_code", [401, 403, 404])
@pytest.mark.parametrize("method", ["get", "put"])
async def test_permission_errors_do_not_call_service(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, status_code: int, method: str
) -> None:
    client, application = campaigns_client
    campaign = build_campaign()

    def deny() -> None:
        raise HTTPException(status_code=status_code)

    dependency = require_campaign_member if method == "get" else require_campaign_owner
    application.dependency_overrides[dependency] = deny
    service = mocker.patch(f"api.services.quest_groups.{'list' if method == 'get' else 'replace'}_quest_groups")
    response = await client.request(method, f"/api/v1/campaigns/{campaign.slug}/quest-groups", json={"groups": []})
    assert response.status_code == status_code
    service.assert_not_called()


@pytest.mark.parametrize(
    "group",
    [
        {"name": "  "},
        {"name": "Main", "subgroups": [{"name": " "}]},
        {"name": "Main", "subgroups": [{"name": "Sub", "subgroups": []}]},
    ],
)
async def test_invalid_names_and_depth_rejected(
    campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture, group: dict
) -> None:
    client, application = campaigns_client
    campaign = build_campaign()
    application.dependency_overrides[require_campaign_owner] = lambda: campaign
    service = mocker.patch("api.services.quest_groups.replace_quest_groups")
    response = await client.put(f"/api/v1/campaigns/{campaign.slug}/quest-groups", json={"groups": [group]})
    assert response.status_code == 422
    service.assert_not_called()


async def test_domain_error_maps_to_422(campaigns_client: tuple[AsyncClient, FastAPI], mocker: MockerFixture) -> None:
    client, application = campaigns_client
    campaign = build_campaign()
    application.dependency_overrides[require_campaign_owner] = lambda: campaign
    service = mocker.patch(
        "api.services.quest_groups.replace_quest_groups", side_effect=QuestGroupValidationError("Invalid group")
    )
    response = await client.put(f"/api/v1/campaigns/{campaign.slug}/quest-groups", json={"groups": []})
    assert response.status_code == 422
    assert response.json()["detail"] == "Invalid group"
    service.assert_awaited_once_with(ANY, campaign.id, [])

import uuid
from collections.abc import AsyncGenerator

import pytest
from fastapi import FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient
from pydantic import MISSING
from pytest_mock import MockerFixture

from api.database import get_db
from api.models import CampaignMember, Character, Secret
from api.routers.campaigns.dependencies import require_campaign_member
from api.routers.campaigns.secrets import router
from api.services.common.audience import AudienceValidationError
from api.services.secrets import SecretEntityType
from tests.helpers import build_character, build_member, build_secret


@pytest.fixture(scope="session", autouse=True)
async def create_test_tables() -> None:
    """These solitary router tests use no database."""


@pytest.fixture
async def secret_client() -> AsyncGenerator[tuple[AsyncClient, FastAPI]]:
    application = FastAPI()
    application.include_router(router, prefix="/api/v1/campaigns/{slug}")
    application.dependency_overrides[get_db] = lambda: None
    async with AsyncClient(transport=ASGITransport(app=application), base_url="http://test") as client:
        yield client, application


@pytest.fixture
def secret_context(
    secret_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
) -> tuple[str, Character, CampaignMember, Secret]:
    _, application = secret_client
    entity = build_character()
    member = build_member(campaign_id=entity.campaign_id)
    secret = build_secret(entity_id=entity.id)
    application.dependency_overrides[require_campaign_member] = lambda: member
    mocker.patch("api.services.secrets.get_secret_entity", return_value=entity)
    mocker.patch("api.services.secrets.get_secret", return_value=secret)
    return "/api/v1/campaigns/example/entities/character/test-character/secrets", entity, member, secret


async def test_list_secrets(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
) -> None:
    client, _ = secret_client
    path, entity, member, secret = secret_context
    mock_list = mocker.patch("api.services.secrets.list_secrets", return_value=[secret])
    response = await client.get(path)
    assert response.status_code == 200
    assert response.json() == [
        {
            "id": str(secret.id),
            "title": None,
            "content": secret.content,
            "restricted": True,
            "audience_user_ids": [],
            "created_at": secret.created_at.isoformat().replace("+00:00", "Z"),
            "updated_at": secret.updated_at.isoformat().replace("+00:00", "Z"),
        }
    ]
    mock_list.assert_awaited_once_with(None, SecretEntityType.CHARACTER, entity.id, member)


async def test_create_defaults_and_normalization(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
) -> None:
    client, _ = secret_client
    path, entity, member, secret = secret_context
    mock_create = mocker.patch("api.services.secrets.create_secret", return_value=secret)
    response = await client.post(
        path,
        json={
            "title": "  ",
            "content": "  **Keep markdown spacing**  ",
            "audience_user_ids": [str(member.user_id), str(member.user_id)],
        },
    )
    assert response.status_code == 201
    assert response.json()["id"] == str(secret.id)
    mock_create.assert_awaited_once_with(
        None,
        SecretEntityType.CHARACTER,
        entity,
        member,
        title=None,
        content="  **Keep markdown spacing**  ",
        restricted=True,
        audience_user_ids=[member.user_id],
    )


@pytest.mark.parametrize(
    "body,title,content",
    [
        ({}, MISSING, MISSING),
        ({"title": None}, None, MISSING),
        ({"title": "  "}, None, MISSING),
        ({"content": "New"}, MISSING, "New"),
    ],
)
async def test_patch_fields(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
    body: dict,
    title: str | MISSING | None,
    content: str | MISSING,
) -> None:
    client, _ = secret_client
    path, entity, member, secret = secret_context
    mock_get = mocker.patch("api.services.secrets.get_secret", return_value=secret)
    mock_update = mocker.patch("api.services.secrets.update_secret", return_value=secret)
    response = await client.patch(f"{path}/{secret.id}", json=body)
    assert response.status_code == 200
    assert response.json()["id"] == str(secret.id)
    mock_update.assert_awaited_once_with(
        None,
        secret,
        member,
        title=title,
        content=content,
        restricted=MISSING,
        audience_user_ids=MISSING,
    )
    mock_get.assert_awaited_once_with(
        None,
        SecretEntityType.CHARACTER,
        entity.id,
        secret.id,
        member,
        for_update=True,
    )


async def test_delete_secret(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
) -> None:
    client, _ = secret_client
    path, _, _, secret = secret_context
    mock_delete = mocker.patch("api.services.secrets.delete_secret")
    response = await client.delete(f"{path}/{secret.id}")
    assert response.status_code == 204
    assert response.content == b""
    mock_delete.assert_awaited_once_with(None, secret)


@pytest.mark.parametrize(
    "method,service",
    [("GET", "list_secrets"), ("POST", "create_secret"), ("PATCH", "update_secret"), ("DELETE", "delete_secret")],
)
@pytest.mark.parametrize("status", [401, 403, 404])
async def test_permission_denial_short_circuits(
    secret_client: tuple[AsyncClient, FastAPI],
    mocker: MockerFixture,
    method: str,
    service: str,
    status: int,
) -> None:
    client, application = secret_client

    def denied() -> None:
        raise HTTPException(status_code=status)

    application.dependency_overrides[require_campaign_member] = denied
    mock_entity = mocker.patch("api.services.secrets.get_secret_entity")
    mock_service = mocker.patch(f"api.services.secrets.{service}")
    path = "/api/v1/campaigns/example/entities/character/parent/secrets"
    if method in {"PATCH", "DELETE"}:
        path += f"/{uuid.uuid4()}"
    response = await client.request(method, path, json={"content": "Text"})
    assert response.status_code == status
    mock_entity.assert_not_called()
    mock_service.assert_not_called()


@pytest.mark.parametrize(
    "method,service",
    [("GET", "list_secrets"), ("POST", "create_secret"), ("PATCH", "update_secret"), ("DELETE", "delete_secret")],
)
async def test_missing_or_hidden_entity(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
    method: str,
    service: str,
) -> None:
    client, _ = secret_client
    path, entity, member, secret = secret_context
    mock_entity = mocker.patch("api.services.secrets.get_secret_entity", return_value=None)
    mock_service = mocker.patch(f"api.services.secrets.{service}")
    if method in {"PATCH", "DELETE"}:
        path += f"/{secret.id}"
    response = await client.request(method, path, json={"content": "Text"})
    assert response.status_code == 404
    assert response.json()["detail"] == "Entity not found"
    mock_entity.assert_awaited_once_with(None, SecretEntityType.CHARACTER, entity.slug, member)
    mock_service.assert_not_called()


@pytest.mark.parametrize("method,service", [("PATCH", "update_secret"), ("DELETE", "delete_secret")])
async def test_missing_or_hidden_secret(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
    method: str,
    service: str,
) -> None:
    client, _ = secret_client
    path, entity, member, secret = secret_context
    mock_get = mocker.patch("api.services.secrets.get_secret", return_value=None)
    mock_service = mocker.patch(f"api.services.secrets.{service}")
    response = await client.request(method, f"{path}/{secret.id}", json={"content": "Text"})
    assert response.status_code == 404
    assert response.json()["detail"] == "Secret not found"
    mock_get.assert_awaited_once_with(None, SecretEntityType.CHARACTER, entity.id, secret.id, member, for_update=True)
    mock_service.assert_not_called()


@pytest.mark.parametrize("method,service", [("POST", "create_secret"), ("PATCH", "update_secret")])
async def test_audience_error_is_422(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
    method: str,
    service: str,
) -> None:
    client, _ = secret_client
    path, _, _, secret = secret_context
    mock_service = mocker.patch(
        f"api.services.secrets.{service}", side_effect=AudienceValidationError("Invalid audience")
    )
    if method == "PATCH":
        path += f"/{secret.id}"
    response = await client.request(method, path, json={"content": "Text"})
    assert response.status_code == 422
    assert response.json()["detail"] == "Invalid audience"
    mock_service.assert_awaited_once()


@pytest.mark.parametrize("method,service", [("POST", "create_secret"), ("PATCH", "update_secret")])
@pytest.mark.parametrize(
    "body",
    [
        {"content": ""},
        {"content": " \n\t"},
        {"content": None},
        {"content": "Text", "audience_user_ids": ["invalid"]},
        {"content": "Text", "restricted": None},
    ],
)
async def test_invalid_body_is_422(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
    method: str,
    service: str,
    body: dict,
) -> None:
    client, _ = secret_client
    path, _, _, secret = secret_context
    mock_service = mocker.patch(f"api.services.secrets.{service}")
    if method == "PATCH":
        path += f"/{secret.id}"
    response = await client.request(method, path, json=body)
    assert response.status_code == 422
    mock_service.assert_not_called()


@pytest.mark.parametrize(
    "method,service",
    [("GET", "list_secrets"), ("POST", "create_secret"), ("PATCH", "update_secret"), ("DELETE", "delete_secret")],
)
async def test_invalid_entity_type_is_422(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
    method: str,
    service: str,
) -> None:
    client, _ = secret_client
    path, _, _, secret = secret_context
    mock_service = mocker.patch(f"api.services.secrets.{service}")
    path = path.replace("/character/", "/unsupported/")
    if method in {"PATCH", "DELETE"}:
        path += f"/{secret.id}"
    response = await client.request(method, path, json={"content": "Text"})
    assert response.status_code == 422
    mock_service.assert_not_called()


async def test_create_omitted_audience_defaults(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
) -> None:
    client, _ = secret_client
    path, entity, member, secret = secret_context
    mock_create = mocker.patch("api.services.secrets.create_secret", return_value=secret)
    response = await client.post(path, json={"content": "Text"})
    assert response.status_code == 201
    mock_create.assert_awaited_once_with(
        None,
        SecretEntityType.CHARACTER,
        entity,
        member,
        title=None,
        content="Text",
        restricted=True,
        audience_user_ids=[],
    )


async def test_patch_deduplicates_audience(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
) -> None:
    client, _ = secret_client
    path, _, member, secret = secret_context
    mock_update = mocker.patch("api.services.secrets.update_secret", return_value=secret)
    response = await client.patch(
        f"{path}/{secret.id}",
        json={
            "audience_user_ids": [str(member.user_id), str(member.user_id)],
            "restricted": False,
        },
    )
    assert response.status_code == 200
    mock_update.assert_awaited_once_with(
        None,
        secret,
        member,
        title=MISSING,
        content=MISSING,
        restricted=False,
        audience_user_ids=[member.user_id],
    )


@pytest.mark.parametrize("method,service", [("PATCH", "update_secret"), ("DELETE", "delete_secret")])
async def test_invalid_secret_id_is_422(
    secret_client: tuple[AsyncClient, FastAPI],
    secret_context: tuple[str, Character, CampaignMember, Secret],
    mocker: MockerFixture,
    method: str,
    service: str,
) -> None:
    client, _ = secret_client
    path, _, _, _ = secret_context
    mock_service = mocker.patch(f"api.services.secrets.{service}")
    response = await client.request(method, f"{path}/invalid", json={})
    assert response.status_code == 422
    mock_service.assert_not_called()

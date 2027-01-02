import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import MISSING, BaseModel, ConfigDict, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from api.database import get_db
from api.models import CampaignEntityBase, CampaignMember, Secret
from api.routers._openapi import FORBIDDEN, NOT_FOUND, UNAUTHENTICATED
from api.routers.campaigns.dependencies import require_campaign_member
from api.routers.common.audience import AudienceCreateModel, AudiencePatchModel
from api.services import secrets as secret_service
from api.services.common.audience import AudienceValidationError
from api.services.secrets import SecretEntityType

router = APIRouter(prefix="/entities/{entity_type}/{entity_slug}/secrets", tags=["Secrets"])
_ERRORS = UNAUTHENTICATED | FORBIDDEN | NOT_FOUND


class SecretContentModel(BaseModel):
    @field_validator("content", check_fields=False)
    @classmethod
    def _nonblank_content(cls, value: str | MISSING) -> str | MISSING:
        if value is not MISSING and not value.strip():
            raise ValueError("Content must not be blank")
        return value

    @field_validator("title", check_fields=False)
    @classmethod
    def _normalize_title(cls, value: str | MISSING | None) -> str | MISSING | None:
        if value is MISSING or value is None:
            return value
        return value.strip() or None


class CreateSecretRequest(AudienceCreateModel, SecretContentModel):
    """Create markdown visible only to GMs by default, also retaining a player creator's access."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "title": "Hidden allegiance",
                "content": "She serves the **Silver Court**.",
                "restricted": True,
                "audience_user_ids": [],
            }
        }
    )
    title: str | None = None
    content: str
    restricted: bool = True


class PatchSecretRequest(AudiencePatchModel, SecretContentModel):
    """Change supplied fields only; null or blank title clears it. Content cannot be blank."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "title": None,
                "content": "Her allegiance has changed.",
            }
        }
    )
    title: str | MISSING | None = MISSING
    content: str | MISSING = MISSING


class SecretResponse(BaseModel):
    """A visible secret, without parent entity data."""

    model_config = ConfigDict(
        from_attributes=True,
        json_schema_extra={
            "example": {
                "id": "a4c2b1d0-e3f5-4789-abcd-ef0123456789",
                "title": "Hidden allegiance",
                "content": "She serves the **Silver Court**.",
                "restricted": True,
                "audience_user_ids": [],
                "created_at": "2024-01-15T10:00:00Z",
                "updated_at": "2024-01-15T10:00:00Z",
            }
        },
    )
    id: uuid.UUID
    title: str | None
    content: str
    restricted: bool
    audience_user_ids: list[uuid.UUID]
    created_at: datetime
    updated_at: datetime


async def require_secret_entity(
    entity_type: SecretEntityType,
    entity_slug: str,
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> CampaignEntityBase:
    entity = await secret_service.get_secret_entity(database_session, entity_type, entity_slug, member)
    if entity is None:
        raise HTTPException(status_code=404, detail="Entity not found")
    return entity


async def require_visible_secret(
    entity_type: SecretEntityType,
    secret_id: uuid.UUID,
    entity: Annotated[CampaignEntityBase, Depends(require_secret_entity)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> Secret:
    secret = await secret_service.get_secret(
        database_session, entity_type, entity.id, secret_id, member, for_update=True
    )
    if secret is None:
        raise HTTPException(status_code=404, detail="Secret not found")
    return secret


@router.get("", responses=_ERRORS, summary="List visible entity secrets")
async def list_secrets(
    entity_type: SecretEntityType,
    entity: Annotated[CampaignEntityBase, Depends(require_secret_entity)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> list[SecretResponse]:
    """List visible secrets in creation order, then ID. Hidden parents return 404."""
    secrets = await secret_service.list_secrets(database_session, entity_type, entity.id, member)
    return [SecretResponse.model_validate(secret) for secret in secrets]


@router.post("", status_code=201, responses=_ERRORS, summary="Create an entity secret")
async def create_secret(
    entity_type: SecretEntityType,
    body: CreateSecretRequest,
    entity: Annotated[CampaignEntityBase, Depends(require_secret_entity)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> SecretResponse:
    """Any member who sees the entity may create a secret with an independent audience."""
    try:
        secret = await secret_service.create_secret(
            database_session,
            entity_type,
            entity,
            member,
            content=body.content,
            title=body.title,
            restricted=body.restricted,
            audience_user_ids=body.audience_user_ids,
        )
    except AudienceValidationError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return SecretResponse.model_validate(secret)


@router.patch("/{secret_id}", responses=_ERRORS, summary="Update an entity secret")
async def patch_secret(
    body: PatchSecretRequest,
    secret: Annotated[Secret, Depends(require_visible_secret)],
    member: Annotated[CampaignMember, Depends(require_campaign_member)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> SecretResponse:
    """Any member who sees the secret may edit it and its audience, retaining their own access."""
    try:
        updated = await secret_service.update_secret(
            database_session,
            secret,
            member,
            content=body.content,
            title=body.title,
            restricted=body.restricted,
            audience_user_ids=body.audience_user_ids,
        )
    except AudienceValidationError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return SecretResponse.model_validate(updated)


@router.delete("/{secret_id}", status_code=204, responses=_ERRORS, summary="Delete an entity secret")
async def delete_secret(
    secret: Annotated[Secret, Depends(require_visible_secret)],
    database_session: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Any member who sees the secret may delete it. Hidden or missing resources return 404."""
    await secret_service.delete_secret(database_session, secret)

import uuid

from pydantic import MISSING, BaseModel, Field, field_validator


class AudienceCreateModel(BaseModel):
    restricted: bool = False
    audience_user_ids: list[uuid.UUID] = Field(default_factory=list)

    @field_validator("audience_user_ids")
    @classmethod
    def _deduplicate_audience(cls, value: list[uuid.UUID]) -> list[uuid.UUID]:
        return list(dict.fromkeys(value))


class AudiencePatchModel(BaseModel):
    restricted: bool | MISSING = MISSING
    audience_user_ids: list[uuid.UUID] | MISSING = MISSING

    @field_validator("audience_user_ids")
    @classmethod
    def _deduplicate_audience(cls, value: list[uuid.UUID] | MISSING) -> list[uuid.UUID] | MISSING:
        if value is MISSING:
            return value
        return list(dict.fromkeys(value))

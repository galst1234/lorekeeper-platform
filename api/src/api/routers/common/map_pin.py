import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from api.models import MapPin


class MapPinLocationResponse(BaseModel):
    """The visible location linked to a map pin."""

    model_config = ConfigDict(json_schema_extra={"example": {"slug": "moonlit-tavern", "name": "Moonlit Tavern"}})

    slug: str
    name: str


class MapPinResponse(BaseModel):
    """A pin positioned using fractions of the map image width and height."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "a4c2b1d0-e3f5-4789-abcd-ef0123456789",
                "x": 0.25,
                "y": 0.75,
                "label": "Meet here",
                "color": "#a83232",
                "icon": "castle",
                "location": {"slug": "moonlit-tavern", "name": "Moonlit Tavern"},
                "created_at": "2024-01-15T10:00:00Z",
                "updated_at": "2024-01-15T10:00:00Z",
            }
        }
    )

    id: uuid.UUID
    x: float
    y: float
    label: str | None
    color: str | None = Field(description="Lowercase six-digit hex color; null uses the theme default")
    icon: str | None = Field(
        description="Lowercase kebab-case icon name, at most 64 characters; null uses the plain dot. "
        "Unknown names are accepted; the frontend falls back to the dot."
    )
    location: MapPinLocationResponse | None
    created_at: datetime
    updated_at: datetime


def map_pin_response(pin: MapPin) -> MapPinResponse:
    return MapPinResponse(
        id=pin.id,
        x=pin.x,
        y=pin.y,
        label=pin.label,
        color=pin.color,
        icon=pin.icon,
        location=MapPinLocationResponse(slug=pin.location.slug, name=pin.location.name) if pin.location else None,
        created_at=pin.created_at,
        updated_at=pin.updated_at,
    )

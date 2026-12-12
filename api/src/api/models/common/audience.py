from __future__ import annotations

import uuid

from sqlalchemy import ARRAY, Boolean, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column


class AudienceMixin:
    restricted: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    audience_user_ids: Mapped[list[uuid.UUID]] = mapped_column(
        ARRAY(UUID(as_uuid=True)),
        nullable=False,
        server_default=text("'{}'"),
        default=list,
    )

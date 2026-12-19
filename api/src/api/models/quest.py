from __future__ import annotations

import enum
import uuid

from sqlalchemy import Enum as SqlEnum
from sqlalchemy import ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from api.models.common.campaign_entity import CampaignEntityBase


class QuestStatus(enum.StrEnum):
    ACTIVE = "active"
    COMPLETED = "completed"
    FAILED = "failed"
    ABANDONED = "abandoned"


class Quest(CampaignEntityBase):
    SLUG_UNIQUE_CONSTRAINT = "uq_quests_campaign_slug"

    __tablename__ = "quests"
    __table_args__ = (
        Index("ix_quests_campaign_id", "campaign_id"),
        UniqueConstraint("campaign_id", "slug", name=SLUG_UNIQUE_CONSTRAINT),
    )

    title: Mapped[str] = mapped_column(String, nullable=False)
    group_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("quest_groups.id", name="fk_quests_group_id", ondelete="SET NULL"), nullable=True, index=True
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[QuestStatus] = mapped_column(
        SqlEnum(
            QuestStatus,
            name="quest_status",
            values_callable=lambda statuses: [enum_member.value for enum_member in statuses],
        ),
        nullable=False,
        default=QuestStatus.ACTIVE,
        server_default=QuestStatus.ACTIVE.value,
    )

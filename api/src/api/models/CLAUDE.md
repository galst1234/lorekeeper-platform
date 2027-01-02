# Claude Code Instructions

To add a model, use the `add-campaign-entity` skill for campaign lore and the `add-model` skill for anything else.

## Campaign lore entities

All campaign-related lore entities — characters, items, chronicle entries, locations, maps, quests, and any future additions — are **campaign-scoped only**:

- **One table per entity**, subclassing `CampaignEntityBase` (`common/campaign_entity.py`), which provides the required `campaign_id` foreign key to `campaigns.id` (`ondelete="CASCADE"`) along with `slug`, `restricted`, `audience_user_ids`, `tags`, and timestamps. Don't redeclare these columns.
- **Slug unique per campaign** — `UniqueConstraint("campaign_id", "slug", ...)`, not per user or globally.
- **No standalone rows** — lore does not exist outside a campaign.
- **No junction or link tables** — do not split canonical records and campaign associations into separate tables.
- **Hard delete** — removing an entity from a campaign deletes the row; there is no unlink/preserve-canonical pattern.

`restricted` and `audience_user_ids` drive visibility filtering: GMs see all lore; other members see unrestricted lore and restricted lore whose audience includes their user ID. Any member may restrict lore; audience validation retains non-GM requester access — see `api/src/api/services/common/visibility.py`.

**Not campaign lore** (different rules apply): `User`, `UserAuthMethod`, `Campaign`, `CampaignMember`, `CampaignCalendar`, `QuestGroup`, `Secret`. Secrets are entity attachments with their own audience and exactly one parent entity FK, rather than campaign lore rows. These models provide account data, campaign structure/configuration, or entity attachments rather than standalone campaign lore.

## Importing models

Import model classes only from `api.models`, never from a submodule (e.g. `from api.models.campaign import Campaign`). Ruff's TID251 enforces this; model files themselves are exempt.

**Why**: importing through the package `__init__.py` ensures SQLAlchemy's mapper registry has every model registered before the first query runs. Bypassing it can cause `configure_mappers()` to fail resolving string relationship targets like `relationship("Campaign", ...)` when tests run in isolation.

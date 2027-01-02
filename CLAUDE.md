# Lorekeeper Platform

This file provides guidance to AI coding agents (Claude Code, Codex, etc.) working in this repository.

`AGENTS.md` is a symlink to this file — edit only `CLAUDE.md`.

## Repo layout

Three independent projects — `frontend/`, `api/`, `agent/` — each with its own dependency manifest and lockfile.

Nested `CLAUDE.md` (and their linked `AGENTS.md`) files exist closer to the code they govern and take precedence for their subtree — notably `frontend/CLAUDE.md` (component/page conventions), `api/tests/CLAUDE.md` (router and service test conventions), `api/src/api/routers/CLAUDE.md` (router package structure, OpenAPI documentation requirements), `api/src/api/models/CLAUDE.md` (model rules), and `api/migrations/CLAUDE.md` (Alembic migration rules).
Each `CLAUDE.md` file has a `AGENTS.md` symlink next to it for other agents to read.

## Skills

Multi-step workflows live as skills in `.agents/skills/` (`.claude/skills` is a symlink to it). Use them for these tasks:

- `add-campaign-entity` — adding a new kind of campaign lore (like characters, items, locations), end to end.
- `add-model` — adding any other SQLAlchemy model (account, campaign-structure, or per-campaign config tables).
- `api-contract-change` — adding or changing a route or request/response schema, through to the regenerated frontend client.
- `start-issue` — starting work on a GitHub issue (linked branch) and opening its PR.

## Commands

Standard invocations (`npm run <script>` in `frontend/`, `uv run <tool>` in `api/`/`agent/`) work as expected; the manifests list them. Non-obvious ones:

- `frontend/`: `npm test` runs all tests in `tests/` (`node --test`); not run in CI.
- `agent/`: no test suite currently exists.
- `api/` only: `uv run python scripts/export_openapi_schema.py` — regenerate `api/openapi.json`; **required after any route/schema change** (CI fails on drift).
- `api/` only: `uv run alembic revision --autogenerate -m "description"` — create a migration; never hand-write one (see `api/migrations/CLAUDE.md` for the only allowed edits).

## Architecture

**Campaign-scoped resource model.** Nearly everything in the API hangs off a `Campaign` (`api/src/api/models/campaign.py`): characters, items, chronicle entries, locations, maps (with their pins), quests, the calendar, and memberships are all children of a campaign, addressed by campaign slug in the URL (`/api/v1/campaigns/{slug}/...`). Route access control is layered through FastAPI dependencies in `api/src/api/routers/campaigns/dependencies.py` — `get_campaign_or_404` → `require_campaign_member` / `require_campaign_owner` — and sub-resource routers (`characters.py`, `items.py`, `chronicle.py`, `locations.py`, `maps/`, `quests.py`, `quest_groups.py`, `calendar.py`, `members.py`, `invites.py`, `tags.py`, `secrets.py`) depend on these rather than re-implementing access checks.

**Campaign lore entities are campaign-scoped only.** Characters, items, chronicle entries, locations, maps, quests, and any future campaign lore must live in a single table with a `campaign_id` foreign key. Do not model standalone library entities, user-owned canonical rows, or junction tables that link reusable records into campaigns. Slugs are unique per campaign; `DELETE` removes the row. Lore models subclass `CampaignEntityBase` (`api/src/api/models/common/campaign_entity.py`); see `api/src/api/models/CLAUDE.md` for model-level rules.

**Frontend routing is file-based and generated.** Routes live in `frontend/src/routes/` following TanStack Router's flat file-naming convention (e.g. `campaigns.$slug.chronicle.$entrySlug.tsx`); `routeTree.gen.ts` is generated from these files and must not be hand-edited. Route files themselves stay routing-only (`beforeLoad`/`loader`/`validateSearch`/`component`); actual page JSX lives in `src/pages/`, read via `getRouteApi(path)` rather than importing the route's `Route` export directly (see `frontend/CLAUDE.md` for the full pattern).

**The frontend API client is generated, not handwritten.** `frontend/src/api/generated/` (hey-api, gitignored) is produced from `api/openapi.json` by `npm run generate:api`, so backend contract changes reach the frontend only after `api/openapi.json` is regenerated and committed — CI enforces it is in sync. See the `api-contract-change` skill.

**Entity linking spans both stacks.** Free-text fields (lore descriptions, chronicle entry bodies) support an inline directive syntax (e.g. `:character[slug]{label="..."}`, with the label attribute optional) parsed via `remark-directive` on the frontend (`frontend/src/components/markdown/`). Linkable entity kinds are declared in `entity-registry.ts`; `useEntityResolver` (`use-entity-resolver.ts`) fetches a campaign's lore entities and resolves directive slugs to display names/links client-side — there is no backend-side entity-reference resolution or validation. Markdown entity links and map pin location links open a read-only right-hand drawer over the current page, with URL state in `?peek=<type>:<slug>`. The drawer supports linked entity history and an explicit full-page link; lists, navigation and calendar links still navigate normally.

**Auth** is SuperTokens end-to-end: `api/src/api/supertokens.py` configures the backend recipe, `frontend/src/lib/auth.ts` configures the frontend SDK, and `get_current_user` (`api/src/api/auth.py`) is the FastAPI dependency gating authenticated routes.

**Observability** is Sentry + OpenTelemetry in both `api/` and `agent/` (`observability.py` in each), and Sentry only on the frontend (`main.tsx`).

**Deployment is GitOps via Argo CD on k3s; the Kubernetes manifests are not in this repo.** They live in a separate private config repo (configured as the `DEPLOY_REPO` secret in the `Production` environment), and Argo CD syncs its `main` branch. On each merge to `main` here, `.github/workflows/deploy.yml` builds the three images (tagged with the commit SHA), and its `promote` job commits the new tags to that repo. Production runtime secrets are not stored in GitHub. A change that needs a manifest update (a new env var, resources, probes) needs a matching PR in the deploy repo. `docker-compose.yml` is the legacy Portainer stack and no longer deploys anything.

## Review guidelines

- Skip reviewing lock files (`package-lock.json`, `uv.lock`) and the generated OpenAPI schema (`api/openapi.json`) — they're machine-generated; focus on handwritten source changes.

# Development guidelines

- Branches are created linked to their issue via `gh issue develop` and named `type/issue-number-short-description` (e.g. `feature/123-add-new-login-page`). Use the `start-issue` skill.
- A pull request's title is its branch name, as is.

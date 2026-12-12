---
name: api-contract-change
description: Checklist for any change to the API's public contract — adding or changing a route, router, or request/response schema in api/ — through OpenAPI documentation, the committed api/openapi.json, and the regenerated frontend client. Use whenever a backend change alters what the API accepts or returns, or the frontend needs an endpoint or type that doesn't exist yet.
---

# Change the API contract

The frontend never calls the API by hand. It uses a client generated from `api/openapi.json`, which is itself generated from the FastAPI app and committed. So every contract change runs one pipeline, **FastAPI code → `api/openapi.json` → `frontend/src/api/generated/`**, and CI fails if the committed schema drifts from the code.

## 1. Router placement and registration

Follow `api/src/api/routers/CLAUDE.md` for package layout. In short:

- **Campaign sub-resource** (anything under `/api/v1/campaigns/{slug}/...`): a file in `api/src/api/routers/campaigns/` that owns its prefix (`APIRouter(prefix="/<things>", tags=["<Things>"])`). Mount it with `detail_router.include_router(<things>.router)` in `routers/campaigns/router.py`.
- **Top-level resource**: a file such as `routers/me.py`, or a package if it has sub-resources. Mount it with `router.include_router(...)` in `api/src/api/main.py`.
- **New tag**: add a `{"name": ..., "description": ...}` entry to `openapi_tags` in `api/src/api/main.py`. Every tag used on a route must be listed there.

## 2. Access control

Use the dependencies in `routers/campaigns/dependencies.py` rather than checking access inline:

- `require_campaign_member` returns the requester's `CampaignMember` (with `role`).
- `require_campaign_owner` returns the `Campaign`.
- Both build on `get_campaign_or_404`, which builds on `get_current_user`.
- Non-campaign authenticated routes depend on `get_current_user` (`api/src/api/auth.py`) directly.

Campaign lore list/get routes must filter restricted rows for non-GMs. Pass `member.role` to a service that applies `apply_visibility_filter`.

## 3. Route handlers

- Keep business logic in `api/src/api/services/`. Import services as a module alias (`from api.services import <things> as <thing>_service`); router tests patch `api.services.<things>.<function>`.
- Map service exceptions to HTTP errors in the router. For example, a slug-conflict error becomes `HTTPException(409)`.

## 4. OpenAPI documentation (required on every route and model)

- **Error responses**: every route declares `responses=` built from the constants in `api/src/api/routers/_openapi.py` (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INVALID_IMAGE`, ...), merged with `|`. Inline a dict for a one-off code. Add a new constant to `_openapi.py` when the same code and description recur across routes.
- **Status codes**: `status_code=201` on creates, `204` on deletes.
- **Summaries**: add `summary="..."` when method + path don't make the intent obvious.
- **Examples**: every Pydantic request and response model carries a realistic example via `model_config = ConfigDict(json_schema_extra={"example": {...}})`.
- **Campaign lore schemas** subclass the shared bases in `routers/common/campaign_entity.py` instead of redeclaring `slug`/`tags`/`restricted`.

## 5. Tests

Write or update solitary router tests in `api/tests/routers/`, following `api/tests/CLAUDE.md`. Cover:
- every declared status code
- that the service was called with the right arguments
- for permission denials, that the service was never called

## 6. Regenerate and commit the schema

From `api/`:

```bash
uv run python scripts/export_openapi_schema.py
```

Commit the resulting `api/openapi.json` with the code change. The `openapi-drift-api` CI job reruns the export and fails on any diff.

**Schemas the frontend needs but no route references** don't appear in `app.openapi()` on their own. Add them to `_EXTRA_SCHEMAS` in `api/scripts/export_openapi_schema.py`. This is how the shared `CampaignEntityResponse`/`CreateModel`/`PatchModel` bases get into the generated types.

## 7. Regenerate the frontend client

From `frontend/`:

```bash
npm run generate:api
```

This runs `sync:spec`, which copies `../api/openapi.json` to `frontend/openapi.json` (gitignored), then `openapi-ts`, which writes `src/api/generated/` (gitignored, never edited by hand). `npm run dev` and `npm run build` run it automatically too, but run it explicitly before writing frontend code against new endpoints so the types exist.

The generated surface, per operation:
- SDK functions from `@/api/generated`, e.g. `createLocation`, `patchLocation`.
- Query helpers from `@/api/generated/@tanstack/react-query.gen`, e.g. `listLocationsOptions`, `getLocationOptions`, `listLocationsQueryKey`.
- Types such as `LocationResponse`.

After a mutation, invalidate the affected `...QueryKey`s. The editors under `src/components/<entity>/` show the pattern.

**Renaming or removing** a route, operation, or field changes generated names. Fix every frontend call site; `npm run build` (`tsc -b`) is what catches them.

## 8. Verify

- `api/`: `uv run ruff check . && uv run ruff format --check .`, `uv run ty check .`, `uv run pytest`.
- `frontend/`: `npx biome check .`, then `npm run build`. CI only runs Biome on the frontend, so the type-check against the new client happens only locally.
- `git status`: `api/openapi.json` is modified; nothing under `frontend/src/api/generated/` or `frontend/openapi.json` is staged.

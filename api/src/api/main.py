from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from supertokens_python import get_all_cors_headers
from supertokens_python.framework.fastapi import get_middleware

from api.config import settings
from api.observability import setup_observability
from api.routers import campaigns as campaigns_router
from api.routers import me as me_router
from api.storage import get_image_storage
from api.supertokens import init_supertokens

setup_observability()
init_supertokens()

app = FastAPI(
    title="Lorekeeper Platform API",
    openapi_tags=[
        {"name": "Me", "description": "Current user profile."},
        {"name": "Campaigns", "description": "Campaign management — create, read, update, and delete campaigns."},
        {"name": "Characters", "description": "Character management within a campaign."},
        {"name": "Items", "description": "Item management within a campaign."},
        {"name": "Locations", "description": "Location management within a campaign."},
        {"name": "Maps", "description": "Map management within a campaign."},
        {"name": "Quests", "description": "Quest management within a campaign."},
        {"name": "Quest Groups", "description": "Ordered quest group configuration within a campaign."},
        {"name": "Chronicle", "description": "Chronicle entries — the campaign's session-by-session narrative record."},
        {"name": "Calendar", "description": "In-world calendar configuration and browsing for a campaign."},
        {"name": "Members", "description": "Campaign membership — list who is in a campaign."},
        {"name": "Invites", "description": "Invite links — generate, revoke, preview, and join via invite."},
        {"name": "Secrets", "description": "Markdown secrets with independent audiences on campaign entities."},
        {"name": "Tags", "description": "Campaign-wide tag vocabulary"},
    ],
)
FastAPIInstrumentor.instrument_app(app)
app.add_middleware(get_middleware())
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "PUT", "POST", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["Content-Type", *get_all_cors_headers()],
)
router = APIRouter(prefix="/api/v1", generate_unique_id_function=lambda route: route.name)
router.include_router(me_router.router)
router.include_router(campaigns_router.router)
app.include_router(router)

get_image_storage()  # ensures the upload directory exists before StaticFiles mounts it
app.mount("/media", StaticFiles(directory=settings.image_upload_dir), name="media")


@app.get("/health", tags=["Health"], include_in_schema=False)
async def health() -> dict[str, str]:
    return {"status": "ok"}

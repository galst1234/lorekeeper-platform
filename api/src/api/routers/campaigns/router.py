from api.routers.campaigns import (
    calendar,
    characters,
    chronicle,
    invites,
    items,
    locations,
    maps,
    members,
    quest_groups,
    quests,
    secrets,
    tags,
)
from api.routers.campaigns.campaigns import detail_router, router

detail_router.include_router(invites.router)
detail_router.include_router(characters.router)
detail_router.include_router(items.router)
detail_router.include_router(locations.router)
detail_router.include_router(maps.router)
detail_router.include_router(quests.router)
detail_router.include_router(quest_groups.router)
detail_router.include_router(chronicle.router)
detail_router.include_router(calendar.router)
detail_router.include_router(members.router)
detail_router.include_router(tags.router)
detail_router.include_router(secrets.router)
router.include_router(detail_router)

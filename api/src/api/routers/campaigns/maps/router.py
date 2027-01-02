from api.routers.campaigns.maps.maps import router
from api.routers.campaigns.maps.pins import router as pins_router

router.include_router(pins_router)

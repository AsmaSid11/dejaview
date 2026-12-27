from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.errors import install_error_handlers
from app.api.routes import (
    changes,
    cities,
    health,
    inspect,
    lakes,
    mobility,
    scenarios,
    stories,
    systems,
    timeline,
)
from app.api.static import ApiGZipMiddleware, TileFiles
from app.core.config import get_settings


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="DejaView API",
        version=__version__,
        description="Provenance-first geospatial API for DejaView.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
        expose_headers=["Content-Range", "Accept-Ranges"],
    )
    app.add_middleware(ApiGZipMiddleware)
    install_error_handlers(app)
    app.include_router(health.router)
    app.include_router(cities.router)
    app.include_router(lakes.router)
    app.include_router(inspect.router)
    app.include_router(timeline.router)
    app.include_router(changes.router)
    app.include_router(mobility.router)
    app.include_router(systems.router)
    app.include_router(stories.router)
    app.include_router(scenarios.router)
    # Starlette's FileResponse answers HTTP Range requests, which PMTiles needs.
    app.mount("/tiles", TileFiles(directory=settings.tiles_dir, check_dir=False), name="tiles")
    return app


app = create_app()

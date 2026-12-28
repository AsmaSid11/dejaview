from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.deps import get_registry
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
from app.api.static import ApiQueue, TextGZipMiddleware, TileFiles, WebApp
from app.core.config import get_settings
from app.services.mobility import warm_network


@asynccontextmanager
async def _preload(_: FastAPI) -> AsyncIterator[None]:
    """Roads first, while memory is still free: loading them briefly needs twice their size."""
    registry = get_registry()
    for city in registry.cities:
        warm_network(registry, city.id)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="DejaView API",
        version=__version__,
        description="Provenance-first geospatial API for DejaView.",
        lifespan=_preload if settings.preload_roads else None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
        expose_headers=["Content-Range", "Accept-Ranges"],
    )
    app.add_middleware(TextGZipMiddleware)
    if settings.api_concurrency > 0:
        app.add_middleware(ApiQueue, limit=settings.api_concurrency)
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
    if settings.web_dir is not None:
        app.mount("/", WebApp(directory=settings.web_dir, html=True), name="web")
    return app


app = create_app()

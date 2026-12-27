from __future__ import annotations

from fastapi import APIRouter

from app import __version__
from app.api.deps import RegistryDep
from app.database import check_database
from app.schemas.api import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/api/health", response_model=HealthResponse)
def health(registry: RegistryDep) -> HealthResponse:
    db_ok, detail = check_database()
    present = all(registry.file_exists(c.basemap_archive) for c in registry.cities)
    return HealthResponse(
        status="ok",
        version=__version__,
        database="ok" if db_ok else "unavailable",
        database_detail=detail,
        basemap_archive="present" if present else "missing",
    )

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import FeaturesDep, RegistryDep
from app.api.errors import ApiError, not_found
from app.schemas.changes import ChangeReport
from app.services.changes import ChangeError, change_overlay, change_report

router = APIRouter(tags=["changes"])

EpochId = Annotated[str, Query(pattern=r"^[a-z0-9-]+$", max_length=32)]


@router.get("/api/cities/{city_id}/changes", response_model=ChangeReport)
def get_changes(
    city_id: str,
    response: Response,
    registry: RegistryDep,
    features: FeaturesDep,
    from_: Annotated[EpochId, Query(alias="from")],
    to: EpochId,
) -> ChangeReport:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    response.headers["Cache-Control"] = "no-cache"
    try:
        return change_report(registry, features, city_id, from_, to)
    except ChangeError as exc:
        raise ApiError(exc.status, exc.code, exc.message, {"city_id": city_id}) from exc


@router.get("/api/cities/{city_id}/changes/overlay.png")
def get_change_overlay(
    city_id: str,
    registry: RegistryDep,
    from_: Annotated[EpochId, Query(alias="from")],
    to: EpochId,
) -> Response:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    try:
        png = change_overlay(registry, city_id, from_, to)
    except ChangeError as exc:
        raise ApiError(exc.status, exc.code, exc.message, {"city_id": city_id}) from exc
    return Response(png, media_type="image/png", headers={"Cache-Control": "no-cache"})

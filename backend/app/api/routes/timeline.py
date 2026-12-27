from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import RegistryDep
from app.api.errors import ApiError, not_found
from app.schemas.timeline import Timeline, TimelineDifference
from app.services.timeline import (
    RenderedDifference,
    TimelineError,
    render_difference,
    resolve_timeline,
)

router = APIRouter(tags=["timeline"])

EpochId = Annotated[str, Query(pattern=r"^[a-z0-9-]+$", max_length=32)]


@router.get("/api/cities/{city_id}/timeline", response_model=Timeline)
def get_timeline(city_id: str, response: Response, registry: RegistryDep) -> Timeline:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    response.headers["Cache-Control"] = "no-cache"
    return resolve_timeline(registry, city_id)


def _render(
    registry: RegistryDep, city_id: str, series_id: str, a: str, b: str
) -> RenderedDifference:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    try:
        return render_difference(registry, city_id, series_id, a, b)
    except TimelineError as exc:
        raise ApiError(exc.status, exc.code, exc.message, {"series_id": series_id}) from exc


@router.get(
    "/api/cities/{city_id}/timeline/{series_id}/difference", response_model=TimelineDifference
)
def get_difference(
    city_id: str,
    series_id: str,
    response: Response,
    registry: RegistryDep,
    from_: Annotated[EpochId, Query(alias="from")],
    to: EpochId,
) -> TimelineDifference:
    response.headers["Cache-Control"] = "no-cache"
    return _render(registry, city_id, series_id, from_, to).meta


@router.get("/api/cities/{city_id}/timeline/{series_id}/difference.png")
def get_difference_png(
    city_id: str,
    series_id: str,
    registry: RegistryDep,
    from_: Annotated[EpochId, Query(alias="from")],
    to: EpochId,
) -> Response:
    png = _render(registry, city_id, series_id, from_, to).png
    return Response(png, media_type="image/png", headers={"Cache-Control": "no-cache"})

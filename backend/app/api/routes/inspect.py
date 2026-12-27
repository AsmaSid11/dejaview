from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import FeaturesDep, RegistryDep
from app.api.errors import ApiError, not_found
from app.schemas.inspect import InspectResponse
from app.services.inspect import inside_city, inspect_point

router = APIRouter(tags=["inspect"])


@router.get("/api/locations/inspect", response_model=InspectResponse)
def inspect(
    response: Response,
    registry: RegistryDep,
    features: FeaturesDep,
    lat: Annotated[float, Query(ge=-90, le=90)],
    lon: Annotated[float, Query(ge=-180, le=180)],
    city_id: Annotated[str, Query(pattern=r"^[a-z0-9-]+$")] = "hyderabad",
) -> InspectResponse:
    city = registry.city(city_id)
    if city is None:
        raise not_found("city", city_id)
    if not inside_city(city, lon, lat):
        raise ApiError(
            422,
            "outside_city",
            f"({lat:.5f}, {lon:.5f}) is outside the {city.name} study area.",
            {"city_id": city_id, "bbox": city.bbox.model_dump()},
        )
    response.headers["Cache-Control"] = "no-cache"
    return inspect_point(registry, city, lon, lat, features)

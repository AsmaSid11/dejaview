from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Query, Response

from app.api.deps import RegistryDep
from app.api.errors import ApiError, not_found
from app.schemas.city import City
from app.schemas.mobility import NetworkSummary, ReachResult, RouteResult
from app.services.inspect import inside_city
from app.services.mobility import MobilityError, network_summary, reach, route, warm_network
from app.services.registry import Registry

router = APIRouter(tags=["mobility"])

Lon = Annotated[float, Query(ge=-180, le=180)]
Lat = Annotated[float, Query(ge=-90, le=90)]


def _city(registry: Registry, city_id: str) -> City:
    city = registry.city(city_id)
    if city is None:
        raise not_found("city", city_id)
    return city


def _inside(city: City, lon: float, lat: float) -> None:
    if not inside_city(city, lon, lat):
        raise ApiError(
            422,
            "outside_city",
            f"({lat:.5f}, {lon:.5f}) is outside the {city.name} study area.",
            {"city_id": city.id, "bbox": city.bbox.model_dump()},
        )


@router.get("/api/cities/{city_id}/mobility", response_model=NetworkSummary)
def get_network(
    city_id: str, response: Response, registry: RegistryDep, background: BackgroundTasks
) -> NetworkSummary:
    _city(registry, city_id)
    background.add_task(warm_network, registry, city_id)
    response.headers["Cache-Control"] = "no-cache"
    return network_summary(registry, city_id)


@router.get("/api/cities/{city_id}/mobility/route", response_model=RouteResult)
def get_route(
    city_id: str,
    registry: RegistryDep,
    from_lon: Lon,
    from_lat: Lat,
    to_lon: Lon,
    to_lat: Lat,
) -> RouteResult:
    city = _city(registry, city_id)
    _inside(city, from_lon, from_lat)
    _inside(city, to_lon, to_lat)
    try:
        return route(registry, city, (from_lon, from_lat), (to_lon, to_lat))
    except MobilityError as exc:
        raise ApiError(exc.status, exc.code, exc.message, {"city_id": city_id}) from exc


@router.get("/api/cities/{city_id}/mobility/reach", response_model=ReachResult)
def get_reach(
    city_id: str,
    registry: RegistryDep,
    lon: Lon,
    lat: Lat,
    minutes: Annotated[list[int], Query()] = [5, 10, 15],  # noqa: B006
) -> ReachResult:
    city = _city(registry, city_id)
    _inside(city, lon, lat)
    try:
        return reach(registry, city, (lon, lat), minutes)
    except MobilityError as exc:
        raise ApiError(exc.status, exc.code, exc.message, {"city_id": city_id}) from exc

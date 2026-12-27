from __future__ import annotations

from fastapi import APIRouter, Response

from app.api.deps import Limit, Offset, RegistryDep
from app.api.errors import not_found
from app.schemas.api import CityList, DatasetList, Gazetteer, LayerList
from app.schemas.city import City
from app.schemas.common import PageMeta
from app.services.registry import Registry

router = APIRouter(tags=["cities"])

CACHE_YAML = "public, max-age=60"


def _require_city(registry: Registry, city_id: str) -> City:
    city = registry.city(city_id)
    if city is None:
        raise not_found("city", city_id)
    return city


@router.get("/api/cities", response_model=CityList)
def list_cities(
    response: Response, registry: RegistryDep, limit: Limit = 50, offset: Offset = 0
) -> CityList:
    response.headers["Cache-Control"] = CACHE_YAML
    items = list(registry.cities)
    return CityList(
        items=items[offset : offset + limit],
        page=PageMeta(limit=limit, offset=offset, total=len(items)),
    )


@router.get("/api/cities/{city_id}", response_model=City)
def get_city(city_id: str, response: Response, registry: RegistryDep) -> City:
    response.headers["Cache-Control"] = CACHE_YAML
    return _require_city(registry, city_id)


@router.get("/api/cities/{city_id}/layers", response_model=LayerList)
def get_layers(city_id: str, response: Response, registry: RegistryDep) -> LayerList:
    _require_city(registry, city_id)
    # Availability depends on files on disk, so the browser must revalidate.
    response.headers["Cache-Control"] = "no-cache"
    return LayerList(city_id=city_id, items=registry.resolve_layers(city_id))


@router.get("/api/cities/{city_id}/datasets", response_model=DatasetList)
def get_datasets(
    city_id: str,
    response: Response,
    registry: RegistryDep,
    limit: Limit = 50,
    offset: Offset = 0,
) -> DatasetList:
    _require_city(registry, city_id)
    response.headers["Cache-Control"] = CACHE_YAML
    items = registry.datasets_for_city(city_id)
    return DatasetList(
        items=items[offset : offset + limit],
        page=PageMeta(limit=limit, offset=offset, total=len(items)),
    )


@router.get("/api/cities/{city_id}/gazetteer", response_model=Gazetteer)
def get_gazetteer(city_id: str, response: Response, registry: RegistryDep) -> Gazetteer:
    _require_city(registry, city_id)
    response.headers["Cache-Control"] = "no-cache"
    return registry.gazetteer(city_id)

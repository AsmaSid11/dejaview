from __future__ import annotations

from fastapi import APIRouter, Response

from app.api.deps import FeaturesDep, RegistryDep
from app.api.errors import not_found
from app.schemas.systems import DensityReport, UrbanHeatReport
from app.services.systems import density, urban_heat

router = APIRouter(tags=["systems"])


@router.get("/api/cities/{city_id}/urban-heat", response_model=UrbanHeatReport)
def get_urban_heat(
    city_id: str, response: Response, registry: RegistryDep, features: FeaturesDep
) -> UrbanHeatReport:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    response.headers["Cache-Control"] = "no-cache"
    return urban_heat(registry, features, city_id)


@router.get("/api/cities/{city_id}/density", response_model=DensityReport)
def get_density(
    city_id: str, response: Response, registry: RegistryDep, features: FeaturesDep
) -> DensityReport:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    response.headers["Cache-Control"] = "no-cache"
    return density(registry, features, city_id)

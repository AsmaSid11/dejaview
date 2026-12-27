from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Body, Path, Response

from app.api.deps import RegistryDep
from app.api.errors import ApiError, not_found
from app.schemas.scenarios import ScenarioCatalog, ScenarioRequest, ScenarioResult
from app.services.mobility import MobilityError, warm_network
from app.services.registry import Registry
from app.services.scenarios import ScenarioError, catalog, decode_id, run_scenario

router = APIRouter(tags=["scenarios"])


def _run(registry: Registry, request: ScenarioRequest) -> ScenarioResult:
    city = registry.city(request.city_id)
    if city is None:
        raise not_found("city", request.city_id)
    try:
        return run_scenario(registry, city, request)
    except (ScenarioError, MobilityError) as exc:
        raise ApiError(exc.status, exc.code, exc.message, {"case": request.case}) from exc


@router.get("/api/cities/{city_id}/scenarios", response_model=ScenarioCatalog)
def get_catalog(
    city_id: str, response: Response, registry: RegistryDep, background: BackgroundTasks
) -> ScenarioCatalog:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    background.add_task(warm_network, registry, city_id)
    response.headers["Cache-Control"] = "no-cache"
    return catalog(registry, city_id)


@router.post("/api/scenarios/run", response_model=ScenarioResult)
def post_run(request: Annotated[ScenarioRequest, Body()], registry: RegistryDep) -> ScenarioResult:
    return _run(registry, request)


@router.get("/api/scenarios/{scenario_id}", response_model=ScenarioResult)
def get_scenario(
    scenario_id: Annotated[str, Path(max_length=600)], response: Response, registry: RegistryDep
) -> ScenarioResult:
    request = decode_id(scenario_id)
    if request is None:
        raise not_found("scenario", scenario_id)
    response.headers["Cache-Control"] = "no-cache"
    return _run(registry, request)

from __future__ import annotations

from fastapi import APIRouter, Response

from app.api.deps import Limit, Offset, RegistryDep
from app.api.errors import ApiError, not_found
from app.schemas.common import PageMeta
from app.schemas.lakes import LakeAutopsy, LakeList
from app.services.lakes import autopsy, lake_data

router = APIRouter(tags=["lakes"])

NOT_BUILT = "Lake epochs have not been computed on this machine. Run `just lakes`."


@router.get("/api/cities/{city_id}/lakes", response_model=LakeList)
def list_lakes(
    city_id: str,
    response: Response,
    registry: RegistryDep,
    limit: Limit = 50,
    offset: Offset = 0,
) -> LakeList:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    response.headers["Cache-Control"] = "no-cache"
    data = lake_data(registry, city_id)
    if data is None:
        return LakeList(
            city_id=city_id,
            available=False,
            unavailable_reason=NOT_BUILT,
            epochs=[],
            items=[],
            page=PageMeta(limit=limit, offset=offset, total=0),
            provenance=[],
        )
    return LakeList(
        city_id=city_id,
        available=True,
        unavailable_reason=None,
        epochs=data.epochs,
        items=data.lakes[offset : offset + limit],
        page=PageMeta(limit=limit, offset=offset, total=len(data.lakes)),
        provenance=data.provenance,
    )


@router.get("/api/cities/{city_id}/lakes/{lake_id}", response_model=LakeAutopsy)
def get_lake(city_id: str, lake_id: str, response: Response, registry: RegistryDep) -> LakeAutopsy:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    response.headers["Cache-Control"] = "no-cache"
    data = lake_data(registry, city_id)
    if data is None:
        raise ApiError(404, "lakes_not_built", NOT_BUILT, {"city_id": city_id})
    result = autopsy(data, city_id, lake_id)
    if result is None:
        raise not_found("lake", lake_id)
    return result

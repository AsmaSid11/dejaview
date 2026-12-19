from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Query, Response

from app.api.deps import FeaturesDep, RegistryDep
from app.api.errors import not_found
from app.schemas.stories import Story, StoryList
from app.services.stories import story, story_list

router = APIRouter(tags=["stories"])


@router.get("/api/cities/{city_id}/stories", response_model=StoryList)
def get_stories(
    city_id: str,
    response: Response,
    registry: RegistryDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> StoryList:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    response.headers["Cache-Control"] = "no-cache"
    return story_list(registry, city_id, limit, offset)


@router.get("/api/cities/{city_id}/stories/{story_id}", response_model=Story)
def get_story(
    city_id: str,
    story_id: Annotated[str, Path(pattern=r"^[a-z0-9-]+$", max_length=64)],
    response: Response,
    registry: RegistryDep,
    features: FeaturesDep,
) -> Story:
    if registry.city(city_id) is None:
        raise not_found("city", city_id)
    result = story(registry, features, city_id, story_id)
    if result is None:
        raise not_found("story", story_id)
    response.headers["Cache-Control"] = "no-cache"
    return result

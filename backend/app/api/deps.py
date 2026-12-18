from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import Depends, Query

from app.core.config import get_settings
from app.services.registry import Registry


@lru_cache
def get_registry() -> Registry:
    return Registry.load(get_settings().data_dir)


RegistryDep = Annotated[Registry, Depends(get_registry)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]

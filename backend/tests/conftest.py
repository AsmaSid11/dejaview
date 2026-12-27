from __future__ import annotations

import shutil
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_features, get_registry
from app.core.config import REPO_ROOT
from app.main import create_app
from app.services.features import (
    AreaHit,
    AreaShape,
    FeatureLookup,
    FeaturesUnavailableError,
    WaterHit,
)
from app.services.registry import Registry


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    """A copy of the tracked registries with no tiles, like a fresh clone."""
    target = tmp_path / "data"
    target.mkdir()
    for name in ("cities.yaml", "manifest.yaml", "layers.yaml", "timeline.yaml"):
        shutil.copy(REPO_ROOT / "data" / name, target / name)
    (target / "runs").mkdir()
    return target


class NoFeatures:
    """Stands in for PostGIS so API tests never touch a local database."""

    def containing(self, city_id: str, lon: float, lat: float) -> list[AreaHit]:
        raise FeaturesUnavailableError("PostGIS is not reachable in tests.")

    def nearby_water(
        self, city_id: str, lon: float, lat: float, radius_m: float, limit: int
    ) -> list[WaterHit]:
        raise FeaturesUnavailableError("PostGIS is not reachable in tests.")

    def areas(self, city_id: str, kind: str) -> list[AreaShape]:
        raise FeaturesUnavailableError("PostGIS is not reachable in tests.")


@pytest.fixture
def features() -> list[FeatureLookup]:
    """Replace element 0 to give API tests a different feature lookup."""
    return [NoFeatures()]


@pytest.fixture
def client(data_dir: Path, features: list[FeatureLookup]) -> Iterator[TestClient]:
    app = create_app()
    app.dependency_overrides[get_registry] = lambda: Registry.load(data_dir)
    app.dependency_overrides[get_features] = lambda: features[0]
    with TestClient(app) as c:
        yield c

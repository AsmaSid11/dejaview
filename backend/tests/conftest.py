from __future__ import annotations

import shutil
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_registry
from app.core.config import REPO_ROOT
from app.main import create_app
from app.services.registry import Registry


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    """A copy of the tracked registries with no tiles, like a fresh clone."""
    target = tmp_path / "data"
    target.mkdir()
    for name in ("cities.yaml", "manifest.yaml", "layers.yaml"):
        shutil.copy(REPO_ROOT / "data" / name, target / name)
    (target / "runs").mkdir()
    return target


@pytest.fixture
def client(data_dir: Path) -> Iterator[TestClient]:
    app = create_app()
    app.dependency_overrides[get_registry] = lambda: Registry.load(data_dir)
    with TestClient(app) as c:
        yield c

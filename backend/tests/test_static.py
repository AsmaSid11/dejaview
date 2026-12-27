from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app


@pytest.fixture
def tiles(data_dir: Path, monkeypatch: pytest.MonkeyPatch):
    folder = data_dir / "tiles"
    (folder / "fonts" / "Noto").mkdir(parents=True)
    (folder / "city.pmtiles").write_bytes(bytes(range(256)) * 20)
    (folder / "fonts" / "Noto" / "0-255.pbf").write_bytes(b"glyphs")
    monkeypatch.setenv("DEJAVIEW_DATA_DIR", str(data_dir))
    get_settings.cache_clear()
    with TestClient(create_app()) as client:
        yield client
    get_settings.cache_clear()


def test_tile_ranges_are_exact_and_never_compressed(tiles: TestClient):
    response = tiles.get(
        "/tiles/city.pmtiles", headers={"Range": "bytes=10-2009", "Accept-Encoding": "gzip"}
    )
    assert response.status_code == 206
    assert "content-encoding" not in response.headers
    assert response.content == (bytes(range(256)) * 20)[10:2010]
    assert response.headers["cache-control"] == "public, max-age=3600"


def test_fonts_are_cached_longer_and_missing_files_are_not(tiles: TestClient):
    assert "604800" in tiles.get("/tiles/fonts/Noto/0-255.pbf").headers["cache-control"]
    missing = tiles.get("/tiles/nope.pmtiles")
    assert missing.status_code == 404 and "cache-control" not in missing.headers


def test_large_json_is_compressed(client: TestClient):
    url = "/api/cities/hyderabad/datasets"
    assert (
        client.get(url, headers={"Accept-Encoding": "gzip"}).headers["content-encoding"] == "gzip"
    )
    plain = client.get(url, headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in plain.headers

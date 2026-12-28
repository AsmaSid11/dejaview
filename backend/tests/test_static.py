from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.static import ApiQueue
from app.core.config import Settings, get_settings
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


@pytest.fixture
def web(data_dir: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (data_dir / "tiles").mkdir()
    (dist / "index.html").write_text("<title>DejaView</title>", encoding="utf-8")
    (dist / "assets" / "app-1a2b.js").write_text("x = 1;" * 500, encoding="utf-8")
    monkeypatch.setenv("DEJAVIEW_DATA_DIR", str(data_dir))
    monkeypatch.setenv("DEJAVIEW_WEB_DIR", str(dist))
    get_settings.cache_clear()
    with TestClient(create_app()) as client:
        yield client
    get_settings.cache_clear()


def test_one_server_delivers_the_app_and_the_api(web: TestClient):
    for page in ("/", "/about", "/disappeared"):
        response = web.get(page)
        assert response.status_code == 200 and "DejaView" in response.text
        assert response.headers["cache-control"] == "no-cache"
    script = web.get("/assets/app-1a2b.js", headers={"Accept-Encoding": "gzip"})
    assert "immutable" in script.headers["cache-control"]
    assert script.headers["content-encoding"] == "gzip"
    assert web.get("/api/cities").json()["items"]


def test_missing_files_and_unknown_api_addresses_stay_404(web: TestClient):
    for path in ("/assets/old.js", "/api/nope", "/tiles/nope", "/..%2f..%2fetc/passwd.txt"):
        assert web.get(path).status_code == 404


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_hosted_database_addresses_get_the_driver(scheme: str, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DATABASE_URL", f"{scheme}://u:p@host/db?sslmode=require")
    assert Settings().database_url == "postgresql+psycopg://u:p@host/db?sslmode=require"


def test_api_requests_beyond_the_limit_wait_their_turn():
    running = most = done = 0

    async def slow(scope, receive, send):
        nonlocal running, most, done
        running += 1
        most = max(most, running)
        await asyncio.sleep(0.01)
        running -= 1
        done += 1

    async def burst(path: str) -> None:
        queue = ApiQueue(slow, limit=2)
        scope = {"type": "http", "path": path}
        await asyncio.gather(*(queue(scope, None, None) for _ in range(8)))  # type: ignore[arg-type]

    asyncio.run(burst("/api/cities"))
    assert (most, done) == (2, 8)
    most = 0
    asyncio.run(burst("/tiles/city.pmtiles"))
    assert most == 8

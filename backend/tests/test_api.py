from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app


def test_health_without_database_or_tiles(client: TestClient) -> None:
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["database"] in {"ok", "unavailable"}
    assert body["basemap_archive"] == "missing"


def test_list_cities(client: TestClient) -> None:
    response = client.get("/api/cities")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=60"
    body = response.json()
    assert [c["id"] for c in body["items"]] == ["hyderabad"]
    assert body["page"] == {"limit": 50, "offset": 0, "total": 1}
    assert body["items"][0]["projected_crs"] == "EPSG:32644"


def test_pagination_validation_uses_error_body(client: TestClient) -> None:
    response = client.get("/api/cities?limit=500")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_unknown_city_is_404_with_error_body(client: TestClient) -> None:
    response = client.get("/api/cities/atlantis")
    assert response.status_code == 404
    assert response.json() == {
        "error": {
            "code": "city_not_found",
            "message": "No city with id 'atlantis'.",
            "details": {"id": "atlantis"},
        }
    }


def test_layers_unavailable_without_tiles(client: TestClient) -> None:
    body = client.get("/api/cities/hyderabad/layers").json()
    by_id = {layer["id"]: layer for layer in body["items"]}
    assert not by_id["water"]["available"]
    assert "just tiles-basemap" in by_id["water"]["unavailable_reason"]
    assert not by_id["lake-ftl"]["available"]
    assert "Blocked" in by_id["lake-ftl"]["unavailable_reason"]
    for layer in body["items"]:
        assert layer["provenance"], f"{layer['id']} has no provenance"
        for p in layer["provenance"]:
            assert p["attribution"] and p["licence"]


def test_layers_available_when_archive_exists(client: TestClient, data_dir: Path) -> None:
    tiles = data_dir / "tiles"
    tiles.mkdir()
    (tiles / "hyderabad.pmtiles").write_bytes(b"PMTiles")
    by_id = {
        layer["id"]: layer for layer in client.get("/api/cities/hyderabad/layers").json()["items"]
    }
    assert by_id["water"]["available"]
    assert by_id["water"]["unavailable_reason"] is None
    assert not by_id["city-boundary"]["available"]  # its GeoJSON is a separate file


def test_tiles_mount_supports_range_requests(
    data_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    tiles = data_dir / "tiles"
    tiles.mkdir()
    (tiles / "x.pmtiles").write_bytes(bytes(range(100)))
    monkeypatch.setenv("DEJAVIEW_DATA_DIR", str(data_dir))
    get_settings.cache_clear()
    try:
        with TestClient(create_app()) as c:
            response = c.get("/tiles/x.pmtiles", headers={"Range": "bytes=10-19"})
    finally:
        get_settings.cache_clear()
    assert response.status_code == 206
    assert response.content == bytes(range(10, 20))


def test_gazetteer_states(client: TestClient, data_dir: Path) -> None:
    missing = client.get("/api/cities/hyderabad/gazetteer").json()
    assert missing["available"] is False
    tiles = data_dir / "tiles"
    tiles.mkdir()
    (tiles / "hyderabad-gazetteer.json").write_text(
        json.dumps(
            {
                "items": [
                    {
                        "name": "Hussain Sagar",
                        "kind": "natural=water",
                        "lon": 78.47,
                        "lat": 17.42,
                        "osm_id": "w123",
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    present = client.get("/api/cities/hyderabad/gazetteer").json()
    assert present["available"] is True
    assert present["items"][0]["name"] == "Hussain Sagar"
    assert present["provenance"]["attribution"] == "© OpenStreetMap contributors"


def test_datasets_list(client: TestClient) -> None:
    body = client.get("/api/cities/hyderabad/datasets?limit=5").json()
    assert len(body["items"]) == 5
    assert body["page"]["total"] > 5

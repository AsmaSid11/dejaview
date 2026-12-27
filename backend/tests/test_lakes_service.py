from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.services.lakes import (
    MAX_UNOBSERVED_FRACTION,
    _Side,
    compare,
    epoch_area,
    epoch_from_raw,
)

PIXEL = 900.0


def raw_epoch(eid: str, year: int, *, sensor: str = "landsat-c2-l2-sr", scenes: int = 5) -> dict:
    return {
        "id": eid,
        "label": f"c. {year}",
        "years": [year - 1, year + 1],
        "months": [10, 11, 12],
        "sensor": sensor,
        "resolution_m": 30,
        "scenes": [
            {"id": f"s{i}", "date": f"{year}-11-{10 + i:02d}", "platform": "landsat-5"}
            for i in range(scenes)
        ],
    }


def pixels(water: int, *, footprint: int = 0, unobserved: int = 0, boundary: int = 0, obs=6):
    return {
        "footprint": footprint or water + 10,
        "water": water,
        "unobserved": unobserved,
        "boundary": boundary,
        "median_clear_obs": obs,
    }


def side(eid: str, year: int, px: dict[str, Any], **kw: Any) -> _Side:
    return _Side(epoch_from_raw(raw_epoch(eid, year, **kw)), epoch_area(eid, px, PIXEL))


def test_epoch_area_reports_null_when_mostly_unobserved():
    area = epoch_area("e", pixels(100, footprint=100, unobserved=40), PIXEL)
    assert MAX_UNOBSERVED_FRACTION < 40 / 100
    assert area.area_m2 is None
    ok = epoch_area("e", pixels(100, footprint=100, unobserved=10, boundary=20), PIXEL)
    assert ok.area_m2 == 90_000
    assert ok.shoreline_uncertainty_m2 == 18_000


def test_change_within_shoreline_uncertainty_claims_nothing():
    a = side("a", 1990, pixels(1000, boundary=60))
    b = side("b", 2023, pixels(1050, boundary=60))
    result = compare(a, b, PIXEL)
    assert result.within_uncertainty
    assert result.percent_change is None
    assert "no change is claimed" in result.statement


def test_large_decrease_beyond_uncertainty_has_percent_and_confidence():
    a = side("a", 1990, pixels(4000, boundary=150))
    b = side("b", 2023, pixels(3000, boundary=150))
    result = compare(a, b, PIXEL)
    assert not result.within_uncertainty
    assert result.change_m2 == -900_000
    assert result.percent_change == -25.0
    assert "smaller" in result.statement and "25.0%" in result.statement
    assert "loss" not in result.statement and "encroach" not in result.statement
    # source 1 (index threshold), spatial 2, temporal 2, quality 2, count 2, agreement 1
    assert result.confidence.level == "high"
    assert result.confidence.factors is not None
    assert result.confidence.factors.source_quality == 1
    assert result.confidence.factors.source_agreement == 1


def test_tiny_lake_gets_no_percentage():
    a = side("a", 1990, pixels(9, boundary=0))
    b = side("b", 2023, pixels(1, boundary=0))
    result = compare(a, b, PIXEL)
    assert result.percent_change is None
    assert "too small at 30 m" in result.statement
    assert result.confidence.factors is not None
    assert result.confidence.factors.spatial_resolution == 0


def test_unobserved_epoch_makes_comparison_unavailable():
    a = side("a", 1990, pixels(100, footprint=100, unobserved=50))
    b = side("b", 2023, pixels(100))
    result = compare(a, b, PIXEL)
    assert result.change_m2 is None
    assert result.confidence.level == "unavailable"


def test_different_sensors_are_refused():
    a = side("a", 2015, pixels(1000), sensor="sentinel-2-l2a")
    b = side("b", 2023, pixels(800))
    result = compare(a, b, PIXEL)
    assert result.confidence.level == "unavailable"
    assert "Different sensors" in result.statement


def write_lake_stats(data_dir: Path, c2005_water: int = 3600) -> None:
    lakes_dir = data_dir / "processed" / "lakes"
    lakes_dir.mkdir(parents=True, exist_ok=True)
    payload = {
        "city_id": "hyderabad",
        "run_id": "test",
        "pixel_area_m2": PIXEL,
        "processing": "fixture",
        "epochs": [raw_epoch("c1990", 1990), raw_epoch("c2005", 2005), raw_epoch("c2023", 2023)],
        "lakes": [
            {
                "id": "w1",
                "osm_id": "w1",
                "name": "Test Cheruvu",
                "lon": 78.4,
                "lat": 17.4,
                "osm_area_m2": 3_000_000.0,
                "epochs": {
                    "c1990": pixels(4000, boundary=150),
                    "c2005": pixels(c2005_water, boundary=150),
                    "c2023": pixels(3000, boundary=150),
                },
            }
        ],
    }
    (lakes_dir / "hyderabad-lake-epochs.json").write_text(json.dumps(payload), "utf-8")


def test_lakes_endpoint_unavailable_without_build(client: TestClient):
    body = client.get("/api/cities/hyderabad/lakes").json()
    assert body["available"] is False
    assert "just lakes" in body["unavailable_reason"]
    missing = client.get("/api/cities/hyderabad/lakes/w1")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "lakes_not_built"


def test_lake_autopsy(client: TestClient, data_dir: Path):
    write_lake_stats(data_dir)
    listing = client.get("/api/cities/hyderabad/lakes").json()
    assert listing["available"] and listing["page"]["total"] == 1
    assert [e["id"] for e in listing["epochs"]] == ["c1990", "c2005", "c2023"]
    body = client.get("/api/cities/hyderabad/lakes/w1").json()
    assert body["boundary_type"] == "observed_extent"
    assert {b["boundary_type"] for b in body["unavailable_boundaries"]} == {"ftl", "official"}
    pairs = [(c["from_epoch"], c["to_epoch"]) for c in body["comparisons"]]
    assert pairs == [("c1990", "c2005"), ("c2005", "c2023"), ("c1990", "c2023")]
    assert body["provenance"][0]["source_id"] == "dejaview_lake_epochs"
    assert body["provenance"][0]["date_range"] == {"start": "1990-11-10", "end": "2023-11-14"}
    assert body["provenance"][0]["method"] == "derived"
    assert client.get("/api/cities/hyderabad/lakes/w999").status_code == 404

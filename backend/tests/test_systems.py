"""Urban heat and modelled density from fixture rasters counted by hand.

Grid: 20 x 20 pixels at 30 m in EPSG:32644. W2 is the right half; W3 is the 3 x 3 pixel
top-left corner, too small to report; W1 is the rest of the left half (170 pixels).
LST: W1 40.0 C; W2 46.0 C with its top 4 rows clouded (80% observed). City median 43.0 C.
Population: 2 residents in every pixel.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
import rasterio
from fastapi.testclient import TestClient
from rasterio.transform import from_origin

from app.geospatial.projection import HYDERABAD_UTM, WGS84, transform_point
from app.services.features import AreaHit, AreaShape, FeatureLookup, WaterHit
from app.services.systems import systems_paths

LON, LAT = 78.40, 17.40
N = 20
PX = 30.0


def _corner() -> tuple[float, float]:
    x, y = transform_point(LON, LAT, WGS84, HYDERABAD_UTM)
    return round(x / PX) * PX, round(y / PX) * PX


def _write(path: Path, band: np.ndarray) -> None:
    x0, y0 = _corner()
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=N,
        height=N,
        count=1,
        dtype="float32",
        crs=HYDERABAD_UTM,
        transform=from_origin(x0, y0, PX, PX),
        nodata=float("nan"),
    ) as dst:
        dst.write(band.astype(np.float32), 1)


def _square(x0: float, y0: float, width: float, height: float) -> dict:
    return {
        "type": "Polygon",
        "coordinates": [
            [[x0, y0], [x0 + width, y0], [x0 + width, y0 - height], [x0, y0 - height], [x0, y0]]
        ],
    }


class Wards:
    def containing(self, city_id: str, lon: float, lat: float) -> list[AreaHit]:
        return []

    def nearby_water(
        self, city_id: str, lon: float, lat: float, radius_m: float, limit: int
    ) -> list[WaterHit]:
        return []

    def areas(self, city_id: str, kind: str) -> list[AreaShape]:
        x0, y0 = _corner()
        half = N * PX / 2
        return [
            AreaShape("w1", "Ward 1 West", 0.0, _square(x0, y0 - 3 * PX, half, (N - 3) * PX)),
            AreaShape("w2", "Ward 2 East", 0.0, _square(x0 + half, y0, half, N * PX)),
            AreaShape("w3", None, 0.0, _square(x0 + 0.1, y0 - 0.1, 3 * PX, 3 * PX)),
        ]


@pytest.fixture
def wards(features: list[FeatureLookup]) -> None:
    features[0] = Wards()


@pytest.fixture
def built(data_dir: Path) -> None:
    paths = systems_paths(data_dir, "hyderabad")
    lst = np.full((N, N), 40.0)
    lst[:, N // 2 :] = 46.0
    lst[:4, N // 2 :] = np.nan
    _write(paths.lst, lst)
    paths.lst_meta.write_text(
        json.dumps(
            {
                "scene_id": "LC09_L2SP_144048_20260409_02_T1",
                "platform": "landsat-9",
                "acquired": "2026-04-09T05:09:30+00:00",
                "local_time": "10:39 IST",
                "scene_cloud_cover": 0.91,
                "observed_fraction": 0.96,
                "stats": {"p2": 40.0, "median": 43.0, "p98": 46.0},
                "uncertainty_median_k": 1.8,
            }
        ),
        encoding="utf-8",
    )
    _write(paths.population, np.full((N, N), 2.0))
    (data_dir / "runs" / "20261219T000000Z-systems.json").write_text(
        json.dumps(
            {
                "produces": [
                    {
                        "dataset_id": "dejaview_lst",
                        "date_range": {"start": "2026-04-09", "end": "2026-04-09"},
                    }
                ]
            }
        ),
        encoding="utf-8",
    )


def _by_id(items: list[dict]) -> dict[str, dict]:
    return {w["id"]: w for w in items}


def test_heat_without_a_build_names_the_recipe(client: TestClient):
    body = client.get("/api/cities/hyderabad/urban-heat").json()
    assert body["available"] is False
    assert "just systems" in body["unavailable_reason"]
    assert len(body["legend"]) == 5


def test_heat_reports_the_scene_date_and_ward_means(client: TestClient, built: None, wards: None):
    body = client.get("/api/cities/hyderabad/urban-heat").json()
    assert body["available"] is True
    assert body["scene"]["local_time"] == "10:39 IST"
    assert body["median_c"] == 43.0
    assert body["provenance"][0]["date_range"] == {"start": "2026-04-09", "end": "2026-04-09"}
    assert any("9 April 2026" in c and "Not air temperature" in c for c in body["caveats"])
    w = _by_id(body["wards"])
    assert w["w1"]["mean_c"] == 40.0 and w["w1"]["difference_c"] == -3.0
    assert w["w1"]["area_km2"] == pytest.approx(170 * 900 / 1e6)
    assert w["w2"]["observed_fraction"] == pytest.approx(0.8)
    assert w["w2"]["mean_c"] == 46.0 and w["w2"]["difference_c"] == 3.0


def test_heat_withholds_tiny_wards(client: TestClient, built: None, wards: None):
    body = client.get("/api/cities/hyderabad/urban-heat").json()
    w3 = _by_id(body["wards"])["w3"]
    assert w3["reportable"] is False and w3["mean_c"] is None
    assert w3["name"] == "Unnamed ward w3"
    assert "Too small" in w3["note"]


def test_heat_withholds_a_mostly_clouded_ward(
    client: TestClient, data_dir: Path, built: None, wards: None
):
    paths = systems_paths(data_dir, "hyderabad")
    lst = np.full((N, N), 40.0)
    lst[:8, N // 2 :] = np.nan
    _write(paths.lst, lst)
    w2 = _by_id(client.get("/api/cities/hyderabad/urban-heat").json()["wards"])["w2"]
    assert w2["reportable"] is False and w2["mean_c"] is None
    assert "60%" in w2["note"]


def test_heat_without_postgis_still_reports_the_city(client: TestClient, built: None):
    body = client.get("/api/cities/hyderabad/urban-heat").json()
    assert body["available"] is True and body["wards"] == []
    assert "PostGIS" in body["wards_unavailable_reason"]


def test_density_sums_residents_per_ward(client: TestClient, built: None, wards: None):
    body = client.get("/api/cities/hyderabad/density").json()
    assert body["available"] is True and body["epoch_year"] == 2020
    assert body["residents"] == 1000.0  # 800, rounded to the nearest 1,000
    w1 = _by_id(body["wards"])["w1"]
    assert w1["residents"] == 300.0  # 340, rounded to the nearest 100
    assert w1["per_km2"] == 2200.0  # 340 / 0.153 km2 = 2,222
    assert body["provenance"][0]["source_id"] == "ghsl_pop"
    assert any("not a count" in c for c in body["caveats"])


def test_density_without_a_build(client: TestClient):
    body = client.get("/api/cities/hyderabad/density").json()
    assert body["available"] is False and "just systems" in body["unavailable_reason"]


def test_unknown_city_is_404(client: TestClient):
    assert client.get("/api/cities/atlantis/urban-heat").status_code == 404
    assert client.get("/api/cities/atlantis/density").status_code == 404

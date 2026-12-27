"""Change statistics reproduced from fixture rasters whose answers are counted by hand.

Grid: 20 x 20 pixels at 30 m in EPSG:32644. Ward W1 is the left half, W2 the right half.
c1990 -> c2005 (both Landsat 5, both mid-December): everything is compared.
c1990 -> c2023 (Landsat 5 against Landsat 8, mid-November): only open water is compared.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
import rasterio
from fastapi.testclient import TestClient
from rasterio.transform import from_origin

from app.geospatial.lakes import LAND, UNOBSERVED, WATER
from app.geospatial.projection import HYDERABAD_UTM, WGS84, transform_point
from app.services.changes import change_paths
from app.services.features import AreaHit, AreaShape, FeatureLookup, WaterHit
from app.services.inspect import raster_paths

LON, LAT = 78.40, 17.40
PX = 900.0
N = 20


def _origin() -> tuple[float, float]:
    x, y = transform_point(LON, LAT, WGS84, HYDERABAD_UTM)
    return round(x / 30) * 30 + 15, round(y / 30) * 30 + 15


def _write(path: Path, bands: list[np.ndarray], transform, nodata, descriptions=None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=bands[0].shape[1],
        height=bands[0].shape[0],
        count=len(bands),
        dtype=bands[0].dtype,
        crs=HYDERABAD_UTM,
        transform=transform,
        nodata=nodata,
    ) as dst:
        for i, band in enumerate(bands, start=1):
            dst.write(band, i)
            if descriptions:
                dst.set_band_description(i, descriptions[i - 1])


def _lake_stats(data_dir: Path) -> None:
    def epoch(eid: str, year: int, day: str, platform: str) -> dict:
        return {
            "id": eid,
            "label": f"c. {year}",
            "years": [year - 1, year + 1],
            "months": [10, 11, 12],
            "sensor": "landsat-c2-l2-sr",
            "resolution_m": 30,
            "scenes": [
                {"id": f"{eid}-{i}", "date": f"{year + i - 1}-{day}", "platform": platform}
                for i in range(3)
            ],
        }

    px = {"footprint": 400, "water": 20, "unobserved": 0, "boundary": 10, "median_clear_obs": 3}
    payload = {
        "city_id": "hyderabad",
        "run_id": "test",
        "pixel_area_m2": PX,
        "processing": "fixture",
        "epochs": [
            epoch("c1990", 1990, "12-14", "landsat-5"),
            epoch("c2005", 2005, "12-10", "landsat-5"),
            epoch("c2023", 2023, "11-12", "landsat-8"),
        ],
        "lakes": [
            {
                "id": "w1",
                "osm_id": "w1",
                "name": "Test Cheruvu",
                "lon": LON,
                "lat": LAT,
                "osm_area_m2": 20_000.0,
                "epochs": {"c1990": px, "c2005": px, "c2023": px},
            }
        ],
    }
    path = data_dir / "processed" / "lakes" / "hyderabad-lake-epochs.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), "utf-8")


def build_fixture(data_dir: Path, *, indices: bool = True) -> None:
    _lake_stats(data_dir)
    x0, y0 = _origin()
    tf = from_origin(x0, y0, 30, 30)
    lakes, change = raster_paths(data_dir, "hyderabad"), change_paths(data_dir, "hyderabad")

    w1990 = np.full((N, N), LAND, dtype=np.uint8)
    w1990[0:2, 0:10] = WATER
    ndvi1990 = np.full((N, N), 0.1, dtype=np.float32)
    ndvi1990[10:20, :] = 0.6

    w2005 = np.full((N, N), LAND, dtype=np.uint8)
    w2005[0:2, 0:6] = WATER
    w2005[19, 19] = UNOBSERVED
    ndvi2005 = np.full((N, N), 0.1, dtype=np.float32)
    ndvi2005[10:20, 0:10] = 0.6
    ndvi2005[5, :] = 0.7

    w2023 = w2005.copy()
    w2023[3, 3] = WATER
    ndvi2023 = np.full((N, N), 0.8, dtype=np.float32)

    for eid, water, ndvi in (
        ("c1990", w1990, ndvi1990),
        ("c2005", w2005, ndvi2005),
        ("c2023", w2023, ndvi2023),
    ):
        _write(lakes.lake_water(eid), [water], tf, UNOBSERVED)
        if indices:
            _write(change.indices(eid), [ndvi, np.zeros_like(ndvi)], tf, float("nan"))

    years = list(range(1975, 2031, 5))
    bands = [np.zeros((6, 6), dtype=np.float32) for _ in years]
    for year in (1990, 2005, 2020):
        bands[years.index(year)][0, 0] = 6_000.0
    bands[years.index(2005)][0, 1] = 2_000.0
    bands[years.index(2020)][0, 1] = 2_000.0
    _write(
        change.ghsl_utm,
        bands,
        from_origin(x0, y0, 100, 100),
        float("nan"),
        [f"{y} (derived)" for y in years],
    )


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
        x0, y0 = _origin()
        return [
            AreaShape("r1", "Ward 1 West", 360_000.0, _square(x0, y0, 300, 600)),
            AreaShape("r2", "Ward 2 East", 360_000.0, _square(x0 + 300, y0, 300, 600)),
        ]


@pytest.fixture
def wards(features: list[FeatureLookup]) -> None:
    features[0] = Wards()


def _get(client: TestClient, a: str, b: str):
    return client.get(f"/api/cities/hyderabad/changes?from={a}&to={b}")


def _classes(area: dict) -> dict[str, dict]:
    return {c["class_id"]: c for c in area["classes"]}


def test_same_instrument_and_season_compares_every_class(
    client: TestClient, data_dir: Path, wards: None
):
    build_fixture(data_dir)
    body = _get(client, "c1990", "c2005").json()
    assert body["same_instrument"] and body["same_season"]
    assert body["compared_classes"] == ["water", "green", "other"]
    assert body["comparison_note"] is None

    city = body["city"]
    assert city["observed_fraction"] == pytest.approx(399 / 400)
    c = _classes(city)
    assert (c["water"]["before_m2"], c["water"]["after_m2"]) == (20 * PX, 12 * PX)
    assert (c["water"]["gained_m2"], c["water"]["lost_m2"]) == (0, 8 * PX)
    assert (c["green"]["before_m2"], c["green"]["after_m2"]) == (199 * PX, 120 * PX)
    assert (c["green"]["gained_m2"], c["green"]["lost_m2"]) == (20 * PX, 99 * PX)
    matrix = np.array(city["transitions_m2"]) / PX
    assert matrix.sum() == 399
    assert matrix[0].tolist() == [12, 0, 8]
    assert city["mean_ndvi_before"] is not None and city["mean_ndvi_after"] is not None

    w1, w2 = body["areas"]
    assert (w1["name"], w2["name"]) == ("Ward 1 West", "Ward 2 East")
    west, south, east, north = w1["bbox"]
    assert west < LON + 0.01 and east > west and north > south
    g1, g2 = _classes(w1)["green"], _classes(w2)["green"]
    assert (g1["before_m2"], g1["after_m2"], g1["lost_m2"]) == (100 * PX, 110 * PX, 0)
    assert (g2["before_m2"], g2["after_m2"], g2["lost_m2"]) == (99 * PX, 10 * PX, 99 * PX)
    assert _classes(w1)["water"]["lost_m2"] == 8 * PX
    assert w2["observed_fraction"] == pytest.approx(199 / 200)

    built = city["built_up"]
    assert (built["from_year"], built["to_year"]) == (1990, 2005)
    assert built["to_note"] == "Interpolated between Landsat anchors"
    assert (built["from_m2"], built["to_m2"]) == (6_000.0, 8_000.0)
    bm = np.array(built["transitions_m2"]) / 10_000
    assert bm[0, 1] == 1 and bm[2, 2] == 1 and bm.sum() == 36
    assert w1["built_up"]["to_m2"] == 8_000.0 and w2["built_up"]["to_m2"] == 0.0
    assert len(body["overlay_legend"]) == 4
    assert body["confidence"]["level"] in {"high", "medium", "low"}
    assert body["confidence"] == city["confidence"]
    assert w1["confidence"]["level"] in {"high", "medium", "low"}


def test_a_redrawn_ward_with_the_same_id_is_recomputed(
    client: TestClient, data_dir: Path, features: list[FeatureLookup]
):
    build_fixture(data_dir)
    x0, y0 = _origin()
    wards = Wards()
    features[0] = wards
    before = _get(client, "c1990", "c2005").json()["areas"][0]
    wards.areas = lambda city_id, kind: [  # type: ignore[method-assign]
        AreaShape("r1", "Ward 1 West", 180_000.0, _square(x0, y0, 300, 300)),
        AreaShape("r2", "Ward 2 East", 360_000.0, _square(x0 + 300, y0, 300, 600)),
    ]
    after = _get(client, "c1990", "c2005").json()["areas"][0]
    assert (before["area_m2"], after["area_m2"]) == (200 * PX, 100 * PX)


def test_cross_instrument_pairs_compare_open_water_only(
    client: TestClient, data_dir: Path, wards: None
):
    build_fixture(data_dir)
    body = _get(client, "c1990", "c2023").json()
    assert not body["same_instrument"] and not body["same_season"]
    assert body["compared_classes"] == ["water"]
    assert "different instruments" in body["comparison_note"]
    assert "post-monsoon season" in body["comparison_note"]
    city = body["city"]
    assert [c["class_id"] for c in city["classes"]] == ["water"]
    assert city["transitions_m2"] is None
    assert city["mean_ndvi_before"] is None
    assert _classes(city)["water"]["gained_m2"] == PX
    assert city["built_up"]["to_year"] == 2020
    assert len(body["overlay_legend"]) == 2

    png = client.get(body["overlay_url"])
    assert png.status_code == 200 and png.content[:4] == b"\x89PNG"


def test_without_postgis_only_the_study_area_is_reported(client: TestClient, data_dir: Path):
    build_fixture(data_dir)
    body = _get(client, "c1990", "c2005").json()
    assert body["areas"] == []
    assert "PostGIS" in body["areas_unavailable_reason"]
    assert body["city"]["reportable"]


def test_errors_name_the_missing_step(client: TestClient, data_dir: Path):
    assert _get(client, "c1990", "c2005").json()["error"]["code"] == "change_not_built"
    build_fixture(data_dir, indices=False)
    missing = _get(client, "c1990", "c2005")
    assert missing.status_code == 404
    assert "just indices" in missing.json()["error"]["message"]
    build_fixture(data_dir)
    assert _get(client, "c2005", "c1990").json()["error"]["code"] == "epoch_order"
    assert _get(client, "c1990", "c1990").json()["error"]["code"] == "same_epoch"
    assert _get(client, "c1990", "c2099").status_code == 404


def test_ward_outlines_are_wgs84_geojson(client: TestClient, wards: None):
    response = client.get("/api/cities/hyderabad/changes/wards.geojson")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/geo+json")
    body = response.json()
    assert [f["properties"]["name"] for f in body["features"]] == ["Ward 1 West", "Ward 2 East"]
    ring = np.array(body["features"][0]["geometry"]["coordinates"][0])
    assert abs(ring[:, 0].min() - LON) < 0.01 and abs(ring[:, 1].min() - LAT) < 0.01


def test_ward_outlines_without_postgis_say_so(client: TestClient):
    response = client.get("/api/cities/hyderabad/changes/wards.geojson")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "areas_unavailable"

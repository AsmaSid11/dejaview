from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import rasterio
from fastapi.testclient import TestClient
from rasterio.transform import from_origin

from app.geospatial.projection import HYDERABAD_UTM, WGS84, transform_point
from app.services.features import AreaHit, AreaShape, FeatureLookup, WaterHit
from app.services.inspect import raster_paths

LON, LAT = 78.40, 17.40
PIXEL = 900.0
EPOCHS = [("c1990", 1990), ("c2005", 2005), ("c2023", 2023)]
SCENES = 5


def _write(path: Path, bands: list[np.ndarray], crs: str, transform, nodata) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=bands[0].shape[1],
        height=bands[0].shape[0],
        count=len(bands),
        dtype=bands[0].dtype,
        crs=crs,
        transform=transform,
        nodata=nodata,
    ) as dst:
        for i, band in enumerate(bands, start=1):
            dst.write(band, i)


def _grid(crs: str, size: float, value: float, dtype: str, centre: float) -> tuple:
    """5x5 grid in ``crs`` whose centre pixel contains (LON, LAT)."""
    x, y = transform_point(LON, LAT, WGS84, crs)
    transform = from_origin(x - 2.5 * size, y + 2.5 * size, size, size)
    band = np.full((5, 5), value, dtype=dtype)
    band[2, 2] = centre
    return band, transform


def _corner_lonlat() -> tuple[float, float]:
    """Centre of the top-left pixel of the 30 m UTM fixture grid."""
    x, y = transform_point(LON, LAT, WGS84, HYDERABAD_UTM)
    return transform_point(x - 60, y + 60, HYDERABAD_UTM, WGS84)


def _lake_stats(data_dir: Path) -> None:
    def epoch(eid: str, year: int) -> dict:
        return {
            "id": eid,
            "label": f"c. {year}",
            "years": [year - 1, year + 1],
            "months": [10, 11, 12],
            "sensor": "landsat-c2-l2-sr",
            "resolution_m": 30,
            "scenes": [
                {"id": f"s{i}", "date": f"{year}-11-{10 + i:02d}", "platform": "landsat-5"}
                for i in range(SCENES)
            ],
        }

    px = {"footprint": 5000, "water": 4000, "unobserved": 0, "boundary": 150, "median_clear_obs": 5}
    payload = {
        "city_id": "hyderabad",
        "run_id": "test",
        "pixel_area_m2": PIXEL,
        "processing": "fixture",
        "epochs": [epoch(e, y) for e, y in EPOCHS],
        "lakes": [
            {
                "id": "w1",
                "osm_id": "w1",
                "name": "Test Cheruvu",
                "lon": LON,
                "lat": LAT,
                "osm_area_m2": 3_600_000.0,
                "epochs": {
                    "c1990": px,
                    "c2005": px,
                    "c2023": px | {"water": 3000},
                },
            }
        ],
    }
    path = data_dir / "processed" / "lakes" / "hyderabad-lake-epochs.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), "utf-8")


def build_fixture(data_dir: Path) -> None:
    paths = raster_paths(data_dir, "hyderabad")
    _lake_stats(data_dir)
    for eid, _ in EPOCHS:
        water, t = _grid(HYDERABAD_UTM, 30, 0, "uint8", 0 if eid == "c2023" else 1)
        water[0, 0] = 255
        _write(paths.lake_water(eid), [water], HYDERABAD_UTM, t, 255)
        clear, t = _grid(HYDERABAD_UTM, 30, SCENES, "int16", SCENES)
        clear[0, 0] = 1
        _write(paths.lake_clear(eid), [clear], HYDERABAD_UTM, t, -1)
    jrc, t = _grid(HYDERABAD_UTM, 30, 0, "uint8", 80)
    _write(paths.jrc_occurrence, [jrc], HYDERABAD_UTM, t, 255)

    deg = 1 / 12_000
    for year in (2020, 2021):
        cover, t = _grid(WGS84, deg, 40, "uint8", 50)
        _write(paths.worldcover[year], [cover], WGS84, t, 0)
        s1, t = _grid(WGS84, deg, 20, "int16", 20)
        s2, _ = _grid(WGS84, deg, 30, "int16", 30)
        bad, _ = _grid(WGS84, deg, 5, "int16", 5)
        _write(paths.worldcover_quality[year], [s1, s2, bad], WGS84, t, -1)

    years = [1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025, 2030]
    centre = dict(zip(years, np.linspace(500, 6500, len(years)), strict=True))
    centre[1990], centre[2020] = 2000.0, 6000.0
    bands = []
    for year in years:
        band, t = _grid("ESRI:54009", 100, 0, "uint16", centre[year])
        bands.append(band)
    _write(paths.ghsl_built_s, bands, "ESRI:54009", t, 65535)


class FakeFeatures:
    def containing(self, city_id: str, lon: float, lat: float) -> list[AreaHit]:
        return [
            AreaHit("w1", "water", "Test Cheruvu", None, 3_600_000.0),
            AreaHit("r9", "ward", "Ward 99 Example", 10, 9_000_000.0),
        ]

    def nearby_water(
        self, city_id: str, lon: float, lat: float, radius_m: float, limit: int
    ) -> list[WaterHit]:
        return [WaterHit("w1", "Test Cheruvu", 0.0, 3_600_000.0), WaterHit("w2", None, 420.5, 5e4)]

    def areas(self, city_id: str, kind: str) -> list[AreaShape]:
        return []


def inspect(client: TestClient, lon: float = LON, lat: float = LAT) -> dict:
    response = client.get("/api/locations/inspect", params={"lat": lat, "lon": lon})
    assert response.status_code == 200, response.text
    return response.json()


def test_outside_the_city_is_refused(client: TestClient):
    response = client.get("/api/locations/inspect", params={"lat": 19.07, "lon": 72.87})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "outside_city"


def test_nothing_built_says_what_is_missing(client: TestClient):
    body = inspect(client)
    assert body["samples"] == []
    assert body["observed_changes"] == []
    assert body["location"]["neighbourhood"] is None
    text = " ".join(body["unavailable"])
    for hint in ("just lakes", "just rasters", "PostGIS", "Full Tank Level", "GHS-AGE"):
        assert hint in text


def test_point_samples_and_changes(client: TestClient, data_dir: Path):
    build_fixture(data_dir)
    body = inspect(client)
    by_label = {s["epoch_label"]: s for s in body["samples"]}

    water = [s for s in body["samples"] if "Oct–Dec" in s["epoch_label"]]
    assert [s["classification"] for s in water] == ["Open water", "Open water", "No open water"]
    assert water[0]["provenance"]["source_id"] == "dejaview_lake_epochs"
    assert water[0]["confidence"]["factors"]["observation_count"] == 2

    assert by_label["1984–2024 (JRC occurrence)"]["classification"] == (
        "Water in 80% of valid observations"
    )
    cover = by_label["WorldCover 2020 (v100)"]
    assert cover["classification"] == "Built-up"
    assert cover["confidence"]["factors"]["observation_quality"] == 2
    assert "30 Sentinel-2 observations" in cover["confidence"]["reason"]

    assert by_label["1990"]["value"] == 2000.0
    assert by_label["1990"]["provenance"]["method"] == "derived"
    projected = by_label["2030"]
    assert projected["provenance"]["method"] == "simulated"
    assert projected["confidence"]["level"] == "low"
    assert by_label["1985"]["confidence"]["factors"]["temporal_coverage"] == 0

    changes = {c["from_label"]: c for c in body["observed_changes"]}
    assert "no open water in c. 2023" in changes["c. 1990"]["description"]
    assert "rose from 2,000 m² to 6,000 m²" in changes["1990"]["description"]
    assert all(c["method"] == "derived" for c in body["observed_changes"])


def test_unobserved_pixel_is_reported_not_guessed(client: TestClient, data_dir: Path):
    build_fixture(data_dir)
    lon, lat = _corner_lonlat()
    body = inspect(client, lon, lat)
    assert not [s for s in body["samples"] if "Oct–Dec" in s["epoch_label"]]
    assert any("fewer than two clear" in u for u in body["unavailable"])
    assert not [c for c in body["observed_changes"] if c["from_label"].startswith("c. ")]


def test_ward_and_nearby_lake_from_features(
    client: TestClient, data_dir: Path, features: list[FeatureLookup]
):
    build_fixture(data_dir)
    features[0] = FakeFeatures()
    body = inspect(client)
    assert body["location"]["neighbourhood"] == "Ward 99 Example"
    assert body["location"]["name"] == "Test Cheruvu"
    assert body["location"]["provenance"]["source_id"] == "osm_geofabrik_southern_zone"
    lake, other = body["nearby_features"]
    assert lake["kind"] == "lake" and lake["boundary_type"] == "observed_extent"
    assert lake["area_then_m2"] == 4000 * PIXEL and lake["area_now_m2"] == 3000 * PIXEL
    assert other["kind"] == "water" and other["boundary_type"] is None
    assert other["distance_m"] == 420.5

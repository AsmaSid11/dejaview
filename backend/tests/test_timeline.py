from __future__ import annotations

from pathlib import Path

import numpy as np
import rasterio
from fastapi.testclient import TestClient
from rasterio.transform import from_origin

from app.core.config import REPO_ROOT
from app.geospatial.lakes import LAND, UNOBSERVED, WATER
from app.geospatial.projection import HYDERABAD_UTM, WGS84, transform_point
from app.services.built_up import ghsl_utm_path
from app.services.inspect import raster_paths
from app.services.registry import Registry
from app.services.timeline import check_series, series_configs

LON, LAT = 78.40, 17.40
GHSL_CRS = "ESRI:54009"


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


def _origin(crs: str, size: float) -> rasterio.Affine:
    x, y = transform_point(LON, LAT, WGS84, crs)
    return from_origin(x - 2 * size, y + 2 * size, size, size)


def _water(data_dir: Path) -> None:
    paths = raster_paths(data_dir, "hyderabad")
    before = np.full((4, 4), LAND, dtype=np.uint8)
    before[0, :2] = WATER
    after = before.copy()
    after[0, 0] = LAND  # lost
    after[3, 3] = WATER  # gained
    after[2, 2] = UNOBSERVED
    tf = _origin(HYDERABAD_UTM, 30)
    _write(paths.lake_water("c1990"), [before], HYDERABAD_UTM, tf, UNOBSERVED)
    _write(paths.lake_water("c2023"), [after], HYDERABAD_UTM, tf, UNOBSERVED)


def _ghsl(data_dir: Path) -> None:
    paths = raster_paths(data_dir, "hyderabad")
    bands = [np.full((4, 4), 100.0 * i, dtype=np.float32) for i in range(12)]
    bands[9][1, 1] = 9000.0  # 2020
    bands[11][0, 0] = 9500.0  # 2030
    _write(paths.ghsl_built_s, bands, GHSL_CRS, _origin(GHSL_CRS, 100), 65535.0)


def test_tracked_timeline_is_consistent_with_the_manifest():
    registry = Registry.load(REPO_ROOT / "data")
    configs = series_configs(REPO_ROOT / "data")
    assert {c.id for c in configs} >= {"landsat-true-colour", "ghsl-built-up", "worldcover"}
    check_series(registry, configs)


def test_timeline_without_tiles_says_what_to_run(client: TestClient):
    body = client.get("/api/cities/hyderabad/timeline").json()
    series = {s["id"]: s for s in body["series"]}
    ghsl = series["ghsl-built-up"]
    assert ghsl["available"] is False
    assert "just timeline" in ghsl["unavailable_reason"]
    methods = {e["id"]: e["method"] for e in ghsl["epochs"]}
    assert methods["2020"] == "derived"
    assert methods["2030"] == "simulated"
    assert all(e["tile_url"] is None for e in ghsl["epochs"])
    assert series["worldcover"]["comparison"] == "side_by_side"
    assert series["worldcover"]["difference"] is None


def test_partial_tiles_list_the_missing_epochs(client: TestClient, data_dir: Path):
    tile = data_dir / "tiles" / "hyderabad-worldcover-2021.pmtiles"
    tile.parent.mkdir(parents=True)
    tile.write_bytes(b"PMTiles")
    body = client.get("/api/cities/hyderabad/timeline").json()
    wc = next(s for s in body["series"] if s["id"] == "worldcover")
    assert wc["available"] is True
    assert wc["unavailable_reason"].startswith("2020 (v100) built")
    tiles = [e["tile_url"] for e in wc["epochs"]]
    assert tiles == [None, "tiles/hyderabad-worldcover-2021.pmtiles"]
    assert wc["provenance"]["date_range"] == {"start": "2021-01-01", "end": "2021-12-31"}


def test_water_difference_counts_and_image(client: TestClient, data_dir: Path):
    _water(data_dir)
    url = "/api/cities/hyderabad/timeline/landsat-true-colour/difference?from=c1990&to=c2023"
    body = client.get(url).json()
    assert (body["gained_pixels"], body["lost_pixels"]) == (1, 1)
    assert body["unobserved_pixels"] == 1
    assert body["unchanged_pixels"] == 13
    assert body["gained_m2"] == 900.0
    assert body["method"] == "derived"
    lons = [c[0] for c in body["coordinates"]]
    lats = [c[1] for c in body["coordinates"]]
    assert min(lons) < LON < max(lons) and min(lats) < LAT < max(lats)
    png = client.get(body["image_url"])
    assert png.status_code == 200
    assert png.headers["content-type"] == "image/png"
    assert png.content[:8] == b"\x89PNG\r\n\x1a\n"


def test_built_up_difference_with_a_projection_is_simulated(client: TestClient, data_dir: Path):
    _ghsl(data_dir)
    base = "/api/cities/hyderabad/timeline/ghsl-built-up/difference"
    observed = client.get(f"{base}?from=1990&to=2020").json()
    assert observed["method"] == "derived"
    assert observed["gained_pixels"] == 1
    assert observed["gained_m2"] is None
    projected = client.get(f"{base}?from=2020&to=2030").json()
    assert projected["method"] == "simulated"


def test_difference_refuses_unlike_or_missing_inputs(client: TestClient):
    base = "/api/cities/hyderabad/timeline"
    wc = client.get(f"{base}/worldcover/difference?from=2020&to=2021")
    assert wc.status_code == 422
    assert wc.json()["error"]["code"] == "not_comparable"
    same = client.get(f"{base}/ghsl-built-up/difference?from=1990&to=1990")
    assert same.json()["error"]["code"] == "same_epoch"
    assert client.get(f"{base}/nope/difference?from=a&to=b").status_code == 404
    assert (
        client.get(f"{base}/ghsl-built-up/difference?from=1990&to=1991").json()["error"]["code"]
        == "epoch_not_found"
    )
    missing = client.get(f"{base}/ghsl-built-up/difference?from=1990&to=2020")
    assert missing.status_code == 404
    assert "just rasters" in missing.json()["error"]["message"]
    assert client.get("/api/cities/nowhere/timeline").status_code == 404


def test_built_up_total_is_the_sum_of_each_year(client: TestClient, data_dir: Path):
    def epochs(series_id: str) -> dict:
        body = client.get("/api/cities/hyderabad/timeline").json()
        found = next(s for s in body["series"] if s["id"] == series_id)
        return {e["id"]: e["built_up_m2"] for e in found["epochs"]}

    assert set(epochs("ghsl-built-up").values()) == {None}
    path = ghsl_utm_path(data_dir, "hyderabad")
    path.parent.mkdir(parents=True)
    first = np.array([[100.0, 200.0], [np.nan, 0.0]], dtype=np.float32)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=2,
        height=2,
        count=2,
        dtype="float32",
        crs=HYDERABAD_UTM,
        transform=_origin(HYDERABAD_UTM, 100),
        nodata=np.nan,
    ) as dst:
        for i, (year, band) in enumerate(((1975, first), (2020, first * 3)), start=1):
            dst.write(band, i)
            dst.set_band_description(i, f"{year} (derived)")
    totals = epochs("ghsl-built-up")
    assert (totals["1975"], totals["2020"], totals["1990"]) == (300.0, 900.0, None)
    assert set(epochs("landsat-true-colour").values()) == {None}

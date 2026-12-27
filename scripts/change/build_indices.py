"""Rasters for change statistics on the EPSG:32644 grids.

    just indices
    uv run --project backend --group ingest python -m scripts.change.build_indices

Needs `just lakes` (scene list and 30 m grid) and `just rasters` (GHSL COG).

Steps (recorded in data/runs/<utc>-change-indices.json):
  1. Per lake epoch, exactly the scenes of the latest lake run: red, green, nir08 and
     qa_pixel on the 30 m grid; QA-masked per-scene NDVI and NDWI; per-pixel median of
     clear observations -> 2-band float32 COG in data/processed/change/
  2. GHSL BUILT-S, all 12 epochs: sum-preserving resampling from the native 100 m Mollweide
     grid to a 100 m EPSG:32644 grid aligned with the 30 m grid -> 12-band float32 COG

The water class comes from the lake-epoch MNDWI masks, which separate water from built-up
surfaces better than NDWI; NDWI is stored alongside for reference and not reported.
"""

from __future__ import annotations

import argparse
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.geospatial.change import (  # noqa: E402
    nanmedian_stack,
    ndvi,
    ndwi,
    resample_sum_preserving,
)
from app.geospatial.lakes import clear_mask, surface_reflectance  # noqa: E402
from app.geospatial.projection import HYDERABAD_UTM  # noqa: E402
from app.services.changes import GHSL_UTM_M, change_paths  # noqa: E402
from app.services.inspect import raster_paths  # noqa: E402
from app.services.lakes import load_lake_stats  # noqa: E402
from app.services.registry import Registry  # noqa: E402
from scripts.lib.run_manifest import RunManifest  # noqa: E402
from scripts.tiles.build_basemap import DATA  # noqa: E402
from scripts.water.build_lakes import (  # noqa: E402
    COLLECTION,
    GDAL_HTTP,
    STAC_URL,
    read_band,
    utm_grid,
)

MEDIAN_ROWS = 128


def scene_indices(
    item: Any, transform: rasterio.Affine, width: int, height: int
) -> tuple[np.ndarray, np.ndarray]:
    """NDVI and NDWI for one scene as float16, NaN where QA rejects the pixel."""
    qa = read_band(item.assets["qa_pixel"].href, transform, width, height)
    ok = clear_mask(qa) & (qa != 0)
    red, green, nir = (
        surface_reflectance(read_band(item.assets[b].href, transform, width, height))
        for b in ("red", "green", "nir08")
    )
    v, w = ndvi(nir, red), ndwi(green, nir)
    v[~ok] = np.nan
    w[~ok] = np.nan
    return v.astype(np.float16), w.astype(np.float16)


def median_indices(
    items: list[Any], transform: rasterio.Affine, width: int, height: int
) -> np.ndarray:
    with rasterio.Env(**GDAL_HTTP), ThreadPoolExecutor(max_workers=6) as pool:
        pairs = list(pool.map(lambda i: scene_indices(i, transform, width, height), items))
    out = np.full((2, height, width), np.nan, dtype=np.float32)
    for band in range(2):
        stack = np.stack([p[band] for p in pairs])
        for row in range(0, height, MEDIAN_ROWS):
            out[band, row : row + MEDIAN_ROWS] = nanmedian_stack(stack[:, row : row + MEDIAN_ROWS])
        del stack
    return out


def write_float_cog(
    path: Path,
    bands: np.ndarray,
    transform: rasterio.Affine,
    descriptions: list[str],
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="COG",
        width=bands.shape[2],
        height=bands.shape[1],
        count=bands.shape[0],
        dtype="float32",
        crs=HYDERABAD_UTM,
        transform=transform,
        nodata=float("nan"),
        compress="deflate",
        predictor=3,
    ) as dst:
        dst.write(bands.astype(np.float32))
        for index, text in enumerate(descriptions, start=1):
            dst.set_band_description(index, text)


def build_landsat_indices(
    run: RunManifest, city_id: str, bbox: tuple[float, float, float, float]
) -> None:
    import planetary_computer
    import pystac_client

    lakes = load_lake_stats(DATA, city_id)
    if lakes is None:
        raise SystemExit("Lake epochs are missing. Run `just lakes` first.")
    transform, width, height = utm_grid(bbox)
    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace)
    paths = change_paths(DATA, city_id)
    run.parameters["indices"] = {"grid": {"width": width, "height": height}, "epochs": []}
    for epoch in lakes["epochs"]:
        ids = [s["id"] for s in epoch["scenes"]]
        items = sorted(
            catalog.search(collections=[COLLECTION], ids=ids).items(), key=lambda i: i.id
        )
        if len(items) != len(ids):
            raise SystemExit(f"{epoch['id']}: {len(ids) - len(items)} lake scenes not found")
        print(f"  {epoch['id']}: {len(items)} scenes")
        bands = median_indices(items, transform, width, height)
        out = paths.indices(epoch["id"])
        write_float_cog(out, bands, transform, ["NDVI median", "NDWI (McFeeters) median"])
        observed = float(np.isfinite(bands[0]).mean())
        run.parameters["indices"]["epochs"].append(
            {
                "id": epoch["id"],
                "scene_ids": ids,
                "observed_fraction": round(observed, 4),
                "ndvi_mean": round(float(np.nanmean(bands[0])), 4),
            }
        )
        run.add_output(out)


def build_ghsl_utm(run: RunManifest, city_id: str, bbox: tuple[float, float, float, float]) -> None:
    source = raster_paths(DATA, city_id).ghsl_built_s
    if not source.is_file():
        raise SystemExit("GHSL COG is missing. Run `just rasters` first.")
    fine, width, height = utm_grid(bbox)
    scale = GHSL_UTM_M / abs(fine.a)
    transform = rasterio.Affine(GHSL_UTM_M, 0, fine.c, 0, -GHSL_UTM_M, fine.f)
    shape = (math.ceil(height / scale), math.ceil(width / scale))
    totals: list[dict[str, Any]] = []
    with rasterio.open(source) as src:
        bands = np.stack(
            [
                resample_sum_preserving(
                    src.read(b),
                    src.transform,
                    src.crs.to_string(),
                    transform,
                    HYDERABAD_UTM,
                    shape,
                    src_nodata=src.nodata,
                )
                for b in range(1, src.count + 1)
            ]
        )
        descriptions = [src.descriptions[b] or f"band {b + 1}" for b in range(src.count)]
    for desc, band in zip(descriptions, bands, strict=True):
        totals.append({"band": desc, "built_up_km2": round(float(np.nansum(band)) / 1e6, 3)})
    out = change_paths(DATA, city_id).ghsl_utm
    write_float_cog(out, bands, transform, descriptions)
    run.parameters["ghsl_utm"] = {
        "cell_m": GHSL_UTM_M,
        "shape": list(shape),
        "resampling": "density per m2, area-weighted average, times target cell area",
        "totals": totals,
    }
    run.add_output(out)
    print(f"  {out.relative_to(DATA)}: {len(descriptions)} epochs on {shape[1]}x{shape[0]}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city", default="hyderabad")
    parser.add_argument("--only", choices=["landsat", "ghsl"], action="append", default=None)
    args = parser.parse_args()
    try:
        import pystac_client
    except ImportError as exc:
        raise SystemExit("Run `just setup-ingest` first (STAC libraries).") from exc

    registry = Registry.load(DATA)
    city = registry.city(args.city)
    if city is None:
        raise SystemExit(f"Unknown city {args.city}")
    bbox = (city.bbox.west, city.bbox.south, city.bbox.east, city.bbox.north)
    only = set(args.only or ["landsat", "ghsl"])
    run = RunManifest(
        pipeline="change-indices",
        command=sys.argv,
        parameters={"city_id": city.id, "bbox": list(bbox)},
    )
    run.tools["rasterio"] = rasterio.__version__
    run.tools["gdal"] = rasterio.__gdal_version__
    run.tools["pystac_client"] = pystac_client.__version__
    if "landsat" in only:
        print("1/2 Landsat NDVI and NDWI medians")
        build_landsat_indices(run, city.id, bbox)
    if "ghsl" in only:
        print("2/2 GHSL built-up, sum-preserving to EPSG:32644")
        build_ghsl_utm(run, city.id, bbox)
    for ds_id in ("dejaview_lake_epochs", "ghsl_built_s_r2023a"):
        entry = registry.dataset(ds_id)
        if entry is not None:
            run.attribution.append(entry.attribution)
    run.notes.append(f"Built {date.today().isoformat()}")
    path = run.write()
    print(f"Run manifest: {path.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

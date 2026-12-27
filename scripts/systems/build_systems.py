"""Current-system rasters for the Invisible City: surface temperature and modelled residents.

    just systems
    uv run --project backend --group ingest python -m scripts.systems.build_systems

Needs `just setup-ingest`.

Steps (recorded in data/runs/<utc>-systems.json):
  1. Land-surface temperature: Landsat 8/9 Collection 2 Level-2 scenes from April-May of
     the latest year that has any with scene cloud cover under 10%; the scene with the most
     QA-clear study-area pixels is used (later date on ties). ST_B10 -> degrees C on the
     30 m EPSG:32644 grid, masked by QA_PIXEL and ST_QA -> float COG, metadata JSON and a
     fixed-ramp raster PMTiles (bilinear, display only)
  2. GHS-POP R2023A 2020: tile R7_C26 clipped on the native 100 m Mollweide grid -> COG;
     sum-preserving resampling onto the same 30 m grid for ward totals -> COG; fixed-ramp
     raster PMTiles from the native cells (nearest)
"""

from __future__ import annotations

import argparse
import json
import sys
import zipfile
from datetime import UTC, date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import rasterio
from rasterio.warp import Resampling

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.geospatial.change import resample_sum_preserving  # noqa: E402
from app.geospatial.display import LST_STOPS, POPULATION_STOPS, ramp_rgba  # noqa: E402
from app.geospatial.heat import (  # noqa: E402
    MAX_UNCERTAINTY_K,
    summarise,
    surface_temperature_c,
    uncertainty_k,
)
from app.geospatial.lakes import clear_mask  # noqa: E402
from app.geospatial.projection import HYDERABAD_UTM  # noqa: E402
from app.services.registry import Registry  # noqa: E402
from app.services.systems import (  # noqa: E402
    LST_DATASET_ID,
    POPULATION_DATASET_ID,
    POPULATION_YEAR,
    systems_paths,
)
from scripts.change.build_indices import write_float_cog  # noqa: E402
from scripts.imagery.build_timeline import tile_pmtiles, write_rgba_cog  # noqa: E402
from scripts.ingestion.download import download, resolve_entry  # noqa: E402
from scripts.lib.run_manifest import RunManifest  # noqa: E402
from scripts.rasters.build_inspect import ghsl_tiles, native_window  # noqa: E402
from scripts.tiles.build_basemap import DATA  # noqa: E402
from scripts.water.build_lakes import (  # noqa: E402
    COLLECTION,
    GDAL_HTTP,
    REPROJECTED,
    STAC_URL,
    read_band,
    utm_grid,
)

HEAT_MONTHS = (4, 5)
"""April-May: the hottest, driest weeks before the monsoon, with the clearest skies."""
HEAT_PLATFORMS = ["landsat-8", "landsat-9"]
MAX_HEAT_SCENE_CLOUD = 10
FIRST_HEAT_YEAR = 2013
IST = timezone(timedelta(hours=5, minutes=30))

POP_BASE = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A"
POP_NAME = "GHS_POP_E{year}_GLOBE_R2023A_54009_100_V1_0"

TILES = {
    "lst": DATA / "tiles" / "{city}-lst.pmtiles",
    "population": DATA / "tiles" / "{city}-population.pmtiles",
}


def tile_path(kind: str, city_id: str) -> Path:
    return Path(str(TILES[kind]).format(city=city_id))


# --- surface temperature ----------------------------------------------------------------


def heat_candidates(catalog: Any, bbox: tuple[float, ...]) -> tuple[int, list[Any]]:
    """Scenes of the latest April-May season that has any under the cloud limit."""
    for year in range(date.today().year, FIRST_HEAT_YEAR - 1, -1):
        items = list(
            catalog.search(
                collections=[COLLECTION],
                bbox=list(bbox),
                datetime=f"{year}-{HEAT_MONTHS[0]:02d}-01/{year}-{HEAT_MONTHS[-1]:02d}-31",
                query={
                    "eo:cloud_cover": {"lt": MAX_HEAT_SCENE_CLOUD},
                    "platform": {"in": HEAT_PLATFORMS},
                },
            ).items()
        )
        if items:
            return year, sorted(items, key=lambda i: (i.datetime, i.id))
    raise SystemExit("No clear April-May Landsat 8/9 scene found over the study area.")


def clear_fraction(item: Any, transform: rasterio.Affine, width: int, height: int) -> float:
    qa = read_band(item.assets["qa_pixel"].href, transform, width, height)
    return float((clear_mask(qa) & (qa != 0)).mean())


def build_heat(run: RunManifest, city_id: str, bbox: tuple[float, float, float, float]) -> None:
    import planetary_computer
    import pystac_client

    transform, width, height = utm_grid(bbox)
    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace)
    year, items = heat_candidates(catalog, bbox)
    with rasterio.Env(**GDAL_HTTP):
        scored = [(clear_fraction(i, transform, width, height), i) for i in items]
        for fraction, item in scored:
            print(f"  {item.id}: {fraction:.1%} clear")
        fraction, item = max(scored, key=lambda s: (s[0], s[1].datetime))
        st = read_band(item.assets["lwir11"].href, transform, width, height)
        st_qa = read_band(item.assets["qa"].href, transform, width, height)
        qa = read_band(item.assets["qa_pixel"].href, transform, width, height)
    celsius = surface_temperature_c(st)
    uncertainty = uncertainty_k(st_qa.astype(np.int16))
    keep = clear_mask(qa) & (qa != 0) & np.isfinite(uncertainty)
    keep &= np.nan_to_num(uncertainty, nan=np.inf) <= MAX_UNCERTAINTY_K
    celsius[~keep] = np.nan

    paths = systems_paths(DATA, city_id)
    write_float_cog(
        paths.lst, celsius[np.newaxis], transform, [f"Land-surface temperature (C), {item.id}"]
    )
    acquired: datetime = item.datetime.astimezone(UTC)
    observed = float(np.isfinite(celsius).mean())
    stats = summarise(celsius)
    meta = {
        "scene_id": item.id,
        "platform": item.properties["platform"],
        "acquired": acquired.isoformat(),
        "local_time": f"{acquired.astimezone(IST):%H:%M} IST",
        "scene_cloud_cover": item.properties["eo:cloud_cover"],
        "observed_fraction": round(observed, 4),
        "stats": stats,
        "uncertainty_median_k": round(float(np.nanmedian(uncertainty[keep])), 2),
        "season": {"year": year, "months": list(HEAT_MONTHS)},
        "candidates": [
            {
                "id": i.id,
                "clear_fraction": round(f, 4),
                "cloud_cover": i.properties["eo:cloud_cover"],
            }
            for f, i in scored
        ],
    }
    paths.lst_meta.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(
        f"  chose {item.id} ({acquired:%Y-%m-%d} {meta['local_time']}): "
        f"{observed:.1%} kept, median {stats['median']} C, p2-p98 {stats['p2']}-{stats['p98']} C"
    )

    display = DATA / "processed" / "imagery" / f"{city_id}-lst-display.tif"
    write_rgba_cog(display, ramp_rgba(celsius, LST_STOPS), HYDERABAD_UTM, transform)
    tiles = tile_path("lst", city_id)
    run.parameters["tiles"][tiles.name] = tile_pmtiles(
        display, tiles, resampling=Resampling.bilinear, tile_format="PNG"
    )
    for path in (paths.lst, paths.lst_meta, tiles):
        run.add_output(path)
    run.parameters["heat"] = meta | {
        "formula": "ST_B10 * 0.00341802 + 149.0 - 273.15",
        "max_uncertainty_k": MAX_UNCERTAINTY_K,
        "ramp_c": [s[0] for s in LST_STOPS],
        "grid": {"width": width, "height": height, "crs": HYDERABAD_UTM},
    }
    day = acquired.date().isoformat()
    run.produces.append({"dataset_id": LST_DATASET_ID, "date_range": {"start": day, "end": day}})


# --- modelled population -----------------------------------------------------------------


def build_population(
    run: RunManifest, registry: Registry, city_id: str, bbox: tuple[float, float, float, float]
) -> None:
    resolve_entry(POPULATION_DATASET_ID, registry)
    tiles = ghsl_tiles(bbox)
    if len(tiles) != 1:
        raise SystemExit(f"bbox spans GHSL tiles {sorted(tiles)}; mosaicking is not implemented")
    (row, col) = next(iter(tiles))
    name = POP_NAME.format(year=POPULATION_YEAR)
    url = (
        f"{POP_BASE}/GHS_POP_E{POPULATION_YEAR}_GLOBE_R2023A_54009_100/V1-0/tiles/"
        f"{name}_R{row}_C{col}.zip"
    )
    raw = DATA / "raw" / "ghsl" / f"{name}_R{row}_C{col}.zip"
    head = httpx.head(url, timeout=30, follow_redirects=True)
    head.raise_for_status()
    if not raw.is_file() or raw.stat().st_size != int(head.headers["content-length"]):
        print(f"  downloading {raw.name} ({int(head.headers['content-length']) / 1e6:.0f} MB)")
        download(url, raw)
    snapshot = parsedate_to_datetime(head.headers["last-modified"]).date().isoformat()
    run.add_input(raw, source_id=POPULATION_DATASET_ID, url=url, snapshot_date=snapshot)

    with zipfile.ZipFile(raw) as zf:
        tif = next(n for n in zf.namelist() if n.lower().endswith(".tif"))
    with rasterio.open(f"/vsizip/{raw.as_posix()}/{tif}") as src:
        window = native_window(src, bbox)
        nodata = src.nodata if src.nodata is not None else -200.0
        native = src.read(1, window=window, boundless=True, fill_value=nodata).astype(np.float32)
        native_tf = src.window_transform(window)
        native_crs = src.crs.to_string()
    native[native == nodata] = np.nan

    paths = systems_paths(DATA, city_id)
    paths.directory.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        paths.population_native,
        "w",
        driver="COG",
        width=native.shape[1],
        height=native.shape[0],
        count=1,
        dtype="float32",
        crs=native_crs,
        transform=native_tf,
        nodata=float("nan"),
        compress="deflate",
        predictor=3,
    ) as dst:
        dst.write(native, 1)
        dst.set_band_description(1, f"GHS-POP {POPULATION_YEAR} residents per cell (modelled)")

    transform, width, height = utm_grid(bbox)
    utm = resample_sum_preserving(
        native, native_tf, native_crs, transform, HYDERABAD_UTM, (height, width)
    )
    write_float_cog(
        paths.population,
        utm[np.newaxis],
        transform,
        [f"GHS-POP {POPULATION_YEAR} residents per 30 m cell (modelled, sum-preserving)"],
    )
    native_total = float(np.nansum(native))
    utm_total = float(np.nansum(utm))
    print(
        f"  native clip {native_total:,.0f} residents, 30 m grid {utm_total:,.0f} "
        "(the native clip is the bbox's Mollweide envelope plus one cell, larger than the grid)"
    )

    display = DATA / "processed" / "imagery" / f"{city_id}-population-display.tif"
    write_rgba_cog(
        display, ramp_rgba(native, POPULATION_STOPS, clear_below=True), native_crs, native_tf
    )
    tiles_out = tile_path("population", city_id)
    run.parameters["tiles"][tiles_out.name] = tile_pmtiles(
        display, tiles_out, resampling=Resampling.nearest, tile_format="PNG"
    )
    for path in (paths.population_native, paths.population, tiles_out):
        run.add_output(path)
    run.parameters["population"] = {
        "tile": f"R{row}_C{col}",
        "epoch": POPULATION_YEAR,
        "native_crs": native_crs,
        "native_total": round(native_total),
        "utm30_total": round(utm_total),
        "resampling": "density per m2, area-weighted average, times target cell area",
        "ramp_per_ha": [s[0] for s in POPULATION_STOPS],
    }
    run.produces.append(
        {
            "dataset_id": POPULATION_DATASET_ID,
            "date_range": {"start": f"{POPULATION_YEAR}-01-01", "end": f"{POPULATION_YEAR}-12-31"},
        }
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city", default="hyderabad")
    parser.add_argument("--only", choices=["heat", "population"], action="append", default=None)
    args = parser.parse_args()
    try:
        import pmtiles  # noqa: F401
        import pystac_client
    except ImportError as exc:
        raise SystemExit("Run `just setup-ingest` first (STAC and PMTiles libraries).") from exc

    registry = Registry.load(DATA)
    city = registry.city(args.city)
    if city is None:
        raise SystemExit(f"Unknown city {args.city}")
    bbox = (city.bbox.west, city.bbox.south, city.bbox.east, city.bbox.north)
    only = set(args.only or ["heat", "population"])
    run = RunManifest(
        pipeline="systems",
        command=sys.argv,
        parameters={"city_id": city.id, "bbox": list(bbox), "tiles": {}},
    )
    run.tools["rasterio"] = rasterio.__version__
    run.tools["gdal"] = rasterio.__gdal_version__
    run.tools["pystac_client"] = pystac_client.__version__
    if "heat" in only:
        print("1/2 Land-surface temperature")
        build_heat(run, city.id, bbox)
    if "population" in only:
        print("2/2 GHS-POP modelled residents")
        build_population(run, registry, city.id, bbox)
    for ds_id in (LST_DATASET_ID, POPULATION_DATASET_ID):
        entry = registry.dataset(ds_id)
        if entry is not None and entry.attribution not in run.attribution:
            run.attribution.append(entry.attribution)
    if REPROJECTED:
        run.notes.append(f"Reprojected with nearest neighbour: {sorted(REPROJECTED)}")
    run.notes.append(f"Built {date.today().isoformat()}")
    run.notes.append("Display tiles only: Web Mercator resampling is never used for measurement.")
    path = run.write()
    print(f"Run manifest: {path.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

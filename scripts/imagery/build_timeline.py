"""Raster epochs for the Time Machine, tiled to raster PMTiles.

    just timeline
    uv run --project backend --group ingest python -m scripts.imagery.build_timeline

Needs `just lakes` (scene list and grid) and `just rasters` (GHSL and WorldCover COGs).

Steps (recorded in data/runs/<utc>-timeline-tiles.json):
  1. Landsat true colour per lake epoch: exactly the scenes of the latest lake run, red,
     green, blue and qa_pixel on the 30 m EPSG:32644 grid, per-pixel median of clear
     observations, one fixed stretch -> RGB COG in data/processed/imagery/
  2. GHSL BUILT-S epochs -> RGBA (amber, violet for projections), native grid
  3. ESA WorldCover 2020 and 2021 -> product palette, native grid
  4. Each image -> Web Mercator for display (bilinear for imagery, nearest for classes and
     model cells) -> MBTiles with overviews (GDAL) -> PMTiles in data/tiles/

Display tiles are never measured. Statistics are computed from the source grids.
"""

from __future__ import annotations

import argparse
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import rasterio.shutil
from rasterio.enums import ColorInterp
from rasterio.vrt import WarpedVRT
from rasterio.warp import Resampling

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.geospatial.display import (  # noqa: E402
    AMBER,
    VIOLET,
    WORLDCOVER_PALETTE,
    built_up_rgba,
    categorical_rgba,
    median_composite,
    stretch_to_byte,
)
from app.geospatial.lakes import clear_mask, surface_reflectance  # noqa: E402
from app.geospatial.projection import HYDERABAD_UTM  # noqa: E402
from app.services.inspect import raster_paths  # noqa: E402
from app.services.lakes import load_lake_stats  # noqa: E402
from app.services.registry import Registry  # noqa: E402
from app.services.timeline import WEB_MERCATOR, series_configs  # noqa: E402
from scripts.lib.run_manifest import RunManifest  # noqa: E402
from scripts.tiles.build_basemap import DATA  # noqa: E402
from scripts.water.build_lakes import (  # noqa: E402
    COLLECTION,
    GDAL_HTTP,
    STAC_URL,
    read_band,
    utm_grid,
)

TRUE_COLOUR_ID = "dejaview_landsat_true_colour"
RGB_BANDS = ("red", "green", "blue")
MEDIAN_ROWS = 128
"""Rows per median chunk; keeps memory flat for the 24-scene epoch."""


# --- tiling ----------------------------------------------------------------------------


def write_rgba_cog(path: Path, rgba: np.ndarray, crs: Any, transform: rasterio.Affine) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="COG",
        width=rgba.shape[2],
        height=rgba.shape[1],
        count=4,
        dtype="uint8",
        crs=crs,
        transform=transform,
        compress="deflate",
    ) as dst:
        dst.write(rgba)
        dst.colorinterp = [ColorInterp.red, ColorInterp.green, ColorInterp.blue, ColorInterp.alpha]


def tile_pmtiles(
    src_path: Path, out: Path, *, resampling: Resampling, tile_format: str
) -> dict[str, Any]:
    """Display tiles in Web Mercator. RGB sources use nodata 0 as transparency, RGBA sources
    their alpha band."""
    from pmtiles.convert import mbtiles_to_pmtiles

    out.parent.mkdir(parents=True, exist_ok=True)
    mbtiles = out.with_suffix(".mbtiles")
    mbtiles.unlink(missing_ok=True)
    with rasterio.open(src_path) as src:
        alpha = {"add_alpha": True} if src.count == 3 else {"src_alpha": 4, "dst_alpha": 4}
        with WarpedVRT(src, crs=WEB_MERCATOR, resampling=resampling, **alpha) as vrt:
            rasterio.shutil.copy(
                vrt,
                mbtiles,
                driver="MBTiles",
                TILE_FORMAT=tile_format,
                QUALITY="82",
                ZOOM_LEVEL_STRATEGY="UPPER",
                RESAMPLING=resampling.name.upper(),
                NAME=out.stem,
            )
    with rasterio.open(mbtiles, "r+") as dst:
        size = max(dst.width, dst.height)
        factors = []
        while size / (2 ** (len(factors) + 1)) > 256:
            factors.append(2 ** (len(factors) + 1))
        if factors:
            overview = Resampling.average if resampling != Resampling.nearest else resampling
            dst.build_overviews(factors, overview)
        info = {"width": dst.width, "height": dst.height, "overviews": len(factors)}
    out.unlink(missing_ok=True)
    mbtiles_to_pmtiles(str(mbtiles), str(out), None)
    mbtiles.unlink()
    return info | {"format": tile_format, "resampling": resampling.name}


# --- Landsat true colour ---------------------------------------------------------------


def true_colour(
    items: list[Any], transform: rasterio.Affine, width: int, height: int
) -> np.ndarray:
    def qa(item: Any) -> np.ndarray:
        band = read_band(item.assets["qa_pixel"].href, transform, width, height)
        return clear_mask(band) & (band != 0)

    with rasterio.Env(**GDAL_HTTP), ThreadPoolExecutor(max_workers=6) as pool:
        clear = list(pool.map(qa, items))
        out = np.zeros((3, height, width), dtype=np.uint8)
        for index, name in enumerate(RGB_BANDS):

            def read(pair: tuple[Any, np.ndarray], name: str = name) -> np.ndarray:
                item, ok = pair
                dn = read_band(item.assets[name].href, transform, width, height)
                dn[~ok] = 0
                return dn

            stack = np.stack(list(pool.map(read, zip(items, clear, strict=True))))
            print(f"    {name}: {len(items)} scenes")
            for row in range(0, height, MEDIAN_ROWS):
                chunk = surface_reflectance(stack[:, row : row + MEDIAN_ROWS])
                out[index, row : row + MEDIAN_ROWS] = stretch_to_byte(median_composite(chunk))
            del stack
    return out


def build_true_colour(
    run: RunManifest, registry: Registry, city_id: str, bbox: tuple[float, float, float, float]
) -> list[tuple[Path, Path]]:
    import planetary_computer
    import pystac_client

    lakes = load_lake_stats(DATA, city_id)
    if lakes is None:
        raise SystemExit("Lake epochs are missing. Run `just lakes` first.")
    cfg = next(c for c in series_configs(DATA) if c.dataset_id == TRUE_COLOUR_ID)
    transform, width, height = utm_grid(bbox)
    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace)
    outputs: list[tuple[Path, Path]] = []
    all_dates: list[str] = []
    run.parameters["true_colour"] = {"epochs": [], "grid": {"width": width, "height": height}}
    for epoch in lakes["epochs"]:
        target = next((e for e in cfg.epochs if e.id == epoch["id"]), None)
        if target is None:
            continue
        ids = [s["id"] for s in epoch["scenes"]]
        items = sorted(
            catalog.search(collections=[COLLECTION], ids=ids).items(), key=lambda i: i.id
        )
        if len(items) != len(ids):
            raise SystemExit(f"{epoch['id']}: {len(ids) - len(items)} lake scenes not found")
        print(f"  {epoch['id']}: {len(items)} scenes")
        rgb = true_colour(items, transform, width, height)
        cog = DATA / "processed" / "imagery" / f"{city_id}-landsat-{epoch['id']}.tif"
        cog.parent.mkdir(parents=True, exist_ok=True)
        with rasterio.open(
            cog,
            "w",
            driver="COG",
            width=width,
            height=height,
            count=3,
            dtype="uint8",
            crs=HYDERABAD_UTM,
            transform=transform,
            nodata=0,
            compress="deflate",
        ) as dst:
            dst.write(rgb)
        run.add_output(cog)
        outputs.append((cog, DATA / target.path))
        all_dates.extend(s["date"] for s in epoch["scenes"])
        run.parameters["true_colour"]["epochs"].append({"id": epoch["id"], "scene_ids": ids})
    if all_dates:
        run.produces.append(
            {
                "dataset_id": TRUE_COLOUR_ID,
                "date_range": {"start": min(all_dates), "end": max(all_dates)},
            }
        )
    return outputs


# --- GHSL and WorldCover ---------------------------------------------------------------


def build_ghsl(registry: Registry, city_id: str) -> list[tuple[Path, Path]]:
    paths = raster_paths(DATA, city_id)
    if not paths.ghsl_built_s.is_file():
        raise SystemExit("GHSL COG is missing. Run `just rasters` first.")
    cfg = next(c for c in series_configs(DATA) if c.id == "ghsl-built-up")
    entry = registry.dataset(cfg.dataset_id)
    assert entry is not None
    methods = {e.year: e.method for e in entry.epochs}
    outputs = []
    with rasterio.open(paths.ghsl_built_s) as src:
        for epoch in cfg.epochs:
            assert epoch.band is not None
            colour = VIOLET if methods.get(epoch.year) == "simulated" else AMBER
            rgba = built_up_rgba(src.read(epoch.band), src.nodata, colour)
            cog = DATA / "processed" / "imagery" / f"{city_id}-ghsl-{epoch.id}.tif"
            write_rgba_cog(cog, rgba, src.crs, src.transform)
            outputs.append((cog, DATA / epoch.path))
    return outputs


def build_worldcover(city_id: str) -> list[tuple[Path, Path]]:
    paths = raster_paths(DATA, city_id)
    cfg = next(c for c in series_configs(DATA) if c.id == "worldcover")
    outputs = []
    for epoch in cfg.epochs:
        source = paths.worldcover[epoch.year]
        if not source.is_file():
            raise SystemExit("WorldCover COGs are missing. Run `just rasters` first.")
        with rasterio.open(source) as src:
            rgba = categorical_rgba(src.read(1), WORLDCOVER_PALETTE)
            cog = DATA / "processed" / "imagery" / f"{city_id}-worldcover-{epoch.id}.tif"
            write_rgba_cog(cog, rgba, src.crs, src.transform)
        outputs.append((cog, DATA / epoch.path))
    return outputs


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city", default="hyderabad")
    parser.add_argument(
        "--only", choices=["landsat", "ghsl", "worldcover"], action="append", default=None
    )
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
    only = set(args.only or ["landsat", "ghsl", "worldcover"])

    run = RunManifest(
        pipeline="timeline-tiles",
        command=sys.argv,
        parameters={"city_id": city.id, "bbox": list(bbox), "tiles": {}},
    )
    run.tools["rasterio"] = rasterio.__version__
    run.tools["gdal"] = rasterio.__gdal_version__
    run.tools["pystac_client"] = pystac_client.__version__

    jobs: list[tuple[Path, Path, Resampling, str]] = []
    if "landsat" in only:
        print("1/4 Landsat true colour")
        jobs += [
            (c, t, Resampling.bilinear, "WEBP")
            for c, t in build_true_colour(run, registry, city.id, bbox)
        ]
    if "ghsl" in only:
        print("2/4 GHSL built-up")
        jobs += [(c, t, Resampling.nearest, "PNG") for c, t in build_ghsl(registry, city.id)]
    if "worldcover" in only:
        print("3/4 WorldCover")
        jobs += [(c, t, Resampling.nearest, "PNG") for c, t in build_worldcover(city.id)]

    print("4/4 Raster PMTiles")
    for cog, target, resampling, fmt in jobs:
        info = tile_pmtiles(cog, target, resampling=resampling, tile_format=fmt)
        print(f"  {target.relative_to(DATA)} ({target.stat().st_size / 1e6:.1f} MB)")
        run.parameters["tiles"][target.name] = info
        run.add_output(target)

    for ds_id in (TRUE_COLOUR_ID, "ghsl_built_s_r2023a", "esa_worldcover"):
        entry = registry.dataset(ds_id)
        if entry is not None and entry.attribution not in run.attribution:
            run.attribution.append(entry.attribution)
    run.notes.append(f"Built {date.today().isoformat()}")
    run.notes.append("Display tiles only: Web Mercator resampling is never used for measurement.")
    path = run.write()
    print(f"Run manifest: {path.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

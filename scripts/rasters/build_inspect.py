"""Point-inspection rasters: GHS-BUILT-S epochs and ESA WorldCover, clipped to the city.

    just rasters
    uv run --project backend --group ingest python -m scripts.rasters.build_inspect

Both products are clipped in their native grid (no resampling), so a point sample is the
value of the source cell. Area statistics that need EPSG:32644 cells are a Phase 5 job and
must use sum-preserving resampling for GHSL.

Steps (recorded in data/runs/<utc>-inspect-rasters.json):
  1. GHS-BUILT-S R2023A 100 m Mollweide tile covering the bbox, one zip per epoch (~16 MB)
  2. Window over the bbox (plus one cell) -> one multi-band COG, band n = epoch n
  3. ESA WorldCover 2020 (v100) and 2021 (v200) map COGs from Planetary Computer,
     streamed as windows over the bbox -> one COG per year
"""

from __future__ import annotations

import argparse
import sys
import zipfile
from datetime import date
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import rasterio
from rasterio.windows import Window, from_bounds

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.geospatial.projection import WGS84, get_transformer  # noqa: E402
from app.services.inspect import GHSL_BUILT_S_ID, WORLDCOVER_ID, raster_paths  # noqa: E402
from app.services.registry import Registry  # noqa: E402
from scripts.ingestion.download import download, resolve_entry  # noqa: E402
from scripts.lib.run_manifest import RunManifest  # noqa: E402
from scripts.tiles.build_basemap import DATA  # noqa: E402

GHSL_CRS = "ESRI:54009"
DOWNLOAD_ATTEMPTS = 3
GHSL_BASE = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_S_GLOBE_R2023A"
GHSL_NAME = "GHS_BUILT_S_E{year}_GLOBE_R2023A_54009_100_V1_0"
GHSL_TILE_M = 1_000_000
GHSL_ORIGIN = (-18_041_000, 9_000_000)
"""Upper-left corner of the GHSL 100 m tile grid (tiles R{row}_C{col}, 1-based)."""

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
WORLDCOVER_COLLECTION = "esa-worldcover"
GDAL_HTTP: dict[str, Any] = {
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "GDAL_HTTP_MERGE_CONSECUTIVE_RANGES": "YES",
    "GDAL_HTTP_MAX_RETRY": "4",
    "GDAL_HTTP_RETRY_DELAY": "2",
}


def ghsl_tiles(bbox: tuple[float, float, float, float]) -> set[tuple[int, int]]:
    tf = get_transformer(WGS84, GHSL_CRS)
    west, south, east, north = bbox
    xs, ys = tf.transform([west, west, east, east], [south, north, south, north])
    cols = {int((x - GHSL_ORIGIN[0]) // GHSL_TILE_M) + 1 for x in xs}
    rows = {int((GHSL_ORIGIN[1] - y) // GHSL_TILE_M) + 1 for y in ys}
    return {(r, c) for r in rows for c in cols}


def native_window(src: rasterio.DatasetReader, bbox: tuple[float, float, float, float]) -> Window:
    """Window covering the bbox in the raster's own CRS, padded by one cell, snapped to cells."""
    tf = get_transformer(WGS84, src.crs.to_string())
    west, south, east, north = bbox
    xs, ys = tf.transform([west, west, east, east], [south, north, south, north])
    win = from_bounds(min(xs), min(ys), max(xs), max(ys), src.transform)
    col0, row0 = int(np.floor(win.col_off)) - 1, int(np.floor(win.row_off)) - 1
    col1 = int(np.ceil(win.col_off + win.width)) + 1
    row1 = int(np.ceil(win.row_off + win.height)) + 1
    return Window.from_slices((row0, row1), (col0, col1), boundless=True)


def write_cog(
    path: Path,
    bands: list[np.ndarray],
    *,
    crs: Any,
    transform: rasterio.Affine,
    nodata: float,
    descriptions: list[str],
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="COG",
        width=bands[0].shape[1],
        height=bands[0].shape[0],
        count=len(bands),
        dtype=bands[0].dtype,
        crs=crs,
        transform=transform,
        nodata=nodata,
        compress="deflate",
    ) as dst:
        for i, (band, text) in enumerate(zip(bands, descriptions, strict=True), start=1):
            dst.write(band, i)
            dst.set_band_description(i, text)


def ghsl_epochs(registry: Registry) -> list[dict[str, Any]]:
    entry = resolve_entry(GHSL_BUILT_S_ID, registry)
    return [e.model_dump() for e in entry.epochs]


def build_ghsl(
    run: RunManifest,
    registry: Registry,
    bbox: tuple[float, float, float, float],
    out: Path,
) -> None:
    tiles = ghsl_tiles(bbox)
    if len(tiles) != 1:
        raise SystemExit(f"bbox spans GHSL tiles {sorted(tiles)}; mosaicking is not implemented")
    (row, col) = next(iter(tiles))
    bands: list[np.ndarray] = []
    labels: list[str] = []
    transform = crs = nodata = None
    for epoch in ghsl_epochs(registry):
        name = GHSL_NAME.format(year=epoch["year"])
        url = (
            f"{GHSL_BASE}/GHS_BUILT_S_E{epoch['year']}_GLOBE_R2023A_54009_100/V1-0/tiles/"
            f"{name}_R{row}_C{col}.zip"
        )
        raw = DATA / "raw" / "ghsl" / f"{name}_R{row}_C{col}.zip"
        head = httpx.head(url, timeout=30, follow_redirects=True)
        head.raise_for_status()
        if not raw.is_file() or raw.stat().st_size != int(head.headers["content-length"]):
            print(f"  GHS-BUILT-S {epoch['year']}")
            for attempt in range(1, DOWNLOAD_ATTEMPTS + 1):
                try:
                    download(url, raw)
                    break
                except httpx.TransportError as exc:
                    if attempt == DOWNLOAD_ATTEMPTS:
                        raise
                    print(f"  retrying after {type(exc).__name__} ({attempt}/{DOWNLOAD_ATTEMPTS})")
        with zipfile.ZipFile(raw) as zf:
            tif = next(n for n in zf.namelist() if n.lower().endswith(".tif"))
        with rasterio.open(f"/vsizip/{raw.as_posix()}/{tif}") as src:
            window = native_window(src, bbox)
            band = src.read(1, window=window, boundless=True, fill_value=src.nodata or 0)
            transform = src.window_transform(window)
            crs, nodata = src.crs, src.nodata
        bands.append(band)
        labels.append(f"{epoch['label']} ({epoch['method']})")
        snapshot = parsedate_to_datetime(head.headers["last-modified"]).date().isoformat()
        run.add_input(raw, source_id=GHSL_BUILT_S_ID, url=url, snapshot_date=snapshot)
    assert transform is not None and nodata is not None
    write_cog(out, bands, crs=crs, transform=transform, nodata=nodata, descriptions=labels)
    run.parameters["ghsl_built_s"] = {
        "tile": f"R{row}_C{col}",
        "crs": GHSL_CRS,
        "resolution_m": 100,
        "resampling": "none (native grid window)",
        "bands": labels,
    }


WORLDCOVER_QUALITY_BANDS = [
    "Sentinel-1 observations",
    "Sentinel-2 observations",
    "Invalid Sentinel-2 observations (%)",
]


def _clip(href: str, bbox: tuple[float, float, float, float], out: Path, labels: list[str]) -> None:
    with rasterio.Env(**GDAL_HTTP), rasterio.open(href) as src:
        window = native_window(src, bbox)
        nodata = src.nodata if src.nodata is not None else 0
        bands = [
            src.read(i, window=window, boundless=True, fill_value=nodata)
            for i in range(1, src.count + 1)
        ]
        write_cog(
            out,
            bands,
            crs=src.crs,
            transform=src.window_transform(window),
            nodata=nodata,
            descriptions=labels,
        )


def build_worldcover(
    run: RunManifest,
    bbox: tuple[float, float, float, float],
    outputs: dict[int, tuple[Path, Path]],
) -> None:
    import planetary_computer
    import pystac_client

    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace)
    items = list(catalog.search(collections=[WORLDCOVER_COLLECTION], bbox=list(bbox)).items())
    run.parameters["worldcover"] = {"collection": WORLDCOVER_COLLECTION, "items": []}
    for year, (map_out, quality_out) in outputs.items():
        chosen = [
            i for i in items if str(i.properties.get("start_datetime", "")).startswith(str(year))
        ]
        if len(chosen) != 1:
            raise SystemExit(
                f"WorldCover {year}: expected one tile over the bbox, found {len(chosen)}"
            )
        item = chosen[0]
        version = item.properties.get("esa_worldcover:product_version")
        print(f"  WorldCover {year}: {item.id}")
        _clip(
            item.assets["map"].href,
            bbox,
            map_out,
            [f"ESA WorldCover {year} v{version}"],
        )
        _clip(
            item.assets["input_quality"].href,
            bbox,
            quality_out,
            WORLDCOVER_QUALITY_BANDS,
        )
        run.parameters["worldcover"]["items"].append(
            {
                "year": year,
                "id": item.id,
                "map": item.assets["map"].href.split("?")[0],
                "input_quality": item.assets["input_quality"].href.split("?")[0],
                "version": version,
            }
        )
        run.add_output(map_out)
        run.add_output(quality_out)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city", default="hyderabad")
    args = parser.parse_args()
    try:
        import planetary_computer
        import pystac_client
    except ImportError as exc:
        raise SystemExit("Run `just setup-ingest` first (STAC client missing).") from exc

    registry = Registry.load(DATA)
    city = registry.city(args.city)
    if city is None:
        raise SystemExit(f"Unknown city {args.city}")
    resolve_entry(WORLDCOVER_ID, registry)
    bbox = (city.bbox.west, city.bbox.south, city.bbox.east, city.bbox.north)
    paths = raster_paths(DATA, city.id)

    run = RunManifest(
        pipeline="inspect-rasters",
        command=sys.argv,
        parameters={"city_id": city.id, "bbox": list(bbox)},
    )
    run.tools["rasterio"] = rasterio.__version__
    run.tools["pystac_client"] = pystac_client.__version__
    run.tools["planetary_computer"] = getattr(planetary_computer, "__version__", "unknown")

    print("1/2 GHS-BUILT-S R2023A")
    build_ghsl(run, registry, bbox, paths.ghsl_built_s)
    run.add_output(paths.ghsl_built_s)
    print("2/2 ESA WorldCover")
    build_worldcover(
        run,
        bbox,
        {year: (paths.worldcover[year], paths.worldcover_quality[year]) for year in (2020, 2021)},
    )

    for ds_id in (GHSL_BUILT_S_ID, WORLDCOVER_ID):
        entry = registry.dataset(ds_id)
        if entry is not None:
            run.attribution.append(entry.attribution)
    run.notes.append(f"Built {date.today().isoformat()}")
    run.notes.append("No resampling: every raster is a window of the source grid.")
    path = run.write()
    print(f"Run manifest: {path.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

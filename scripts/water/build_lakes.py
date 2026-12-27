"""Observed post-monsoon water extent epochs, per-lake statistics and vector tiles.

    just lakes
    uv run --project backend python -m scripts.water.build_lakes [--city hyderabad]

Needs `just setup-ingest` (STAC client) and `just tiles-basemap` (OSM lake polygons).

Steps (recorded in data/runs/<utc>-lake-epochs.json):
  1. Search Landsat C2 L2 on Planetary Computer per epoch (Oct-Dec, listed platforms)
  2. Stream green, swir16 and qa_pixel windows onto one 30 m EPSG:32644 grid, per day
  3. Median MNDWI composite per epoch; water / land / unobserved per pixel
  4. Named OSM water polygons -> lake footprints -> per-lake pixel statistics
  5. Polygonise each epoch's water to GeoJSONSeq, tippecanoe -> PMTiles
  6. JRC GSW v1.5 occurrence tile -> clipped, classed, polygonised -> PMTiles
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import rasterio
from rasterio import features
from rasterio.warp import Resampling, reproject
from rasterio.windows import Window

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.geospatial.lakes import (  # noqa: E402
    FOOTPRINT_MAX_DISTANCE_PX,
    MIN_CLEAR_OBS,
    UNOBSERVED,
    WATER,
    WATER_MNDWI_THRESHOLD,
    clear_mask,
    composite_water,
    lake_footprints,
    lake_pixel_stats,
    mndwi,
    surface_reflectance,
)
from app.geospatial.projection import (  # noqa: E402
    HYDERABAD_UTM,
    WGS84,
    get_transformer,
    transform_geometry,
)
from app.services.registry import Registry  # noqa: E402
from scripts.ingestion.download import download, resolve_entry  # noqa: E402
from scripts.lib.run_manifest import RunManifest  # noqa: E402
from scripts.tiles.build_basemap import DATA, container_path, docker, osm_ref  # noqa: E402

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
COLLECTION = "landsat-c2-l2"
BANDS = ("green", "swir16", "qa_pixel")
RESOLUTION_M = 30
SENSOR = "landsat-c2-l2-sr"
MAX_SCENE_CLOUD = 60
SEASON_MONTHS = (10, 11, 12)

EPOCHS: list[dict[str, Any]] = [
    {"id": "c1990", "label": "c. 1990", "years": (1988, 1992), "platforms": ["landsat-5"]},
    {"id": "c2005", "label": "c. 2005", "years": (2004, 2006), "platforms": ["landsat-5"]},
    {
        "id": "c2023",
        "label": "c. 2023",
        "years": (2022, 2024),
        "platforms": ["landsat-8", "landsat-9"],
    },
]
"""Landsat 7 is left out: scan-line-corrector gaps after May 2003 and orbit drift late in
the mission. Landsat 5 and 8/9 surface reflectance are treated as one 30 m sensor family."""

MIN_LAKE_AREA_M2 = 20_000
"""Named OSM water polygons below 2 ha (about 22 pixels) are not autopsied."""
MIN_POLYGON_PX = 2
"""Isolated single water pixels are dropped from the ghost-outline tiles only, not the stats."""
EXCLUDED_WATER = {"river", "canal", "stream", "ditch", "drain", "wastewater", "fountain"}

LAKE_DATASET_ID = "dejaview_lake_epochs"
JRC_ID = "jrc_gsw"
JRC_URL = (
    "https://s3.waw4-1.cloudferro.com/swift/v1/global-surface-water/download2024/"
    "Aggregated/VER1-5/occurrence/occurrence_{tile}_v1_5_2024.tif"
)
JRC_CLASSES = [
    (75, 101, "frequent", "Water in 75-100% of valid observations"),
    (25, 75, "intermittent", "Water in 25-75% of valid observations"),
    (5, 25, "occasional", "Water in 5-25% of valid observations"),
]

GDAL_HTTP: dict[str, Any] = {
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "GDAL_HTTP_MERGE_CONSECUTIVE_RANGES": "YES",
    "GDAL_HTTP_MULTIPLEX": "YES",
    "GDAL_HTTP_MAX_RETRY": "4",
    "GDAL_HTTP_RETRY_DELAY": "2",
}

TIPPECANOE_IMAGE = "dejaview/tippecanoe:2.79.0"
TIPPECANOE_DOCKERFILE = REPO_ROOT / "docker" / "tippecanoe.Dockerfile"


# --- grid -----------------------------------------------------------------------------


def utm_grid(bbox: tuple[float, float, float, float]) -> tuple[rasterio.Affine, int, int]:
    """30 m grid in EPSG:32644 covering the bbox, with pixel edges on the Landsat
    convention (odd multiples of 15 m) so native pixels are not resampled."""
    tf = get_transformer(WGS84, HYDERABAD_UTM)
    west, south, east, north = bbox
    xs, ys = tf.transform([west, west, east, east], [south, north, south, north])
    half = RESOLUTION_M / 2
    x0 = np.floor((min(xs) - half) / RESOLUTION_M) * RESOLUTION_M + half
    y1 = np.ceil((max(ys) - half) / RESOLUTION_M) * RESOLUTION_M + half
    width = int(np.ceil((max(xs) - x0) / RESOLUTION_M))
    height = int(np.ceil((y1 - min(ys)) / RESOLUTION_M))
    transform = rasterio.Affine(RESOLUTION_M, 0, x0, 0, -RESOLUTION_M, y1)
    return transform, width, height


# --- Landsat -------------------------------------------------------------------------


def search_epoch(catalog: Any, bbox: tuple[float, ...], epoch: dict[str, Any]) -> list[Any]:
    items: list[Any] = []
    for year in range(epoch["years"][0], epoch["years"][1] + 1):
        search = catalog.search(
            collections=[COLLECTION],
            bbox=list(bbox),
            datetime=f"{year}-{SEASON_MONTHS[0]:02d}-01/{year}-{SEASON_MONTHS[-1]:02d}-31",
            query={
                "eo:cloud_cover": {"lt": MAX_SCENE_CLOUD},
                "platform": {"in": epoch["platforms"]},
            },
        )
        items.extend(search.items())
    return sorted(items, key=lambda i: (i.datetime, i.id))


def _aligned(src: Any, transform: rasterio.Affine) -> bool:
    st = src.transform
    return (
        src.crs is not None
        and src.crs.to_string() == HYDERABAD_UTM
        and abs(st.a - transform.a) < 1e-6
        and abs(st.e - transform.e) < 1e-6
        and abs((st.c - transform.c) % RESOLUTION_M) < 1e-6
        and abs((st.f - transform.f) % RESOLUTION_M) < 1e-6
    )


def read_band(href: str, transform: rasterio.Affine, width: int, height: int) -> np.ndarray:
    """Read one band onto the target grid. Same CRS and pixel grid: a windowed copy.
    Otherwise nearest-neighbour reprojection (recorded in the run notes)."""
    with rasterio.open(href) as src:
        if _aligned(src, transform):
            col = round((transform.c - src.transform.c) / RESOLUTION_M)
            row = round((transform.f - src.transform.f) / -RESOLUTION_M)
            window = Window.from_slices((row, row + height), (col, col + width), boundless=True)
            return src.read(1, window=window, boundless=True, fill_value=0)
        out = np.zeros((height, width), dtype=np.uint16)
        reproject(
            source=rasterio.band(src, 1),
            destination=out,
            dst_transform=transform,
            dst_crs=HYDERABAD_UTM,
            resampling=Resampling.nearest,
            src_nodata=0,
            dst_nodata=0,
        )
        REPROJECTED.add(href.split("?")[0].rsplit("/", 1)[-1])
        return out


REPROJECTED: set[str] = set()


def observation(item: Any, transform: rasterio.Affine, width: int, height: int) -> np.ndarray:
    green, swir, qa = (read_band(item.assets[b].href, transform, width, height) for b in BANDS)
    index = mndwi(surface_reflectance(green), surface_reflectance(swir))
    index[~clear_mask(qa) | (qa == 0)] = np.nan
    return index


def write_raster(path: Path, array: np.ndarray, transform: rasterio.Affine, nodata: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="COG",
        width=array.shape[1],
        height=array.shape[0],
        count=1,
        dtype=array.dtype,
        crs=HYDERABAD_UTM,
        transform=transform,
        nodata=nodata,
        compress="deflate",
    ) as dst:
        dst.write(array, 1)


# --- OSM lakes ------------------------------------------------------------------------


def osm_lakes(gazetteer_seq: Path) -> list[dict[str, Any]]:
    from shapely.geometry import shape

    lakes: dict[str, dict[str, Any]] = {}
    for line in gazetteer_seq.read_text(encoding="utf-8").splitlines():
        line = line.strip().lstrip("\x1e")
        if not line:
            continue
        feat = json.loads(line)
        props = feat.get("properties", {})
        geom = feat.get("geometry")
        if not geom or geom["type"] not in {"Polygon", "MultiPolygon"}:
            continue
        is_water = props.get("natural") == "water" or props.get("landuse") in {
            "reservoir",
            "basin",
        }
        if not is_water or props.get("water") in EXCLUDED_WATER:
            continue
        name = props.get("name:en") or props.get("name")
        if not name:
            continue
        ref = osm_ref(feat.get("id", ""))
        utm = transform_geometry(shape(geom), WGS84, HYDERABAD_UTM)
        if not utm.is_valid:
            utm = utm.buffer(0)
        area = float(utm.area)
        if area < MIN_LAKE_AREA_M2 or ref in lakes:
            continue
        point = shape(geom).representative_point()
        lakes[ref] = {
            "id": ref,
            "osm_id": ref,
            "name": name,
            "lon": round(point.x, 6),
            "lat": round(point.y, 6),
            "osm_area_m2": round(area, 1),
            "geometry": utm,
        }
    return sorted(lakes.values(), key=lambda lake: -lake["osm_area_m2"])


# --- vectors and tiles --------------------------------------------------------------


def polygon_features(
    mask: np.ndarray, transform: rasterio.Affine, properties: dict[str, Any]
) -> Iterable[str]:
    from shapely.geometry import mapping, shape

    min_area = MIN_POLYGON_PX * RESOLUTION_M * RESOLUTION_M
    for geom, value in features.shapes(
        mask.astype(np.uint8), mask=mask, transform=transform, connectivity=8
    ):
        if value != 1:
            continue
        poly = shape(geom)
        if poly.area < min_area:
            continue
        wgs = transform_geometry(poly, HYDERABAD_UTM, WGS84)
        props = {**properties, "area_m2": round(poly.area)}
        yield json.dumps({"type": "Feature", "properties": props, "geometry": mapping(wgs)})


def ensure_tippecanoe() -> str:
    inspect = subprocess.run(
        ["docker", "image", "inspect", TIPPECANOE_IMAGE], capture_output=True, text=True
    )
    if inspect.returncode != 0:
        subprocess.run(
            [
                "docker",
                "build",
                "-f",
                str(TIPPECANOE_DOCKERFILE),
                "-t",
                TIPPECANOE_IMAGE,
                str(TIPPECANOE_DOCKERFILE.parent),
            ],
            check=True,
        )
    return TIPPECANOE_IMAGE


def tippecanoe(seq: Path, out: Path, layer: str, attribution: str) -> None:
    docker(
        TIPPECANOE_IMAGE,
        "-o",
        container_path(out),
        "--force",
        "-l",
        layer,
        "-Z",
        "8",
        "-z",
        "15",
        "--no-tiny-polygon-reduction",
        "--no-feature-limit",
        "--no-tile-size-limit",
        "--detect-shared-borders",
        f"--attribution={attribution}",
        "-P",
        container_path(seq),
    )


# --- JRC occurrence -----------------------------------------------------------------


def jrc_tile_name(lon: float, lat: float) -> str:
    """JRC 10x10 degree tiles are named by their north-west corner, e.g. 70E_20N."""
    west = int(np.floor(lon / 10) * 10)
    north = int(np.ceil(lat / 10) * 10)
    ew = f"{abs(west)}{'E' if west >= 0 else 'W'}"
    ns = f"{abs(north)}{'N' if north >= 0 else 'S'}"
    return f"{ew}_{ns}"


def jrc_occurrence(
    tile_path: Path, transform: rasterio.Affine, width: int, height: int
) -> np.ndarray:
    out = np.full((height, width), 255, dtype=np.uint8)
    with rasterio.open(tile_path) as src:
        reproject(
            source=rasterio.band(src, 1),
            destination=out,
            dst_transform=transform,
            dst_crs=HYDERABAD_UTM,
            resampling=Resampling.nearest,
            src_nodata=255,
            dst_nodata=255,
        )
    return out


# --- main -----------------------------------------------------------------------------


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
    resolve_entry("landsat_c2_l2", registry)
    jrc_entry = resolve_entry(JRC_ID, registry)
    bbox = (city.bbox.west, city.bbox.south, city.bbox.east, city.bbox.north)

    gazetteer_seq = DATA / "processed" / "osm" / f"{city.id}-gazetteer.geojsonseq"
    if not gazetteer_seq.is_file():
        raise SystemExit("OSM lake polygons are missing. Run `just tiles-basemap` first.")

    work = DATA / "processed" / "lakes"
    tiles = DATA / "tiles"
    work.mkdir(parents=True, exist_ok=True)
    transform, width, height = utm_grid(bbox)
    pixel_area = abs(transform.a * transform.e)

    run = RunManifest(
        pipeline="lake-epochs",
        command=sys.argv,
        parameters={
            "city_id": city.id,
            "bbox": list(bbox),
            "crs": HYDERABAD_UTM,
            "grid": {"transform": list(transform)[:6], "width": width, "height": height},
            "collection": COLLECTION,
            "bands": list(BANDS),
            "season_months": list(SEASON_MONTHS),
            "max_scene_cloud_pct": MAX_SCENE_CLOUD,
            "mndwi_threshold": WATER_MNDWI_THRESHOLD,
            "min_clear_obs": MIN_CLEAR_OBS,
            "footprint_max_distance_px": FOOTPRINT_MAX_DISTANCE_PX,
            "min_lake_area_m2": MIN_LAKE_AREA_M2,
            "epochs": [],
        },
        attribution=[
            "Landsat imagery courtesy of the U.S. Geological Survey",
            "Source: EC JRC/Google",
            "© OpenStreetMap contributors",
        ],
    )

    print("1-3/6 Landsat epochs")
    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace)
    composites = {}
    epoch_meta: list[dict[str, Any]] = []
    for epoch in EPOCHS:
        items = search_epoch(catalog, bbox, epoch)
        if len(items) < 3:
            raise SystemExit(f"{epoch['id']}: only {len(items)} scenes; refusing to composite")
        print(f"  {epoch['id']}: {len(items)} scenes")

        def load(item: Any) -> np.ndarray:
            obs = observation(item, transform, width, height)
            print(f"    {item.id}")
            return obs

        with rasterio.Env(**GDAL_HTTP), ThreadPoolExecutor(max_workers=6) as pool:
            observations = list(pool.map(load, items))
        comp = composite_water(observations)
        composites[epoch["id"]] = comp
        write_raster(work / f"{city.id}-{epoch['id']}-water.tif", comp.water, transform, UNOBSERVED)
        scenes = [
            {
                "id": i.id,
                "date": i.datetime.date().isoformat(),
                "platform": i.properties["platform"],
                "wrs": f"{i.properties['landsat:wrs_path']}/{i.properties['landsat:wrs_row']}",
                "cloud_cover": i.properties["eo:cloud_cover"],
            }
            for i in items
        ]
        observed = comp.water != UNOBSERVED
        epoch_meta.append(
            {
                "id": epoch["id"],
                "label": epoch["label"],
                "years": list(epoch["years"]),
                "months": list(SEASON_MONTHS),
                "sensor": SENSOR,
                "resolution_m": RESOLUTION_M,
                "scenes": scenes,
                "aoi_observed_fraction": round(float(observed.mean()), 4),
                "aoi_water_m2": float((comp.water == WATER).sum() * pixel_area),
            }
        )
        run.parameters["epochs"].append(
            {k: v for k, v in epoch_meta[-1].items() if k != "scenes"}
            | {"scene_ids": [s["id"] for s in scenes]}
        )

    print("4/6 Lake footprints and statistics")
    lakes = osm_lakes(gazetteer_seq)
    shapes = [(lake["geometry"], index + 1) for index, lake in enumerate(lakes)]
    lake_ids = features.rasterize(
        shapes, out_shape=(height, width), transform=transform, fill=0, dtype="int32"
    )
    footprints = lake_footprints(lake_ids, [c.water for c in composites.values()])
    write_raster(work / f"{city.id}-lake-footprints.tif", footprints, transform, 0)
    per_epoch = {
        eid: lake_pixel_stats(footprints, comp, len(lakes)) for eid, comp in composites.items()
    }
    lake_rows = []
    for index, lake in enumerate(lakes):
        stats = {eid: vars(per_epoch[eid][index]) for eid in composites}
        if all(s["footprint"] == 0 for s in stats.values()):
            continue
        lake_rows.append({k: v for k, v in lake.items() if k != "geometry"} | {"epochs": stats})
    processing = (
        f"Landsat Collection 2 Level-2 surface reflectance, {', '.join(SEASON_MONTHS_NAMES)} "
        f"scenes under {MAX_SCENE_CLOUD}% cloud; QA_PIXEL fill, cloud, dilated cloud, cirrus "
        f"and shadow masked; MNDWI (green - SWIR1)/(green + SWIR1); per-pixel median over "
        f"clear observations; water where median > {WATER_MNDWI_THRESHOLD:g} with at least "
        f"{MIN_CLEAR_OBS} clear observations; 30 m grid in EPSG:32644; areas are pixel counts "
        f"x {pixel_area:g} m2 inside a footprint anchored on the OSM lake polygon."
    )
    stats_path = work / f"{city.id}-lake-epochs.json"
    stats_path.write_text(
        json.dumps(
            {
                "city_id": city.id,
                "run_id": run.run_id,
                "pixel_area_m2": pixel_area,
                "processing": processing,
                "epochs": epoch_meta,
                "lakes": lake_rows,
            },
            indent=1,
        ),
        encoding="utf-8",
    )
    run.notes.append(f"{len(lake_rows)} named OSM lakes of at least {MIN_LAKE_AREA_M2} m2")

    print("5/6 Observed-extent vector tiles")
    ensure_tippecanoe()
    epoch_seq = work / f"{city.id}-lake-epochs.geojsonseq"
    with epoch_seq.open("w", encoding="utf-8") as fh:
        for meta in epoch_meta:
            props = {
                "epoch": meta["id"],
                "label": meta["label"],
                "year_start": meta["years"][0],
                "year_end": meta["years"][1],
            }
            for line in polygon_features(composites[meta["id"]].water == WATER, transform, props):
                fh.write(line + "\n")
    epoch_tiles = tiles / f"{city.id}-lake-epochs.pmtiles"
    tippecanoe(
        epoch_seq,
        epoch_tiles,
        "observed_extent",
        "Landsat imagery courtesy of the U.S. Geological Survey",
    )

    print("6/6 JRC Global Surface Water occurrence")
    centre_lon, centre_lat = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
    tile_name = jrc_tile_name(centre_lon, centre_lat)
    jrc_url = JRC_URL.format(tile=tile_name)
    jrc_raw = DATA / "raw" / "jrc" / f"occurrence_{tile_name}_v1_5_2024.tif"
    head = httpx.head(jrc_url, timeout=30, follow_redirects=True)
    head.raise_for_status()
    jrc_modified = parsedate_to_datetime(head.headers["last-modified"]).date().isoformat()
    if not jrc_raw.is_file() or jrc_raw.stat().st_size != int(head.headers["content-length"]):
        download(jrc_url, jrc_raw)
    occurrence = jrc_occurrence(jrc_raw, transform, width, height)
    write_raster(work / f"{city.id}-jrc-occurrence.tif", occurrence, transform, 255)
    jrc_seq = work / f"{city.id}-jrc-occurrence.geojsonseq"
    with jrc_seq.open("w", encoding="utf-8") as fh:
        valid = occurrence != 255
        for low, high, cls, label in JRC_CLASSES:
            mask = valid & (occurrence >= low) & (occurrence < high)
            props = {"class": cls, "label": label, "min_pct": low, "max_pct": min(high, 100)}
            for line in polygon_features(mask, transform, props):
                fh.write(line + "\n")
    jrc_tiles = tiles / f"{city.id}-jrc-occurrence.pmtiles"
    tippecanoe(jrc_seq, jrc_tiles, "occurrence", jrc_entry.attribution)

    run.tools["tippecanoe"] = TIPPECANOE_IMAGE
    run.tools["rasterio"] = rasterio.__version__
    run.tools["pystac_client"] = pystac_client.__version__
    run.add_input(gazetteer_seq, source_id="osm_geofabrik_southern_zone")
    run.add_input(jrc_raw, source_id=JRC_ID, url=jrc_url, snapshot_date=jrc_modified)
    run.add_output(stats_path)
    run.add_output(epoch_tiles)
    run.add_output(jrc_tiles)
    all_dates = [s["date"] for e in epoch_meta for s in e["scenes"]]
    run.produces.append(
        {
            "dataset_id": LAKE_DATASET_ID,
            "date_range": {"start": min(all_dates), "end": max(all_dates)},
        }
    )
    run.notes.append(f"Built {date.today().isoformat()}")
    if REPROJECTED:
        run.notes.append(
            "Not on the target pixel grid, reprojected nearest-neighbour: "
            + ", ".join(sorted(REPROJECTED))
        )
    else:
        run.notes.append("Every Landsat band was read as a grid-aligned window (no resampling).")
    path = run.write()
    print(f"Done. Run manifest: {path.relative_to(REPO_ROOT)}")
    return 0


SEASON_MONTHS_NAMES = [date(2000, m, 1).strftime("%B") for m in SEASON_MONTHS]

if __name__ == "__main__":
    raise SystemExit(main())

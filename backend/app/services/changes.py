"""Change statistics between lake epochs, city-wide and per OSM ward.

Reads rasters written by `just lakes` (water masks) and `just indices` (NDVI medians and
GHSL on a 100 m EPSG:32644 grid). Ward polygons come from PostGIS; without them only the
study-area totals are reported. Every area is a pixel count times the pixel area on an
EPSG:32644 grid; nothing is measured in Web Mercator or degrees.

Like with like: open water (MNDWI at 0) is compared for every pair, as in the lake
autopsies. Vegetation depends on an NDVI threshold, so it is compared only when both epochs
come from one instrument and were acquired at the same point of the post-monsoon season.
Built-up change always comes from GHSL, one model compared with itself.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import shapely
from numpy.typing import NDArray
from rasterio.features import rasterize
from shapely.geometry import mapping, shape

from app.core.confidence import (
    EpochEvidence,
    assess,
    score_observation_count,
    score_observation_quality,
    score_source_quality,
    score_spatial_resolution,
    score_temporal_coverage,
)
from app.geospatial.change import (
    BUILT_SHARE_BREAKS,
    CLASS_LABELS,
    GREEN_CLASS,
    GREEN_NDVI_THRESHOLD,
    NO_CLASS,
    SEASON_MAX_DAY_GAP,
    WATER_CLASS,
    ZonalTransitions,
    built_share_classes,
    class_areas_m2,
    classify,
    gained_lost,
    median_day_of_year,
    same_instrument,
    zonal_mean,
    zonal_sum,
    zonal_transitions,
)
from app.geospatial.display import AMBER, CYAN, EMERALD, RED, class_change_rgba
from app.geospatial.projection import WGS84, get_transformer
from app.schemas.changes import (
    AreaChange,
    BuiltUpChange,
    ChangeClass,
    ChangeClassId,
    ChangeEpoch,
    ChangeReport,
    ClassChange,
)
from app.schemas.confidence import Confidence, ConfidenceFactors
from app.schemas.lakes import LakeEpoch
from app.schemas.layer import LegendItem
from app.schemas.manifest import Epoch
from app.services.built_up import ghsl_utm_path
from app.services.features import AreaShape, FeatureLookup, FeaturesUnavailableError
from app.services.inspect import GHSL_BUILT_S_ID, raster_paths
from app.services.lakes import LAKE_DATASET_ID, LakeData, lake_data
from app.services.registry import Registry
from app.services.timeline import encode_png, to_web_mercator

GHSL_UTM_M = 100.0
MIN_OBSERVED_FRACTION = 0.70
"""Below this share of observed pixels a ward's figures are withheld."""
MIN_ZONE_PIXELS = 100
"""About 9 ha at 30 m: smaller zones are dominated by edge pixels."""
WARD_KIND = "ward"
OUTLINE_TOLERANCE_M = 10.0
"""Display simplification for ward outlines; statistics use the full polygons."""


def _hex(c: tuple[int, int, int]) -> str:
    return "#{:02X}{:02X}{:02X}".format(*c)


CLASSES = [
    ChangeClass(
        id="water",
        label=CLASS_LABELS[WATER_CLASS],
        color=_hex(CYAN),
        definition="Open water in the lake-epoch mask: median MNDWI above 0 over at least two "
        "clear post-monsoon scenes.",
    ),
    ChangeClass(
        id="green",
        label=CLASS_LABELS[GREEN_CLASS],
        color=_hex(EMERALD),
        definition=f"Not water, and post-monsoon median NDVI of at least {GREEN_NDVI_THRESHOLD}: "
        "trees, crops and grass in leaf.",
    ),
    ChangeClass(
        id="other",
        label=CLASS_LABELS[2],
        color="#8A9BA8",
        definition="Everything else: built-up, bare soil, rock and dry fields. Landsat at 30 m "
        "cannot separate them reliably, so they are not split.",
    ),
]
LANDSAT_CLASS_IDS: list[ChangeClassId] = ["water", "green", "other"]

_low, _high = (round(b * 100) for b in BUILT_SHARE_BREAKS)
BUILT_CLASSES = [
    ChangeClass(
        id="open",
        label="Open",
        color="#3A4A57",
        definition=f"GHSL cell with under {_low}% modelled built-up surface.",
    ),
    ChangeClass(
        id="partly_built",
        label="Partly built",
        color="#B7864E",
        definition=f"GHSL cell with {_low}% to {_high}% modelled built-up surface.",
    ),
    ChangeClass(
        id="mostly_built",
        label="Mostly built",
        color=_hex(AMBER),
        definition=f"GHSL cell with {_high}% or more modelled built-up surface.",
    ),
]

OVERLAY_LEGEND = [
    LegendItem(label="Became open water", color=_hex(CYAN), shape="fill"),
    LegendItem(label="Open water lost", color=_hex(RED), shape="fill"),
    LegendItem(label="Became green", color=_hex(EMERALD), shape="fill"),
    LegendItem(label="Green lost", color=_hex(AMBER), shape="fill"),
]

CAVEATS = [
    "30 m pixels: isolated single pixels along shorelines, roads and field edges are mostly "
    "co-registration and season, not change.",
    "Post-monsoon water and greenness depend on each year's rainfall and crop calendar; a "
    "change is not evidence of construction or encroachment, and no cause is inferred.",
    "Built-up change comes from GHSL, a model at 100 m, resampled to EPSG:32644 without "
    "changing its totals. Interpolated GHSL years are labelled.",
    "Ward totals use pixel centres inside today's OSM ward polygons.",
]


class ChangeError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass(frozen=True)
class ChangePaths:
    directory: Path
    city_id: str

    def indices(self, epoch_id: str) -> Path:
        return self.directory / f"{self.city_id}-{epoch_id}-indices.tif"

    @property
    def ghsl_utm(self) -> Path:
        return ghsl_utm_path(self.directory.parents[1], self.city_id)


def change_paths(data_dir: Path, city_id: str) -> ChangePaths:
    return ChangePaths(data_dir / "processed" / "change", city_id)


# --- rasters ----------------------------------------------------------------------------

EpochKey = tuple[Path, Path, tuple[float, float]]


@dataclass(frozen=True)
class _EpochGrid:
    classes: NDArray[np.uint8]
    ndvi: NDArray[np.float32]
    transform: rasterio.Affine
    crs: str


@lru_cache(maxsize=4)
def _epoch_grid(water: Path, indices: Path, mtimes: tuple[float, float]) -> _EpochGrid:
    with rasterio.open(water) as w, rasterio.open(indices) as i:
        if w.transform != i.transform or w.shape != i.shape:
            raise ChangeError(500, "grid_mismatch", f"{indices.name} is not on the lake grid.")
        ndvi = i.read(1).astype(np.float32)
        return _EpochGrid(classify(w.read(1), ndvi), ndvi, w.transform, w.crs.to_string())


def _epoch_key(registry: Registry, city_id: str, epoch_id: str) -> EpochKey:
    water = raster_paths(registry.data_dir, city_id).lake_water(epoch_id)
    indices = change_paths(registry.data_dir, city_id).indices(epoch_id)
    for path, recipe in ((water, "lakes"), (indices, "indices")):
        if not path.is_file():
            raise ChangeError(
                404, "change_not_built", f"{path.name} is missing. Run `just {recipe}`."
            )
    return water, indices, (water.stat().st_mtime, indices.stat().st_mtime)


_ZONE_CACHE: dict[tuple[Any, ...], NDArray[np.int32]] = {}


def areas_key(areas: list[AreaShape]) -> str:
    """Changes when a polygon does, not only when ids do: `just db-seed` can reload a ward
    with the same OSM id and a new boundary while the API runs."""
    digest = hashlib.sha256()
    for a in areas:
        digest.update(json.dumps([a.id, a.geometry]).encode())
    return digest.hexdigest()


def ward_zones(
    city_id: str, areas: list[AreaShape], transform: rasterio.Affine, shape: tuple[int, int]
) -> NDArray[np.int32]:
    """Ward labels 1..n by pixel centre; 0 outside every ward. Cached per grid and polygons."""
    key = (city_id, areas_key(areas), tuple(transform), shape)
    if key not in _ZONE_CACHE:
        if len(_ZONE_CACHE) > 8:
            _ZONE_CACHE.clear()
        shapes = [(a.geometry, i) for i, a in enumerate(areas, start=1)]
        _ZONE_CACHE[key] = (
            rasterize(shapes, out_shape=shape, transform=transform, fill=0, dtype="int32")
            if shapes
            else np.zeros(shape, dtype=np.int32)
        )
    return _ZONE_CACHE[key]


@lru_cache(maxsize=8)
def _overlay(
    a_key: EpochKey, b_key: EpochKey, include_green: bool
) -> tuple[bytes, list[list[float]]]:
    a, b = _epoch_grid(*a_key), _epoch_grid(*b_key)
    rgba = class_change_rgba(
        a.classes,
        b.classes,
        water=WATER_CLASS,
        green=GREEN_CLASS,
        no_class=NO_CLASS,
        include_green=include_green,
    )
    image, corners = to_web_mercator(rgba, a.transform, a.crs)
    return encode_png(image), corners


# --- GHSL -------------------------------------------------------------------------------


def ghsl_year_for(epochs: list[Epoch], lake_epoch: LakeEpoch) -> Epoch | None:
    """The GHSL epoch closest to the middle of a lake epoch, never a projection."""
    middle = (lake_epoch.year_start + lake_epoch.year_end) / 2
    candidates = [e for e in epochs if e.method != "simulated"]
    return min(candidates, key=lambda e: (abs(e.year - middle), -e.year), default=None)


@dataclass(frozen=True)
class _Built:
    before: NDArray[np.float64]
    after: NDArray[np.float64]
    transitions: ZonalTransitions
    cell_m2: float


def _ghsl(
    registry: Registry, city_id: str, years: tuple[int, int], areas: list[AreaShape]
) -> _Built | None:
    path = change_paths(registry.data_dir, city_id).ghsl_utm
    if not path.is_file():
        return None
    with rasterio.open(path) as src:
        bands = {d.split(" ")[0]: i for i, d in enumerate(src.descriptions, start=1) if d}
        if str(years[0]) not in bands or str(years[1]) not in bands:
            return None
        zones = ward_zones(city_id, areas, src.transform, src.shape)
        a = src.read(bands[str(years[0])])
        b = src.read(bands[str(years[1])])
        cell = abs(src.transform.a * src.transform.e)
    n = len(areas)
    return _Built(
        before=zonal_sum(a, zones, n),
        after=zonal_sum(b, zones, n),
        transitions=zonal_transitions(
            built_share_classes(a, cell), built_share_classes(b, cell), zones, n
        ),
        cell_m2=cell,
    )


# --- assembly ---------------------------------------------------------------------------


def _scene_dates(data: LakeData, epoch_id: str) -> list[date]:
    raw = next(e for e in data.raw["epochs"] if e["id"] == epoch_id)
    return [date.fromisoformat(s["date"]) for s in raw["scenes"]]


def _change_epoch(data: LakeData, e: LakeEpoch) -> ChangeEpoch:
    return ChangeEpoch(
        id=e.id,
        label=e.label,
        date_range=e.date_range,
        platforms=e.platforms,
        scene_count=e.scene_count,
        median_day_of_year=median_day_of_year(_scene_dates(data, e.id)),
    )


def comparison_note(
    a: ChangeEpoch, b: ChangeEpoch, same_instr: bool, same_seas: bool
) -> str | None:
    if same_instr and same_seas:
        return None
    reasons = []
    if not same_instr:
        reasons.append(
            "they come from different instruments (Landsat 5 TM and Landsat 8/9 OLI), whose red "
            "and near-infrared bands respond differently"
        )
    if not same_seas:
        reasons.append(
            f"their scenes were taken at different points of the post-monsoon season (median "
            f"{_day_of_year_text(a.median_day_of_year)} against "
            f"{_day_of_year_text(b.median_day_of_year)}, more than {SEASON_MAX_DAY_GAP} days "
            "apart) while fields dry and are harvested"
        )
    return (
        f"Vegetation is not compared between {a.label} and {b.label}: "
        + " and ".join(reasons)
        + ". The NDVI threshold sits in the middle of the city's distribution, so green area "
        "would mostly measure that difference. Only open water (MNDWI) is compared, as in the "
        "lake autopsies; built-up change comes from GHSL."
    )


def _day_of_year_text(day: int) -> str:
    d = date(2001, 1, 1).toordinal() + day - 1
    return f"{date.fromordinal(d).day} {date.fromordinal(d):%B}"


def _class_changes(
    matrix: NDArray[np.integer], ids: list[ChangeClassId], keep: list[ChangeClassId], px: float
) -> list[ClassChange]:
    areas = class_areas_m2(matrix, px)
    out = []
    for cls, cid in enumerate(ids):
        if cid not in keep:
            continue
        gained, lost = gained_lost(matrix, cls)
        out.append(
            ClassChange(
                class_id=cid,
                before_m2=areas["before"][cls],
                after_m2=areas["after"][cls],
                gained_m2=gained * px,
                lost_m2=lost * px,
            )
        )
    return out


def bbox_lonlat(geometry: dict[str, Any], crs: str) -> list[float]:
    coords = np.array(
        [
            pt
            for poly in (
                geometry["coordinates"]
                if geometry["type"] == "MultiPolygon"
                else [geometry["coordinates"]]
            )
            for ring in poly
            for pt in ring
        ],
        dtype=np.float64,
    )
    tf = get_transformer(crs, WGS84)
    west, south = tf.transform(coords[:, 0].min(), coords[:, 1].min())
    east, north = tf.transform(coords[:, 0].max(), coords[:, 1].max())
    return [round(v, 6) for v in (west, south, east, north)]


def _area(
    index: int,
    ident: str,
    name: str,
    kind: str,
    t: ZonalTransitions,
    pixel_area: float,
    compared: list[ChangeClassId],
    ndvi: tuple[NDArray[np.float64], NDArray[np.float64]] | None,
    built: _Built | None,
    ghsl: tuple[Epoch, Epoch] | None,
    bbox: list[float] | None = None,
) -> AreaChange:
    total = int(t.total[index])
    observed = int(t.observed[index])
    fraction = observed / total if total else 0.0
    base: dict[str, Any] = {
        "id": ident,
        "name": name,
        "kind": kind,
        "area_m2": total * pixel_area,
        "bbox": bbox,
        "observed_fraction": round(fraction, 4),
    }
    if total < MIN_ZONE_PIXELS:
        return AreaChange(**base, reportable=False, note="Too small for 30 m statistics.")
    if fraction < MIN_OBSERVED_FRACTION:
        return AreaChange(
            **base,
            reportable=False,
            note=f"Only {fraction:.0%} of pixels were cloud-free in both epochs.",
        )
    matrix = t.matrix[index]
    built_up = None
    if built is not None and ghsl is not None:
        bm = built.transitions.matrix[index]
        built_up = BuiltUpChange(
            from_year=ghsl[0].year,
            to_year=ghsl[1].year,
            from_note=ghsl[0].note,
            to_note=ghsl[1].note,
            from_m2=round(float(built.before[index]), 1),
            to_m2=round(float(built.after[index]), 1),
            transitions_m2=[[float(v) * built.cell_m2 for v in row] for row in bm],
        )

    def mean(values: NDArray[np.float64]) -> float | None:
        v = float(values[index])
        return round(v, 3) if np.isfinite(v) else None

    full = len(compared) == len(LANDSAT_CLASS_IDS)
    return AreaChange(
        **base,
        reportable=True,
        transitions_m2=[[float(v) * pixel_area for v in row] for row in matrix] if full else None,
        classes=_class_changes(matrix, LANDSAT_CLASS_IDS, compared, pixel_area),
        mean_ndvi_before=mean(ndvi[0]) if ndvi else None,
        mean_ndvi_after=mean(ndvi[1]) if ndvi else None,
        built_up=built_up,
    )


def _confidence(a: LakeEpoch, b: LakeEpoch, observed_fraction: float, full: bool) -> Confidence:
    factors = ConfidenceFactors(
        source_quality=score_source_quality("modelled"),
        spatial_resolution=score_spatial_resolution("built_up_area", a.resolution_m),
        temporal_coverage=score_temporal_coverage(
            [EpochEvidence(True, e.scene_count, multi_year_composite=True) for e in (a, b)]
        ),
        observation_quality=score_observation_quality(1 - observed_fraction, qa_accepted=True),
        observation_count=score_observation_count(min(a.scene_count, b.scene_count)) or 0,
        source_agreement=1,
    )
    detail = (
        "Landsat classes from one product family (Collection 2 surface reflectance) with fixed "
        "thresholds."
    )
    if not full:
        detail += " Only open water is compared for this pair."
    return assess(
        factors, method="derived", dataset_ids=[LAKE_DATASET_ID, "landsat_c2_l2"], detail=detail
    )


def _epochs(data: LakeData, from_id: str, to_id: str) -> tuple[LakeEpoch, LakeEpoch]:
    by_id = {e.id: e for e in data.epochs}
    for epoch_id in (from_id, to_id):
        if epoch_id not in by_id:
            raise ChangeError(404, "epoch_not_found", f"No lake epoch '{epoch_id}'.")
    if from_id == to_id:
        raise ChangeError(422, "same_epoch", "Choose two different epochs.")
    a, b = by_id[from_id], by_id[to_id]
    if a.year_start > b.year_start:
        raise ChangeError(422, "epoch_order", "'from' must be the earlier epoch.")
    return a, b


def _pair(
    data: LakeData, a: LakeEpoch, b: LakeEpoch
) -> tuple[ChangeEpoch, ChangeEpoch, bool, bool]:
    ca, cb = _change_epoch(data, a), _change_epoch(data, b)
    same_instr = same_instrument(a.platforms, b.platforms)
    same_seas = abs(ca.median_day_of_year - cb.median_day_of_year) <= SEASON_MAX_DAY_GAP
    return ca, cb, same_instr, same_seas


def _lakes(registry: Registry, city_id: str) -> LakeData:
    data = lake_data(registry, city_id)
    if data is None:
        raise ChangeError(404, "change_not_built", "Lake epochs are missing. Run `just lakes`.")
    return data


@dataclass(frozen=True)
class _Stats:
    transitions: ZonalTransitions
    ndvi: tuple[NDArray[np.float64], NDArray[np.float64]] | None
    built: _Built | None


_STATS_CACHE: dict[tuple[Any, ...], _Stats] = {}


def _stats(
    registry: Registry,
    city_id: str,
    grid_a: _EpochGrid,
    grid_b: _EpochGrid,
    full: bool,
    areas: list[AreaShape],
    ghsl: tuple[Epoch, Epoch] | None,
) -> _Stats:
    zones = ward_zones(city_id, areas, grid_a.transform, grid_a.classes.shape)
    n = len(areas)
    ndvi = None
    if full:
        both = np.isfinite(grid_a.ndvi) & np.isfinite(grid_b.ndvi)
        ndvi = (
            zonal_mean(grid_a.ndvi, zones, n, mask=both),
            zonal_mean(grid_b.ndvi, zones, n, mask=both),
        )
    return _Stats(
        transitions=zonal_transitions(grid_a.classes, grid_b.classes, zones, n),
        ndvi=ndvi,
        built=_ghsl(registry, city_id, (ghsl[0].year, ghsl[1].year), areas) if ghsl else None,
    )


def change_report(
    registry: Registry, features: FeatureLookup, city_id: str, from_id: str, to_id: str
) -> ChangeReport:
    city = registry.city(city_id)
    if city is None:
        raise ChangeError(404, "city_not_found", f"No city '{city_id}'.")
    data = _lakes(registry, city_id)
    a, b = _epochs(data, from_id, to_id)
    key_a, key_b = _epoch_key(registry, city_id, a.id), _epoch_key(registry, city_id, b.id)
    grid_a, grid_b = _epoch_grid(*key_a), _epoch_grid(*key_b)
    pixel_area = abs(grid_a.transform.a * grid_a.transform.e)
    ca, cb, same_instr, same_seas = _pair(data, a, b)
    full = same_instr and same_seas
    compared: list[ChangeClassId] = list(LANDSAT_CLASS_IDS) if full else ["water"]

    areas: list[AreaShape] = []
    areas_reason = None
    try:
        areas = features.areas(city_id, WARD_KIND)
        if not areas:
            areas_reason = "No OSM ward polygons are loaded. Run `just db-seed`."
    except FeaturesUnavailableError as exc:
        areas_reason = f"Ward figures need the OSM polygons in PostGIS. {exc}"
    ghsl_entry = registry.dataset(GHSL_BUILT_S_ID)
    ghsl = None
    if ghsl_entry is not None:
        ya, yb = ghsl_year_for(ghsl_entry.epochs, a), ghsl_year_for(ghsl_entry.epochs, b)
        if ya is not None and yb is not None and ya.year != yb.year:
            ghsl = (ya, yb)

    ghsl_path = change_paths(registry.data_dir, city_id).ghsl_utm
    key = (
        city_id,
        key_a,
        key_b,
        full,
        areas_key(areas),
        (ghsl[0].year, ghsl[1].year) if ghsl else None,
        ghsl_path.stat().st_mtime if ghsl_path.is_file() else None,
    )
    stats = _STATS_CACHE.get(key)
    if stats is None:
        if len(_STATS_CACHE) > 8:
            _STATS_CACHE.clear()
        stats = _STATS_CACHE[key] = _stats(registry, city_id, grid_a, grid_b, full, areas, ghsl)
    t, ndvi, built = stats.transitions, stats.ndvi, stats.built

    def area(index: int, ident: str, name: str, kind: str, bbox: list[float] | None) -> AreaChange:
        out = _area(index, ident, name, kind, t, pixel_area, compared, ndvi, built, ghsl, bbox)
        if not out.reportable:
            return out
        return out.model_copy(update={"confidence": _confidence(a, b, out.observed_fraction, full)})

    box = city.bbox
    city_bbox = [box.west, box.south, box.east, box.north]
    city_change = area(0, "aoi", f"{city.name} study area", "city", city_bbox)
    wards = [
        area(
            i,
            s.id,
            s.name or f"Unnamed ward {s.id}",
            "ward",
            bbox_lonlat(s.geometry, grid_a.crs),
        )
        for i, s in enumerate(areas, start=1)
    ]
    provenance = list(data.provenance)
    if built is not None:
        provenance.append(registry.provenance_for(GHSL_BUILT_S_ID))
    _, corners = _overlay(key_a, key_b, full)
    return ChangeReport(
        city_id=city_id,
        from_epoch=ca,
        to_epoch=cb,
        epochs=[_change_epoch(data, e) for e in data.epochs],
        same_instrument=same_instr,
        same_season=same_seas,
        method="derived",
        pixel_size_m=abs(grid_a.transform.a),
        green_ndvi_threshold=GREEN_NDVI_THRESHOLD,
        classes=CLASSES,
        built_classes=BUILT_CLASSES,
        compared_classes=compared,
        comparison_note=comparison_note(ca, cb, same_instr, same_seas),
        city=city_change,
        areas=wards,
        areas_unavailable_reason=areas_reason,
        overlay_url=f"/api/cities/{city_id}/changes/overlay.png?from={a.id}&to={b.id}",
        overlay_coordinates=corners,
        overlay_legend=OVERLAY_LEGEND if full else OVERLAY_LEGEND[:2],
        caveats=CAVEATS,
        confidence=city_change.confidence or _confidence(a, b, city_change.observed_fraction, full),
        provenance=provenance,
    )


def ward_outlines(features: FeatureLookup, city_id: str, crs: str) -> dict[str, Any]:
    """Ward polygons as a WGS84 GeoJSON FeatureCollection, simplified for display only."""
    try:
        areas = features.areas(city_id, WARD_KIND)
    except FeaturesUnavailableError as exc:
        raise ChangeError(503, "areas_unavailable", f"Ward outlines need PostGIS. {exc}") from exc
    tf = get_transformer(crs, WGS84)

    def to_lonlat(xy: NDArray[np.float64]) -> NDArray[np.float64]:
        lon, lat = tf.transform(xy[:, 0], xy[:, 1])
        return np.round(np.column_stack([lon, lat]), 6)

    out = []
    for a in areas:
        geom = shapely.transform(
            shape(a.geometry).simplify(OUTLINE_TOLERANCE_M, preserve_topology=True), to_lonlat
        )
        out.append(
            {
                "type": "Feature",
                "id": a.id,
                "properties": {"id": a.id, "name": a.name or f"Unnamed ward {a.id}"},
                "geometry": mapping(geom),
            }
        )
    return {"type": "FeatureCollection", "features": out}


def change_overlay(registry: Registry, city_id: str, from_id: str, to_id: str) -> bytes:
    data = _lakes(registry, city_id)
    a, b = _epochs(data, from_id, to_id)
    _, _, same_instr, same_seas = _pair(data, a, b)
    png, _ = _overlay(
        _epoch_key(registry, city_id, a.id),
        _epoch_key(registry, city_id, b.id),
        same_instr and same_seas,
    )
    return png

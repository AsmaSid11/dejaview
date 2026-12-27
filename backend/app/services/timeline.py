"""Time Machine: raster epoch series and like-with-like difference overlays.

Series are authored in data/timeline.yaml; tiles are built by `just timeline`. An epoch is
available only when its tiles exist. Differences are rendered from the source grids, never
from display tiles, and only inside one series whose comparison rule allows it.
"""

from __future__ import annotations

import warnings
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio
import yaml
from pydantic import TypeAdapter
from rasterio.errors import NotGeoreferencedWarning
from rasterio.io import MemoryFile
from rasterio.transform import array_bounds
from rasterio.warp import Resampling, calculate_default_transform, reproject

from app.geospatial.display import (
    AMBER,
    BUILT_CHANGE_MIN_M2,
    CYAN,
    RED,
    Difference,
    built_difference,
    water_difference,
)
from app.geospatial.projection import WGS84, get_transformer
from app.schemas.common import DateRange
from app.schemas.layer import LegendItem
from app.schemas.timeline import (
    Timeline,
    TimelineDifference,
    TimelineEpoch,
    TimelineEpochConfig,
    TimelineSeries,
    TimelineSeriesConfig,
)
from app.services.built_up import built_up_totals
from app.services.inspect import raster_paths
from app.services.lakes import LAKE_DATASET_ID, LakeData, lake_data
from app.services.registry import Registry, RegistryError

WEB_MERCATOR = "EPSG:3857"


class TimelineError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@lru_cache(maxsize=2)
def _load(path: Path, mtime: float) -> tuple[TimelineSeriesConfig, ...]:
    with path.open(encoding="utf-8-sig") as fh:
        raw = yaml.safe_load(fh)
    return tuple(TypeAdapter(list[TimelineSeriesConfig]).validate_python(raw["series"]))


def series_configs(data_dir: Path) -> tuple[TimelineSeriesConfig, ...]:
    path = data_dir / "timeline.yaml"
    if not path.is_file():
        return ()
    return _load(path, path.stat().st_mtime)


def check_series(registry: Registry, configs: tuple[TimelineSeriesConfig, ...]) -> None:
    ids = [c.id for c in configs]
    if len(ids) != len(set(ids)):
        raise RegistryError("Duplicate series id in timeline.yaml")
    for c in configs:
        if registry.dataset(c.dataset_id) is None:
            raise RegistryError(f"Series {c.id} references unknown dataset {c.dataset_id}")
        if c.comparison == "difference" and c.difference is None:
            raise RegistryError(f"Series {c.id} allows a difference but names no difference")
        if c.comparison != "difference" and c.difference is not None:
            raise RegistryError(f"Series {c.id} names a difference it does not allow")


def _year_range(year: int) -> DateRange:
    return DateRange(start=date(year, 1, 1), end=date(year, 12, 31))


def _epoch(
    registry: Registry, cfg: TimelineSeriesConfig, e: TimelineEpochConfig, lakes: LakeData | None
) -> TimelineEpoch:
    entry = registry.dataset(cfg.dataset_id)
    assert entry is not None
    meta = next((m for m in entry.epochs if m.year == e.year), None)
    date_range = _year_range(e.year)
    if cfg.dataset_id in {LAKE_DATASET_ID, "dejaview_landsat_true_colour"}:
        lake_epoch = next((le for le in lakes.epochs if le.id == e.id), None) if lakes else None
        date_range = lake_epoch.date_range if lake_epoch else None
    available = registry.file_exists(e.path)
    built = (
        built_up_totals(registry.data_dir, cfg.city_id).get(e.year)
        if cfg.difference == "built_up"
        else None
    )
    return TimelineEpoch(
        id=e.id,
        label=e.label,
        year=e.year,
        method=meta.method if meta else entry.method,
        note=meta.note if meta else None,
        date_range=date_range,
        available=available,
        tile_url=e.path if available else None,
        built_up_m2=built,
    )


def resolve_timeline(registry: Registry, city_id: str) -> Timeline:
    configs = [c for c in series_configs(registry.data_dir) if c.city_id == city_id]
    lakes = lake_data(registry, city_id)
    series: list[TimelineSeries] = []
    for cfg in configs:
        epochs = [_epoch(registry, cfg, e, lakes) for e in cfg.epochs]
        missing = [e.label for e in epochs if not e.available]
        reason = None
        if missing:
            which = "No epoch" if len(missing) == len(epochs) else ", ".join(missing)
            reason = f"{which} built on this machine. Run `just {cfg.build_recipe}`."
        provenance = registry.provenance_for(cfg.dataset_id)
        spans = [e.date_range for e in epochs if e.available and e.date_range]
        if spans and provenance.date_range is None and provenance.observation_date is None:
            provenance = provenance.model_copy(
                update={
                    "date_range": DateRange(
                        start=min(s.start for s in spans), end=max(s.end for s in spans)
                    )
                }
            )
        series.append(
            TimelineSeries(
                id=cfg.id,
                dataset_id=cfg.dataset_id,
                label=cfg.label,
                description=cfg.description,
                identity=cfg.identity,
                resolution_m=cfg.resolution_m,
                comparison=cfg.comparison,
                comparison_note=cfg.comparison_note,
                difference=cfg.difference,
                legend=cfg.legend,
                available=any(e.available for e in epochs),
                unavailable_reason=reason,
                epochs=epochs,
                provenance=provenance,
            )
        )
    return Timeline(city_id=city_id, series=series)


# --- difference overlays -------------------------------------------------------------


@dataclass(frozen=True)
class _Grid:
    array: np.ndarray
    transform: rasterio.Affine
    crs: str
    nodata: float | None


def _read(path: Path, band: int = 1) -> _Grid:
    with rasterio.open(path) as src:
        return _Grid(src.read(band), src.transform, src.crs.to_string(), src.nodata)


def to_web_mercator(
    rgba: np.ndarray, transform: rasterio.Affine, crs: str
) -> tuple[np.ndarray, list[list[float]]]:
    """Nearest-neighbour warp for display; returns the image and its lon/lat corners."""
    _, height, width = rgba.shape
    west, south, east, north = array_bounds(height, width, transform)
    dst_transform, w, h = calculate_default_transform(
        crs, WEB_MERCATOR, width, height, left=west, bottom=south, right=east, top=north
    )
    assert w is not None and h is not None
    out = np.zeros((4, h, w), dtype=np.uint8)
    for band in range(4):
        reproject(
            source=rgba[band],
            destination=out[band],
            src_transform=transform,
            src_crs=crs,
            dst_transform=dst_transform,
            dst_crs=WEB_MERCATOR,
            resampling=Resampling.nearest,
        )
    left, top = dst_transform @ (0, 0)
    right, bottom = dst_transform @ (w, h)
    tf = get_transformer(WEB_MERCATOR, WGS84)
    corners = [(left, top), (right, top), (right, bottom), (left, bottom)]
    return out, [[round(c, 7) for c in tf.transform(x, y)] for x, y in corners]


def encode_png(rgba: np.ndarray) -> bytes:
    _, height, width = rgba.shape
    with warnings.catch_warnings(), MemoryFile() as mem:
        warnings.simplefilter("ignore", NotGeoreferencedWarning)
        with mem.open(driver="PNG", width=width, height=height, count=4, dtype="uint8") as dst:
            dst.write(rgba)
        return mem.read()


@dataclass(frozen=True)
class RenderedDifference:
    meta: TimelineDifference
    png: bytes


def _series(registry: Registry, city_id: str, series_id: str) -> TimelineSeriesConfig:
    cfg = next(
        (
            c
            for c in series_configs(registry.data_dir)
            if c.id == series_id and c.city_id == city_id
        ),
        None,
    )
    if cfg is None:
        raise TimelineError(404, "series_not_found", f"No timeline series '{series_id}'.")
    return cfg


def _epoch_cfg(cfg: TimelineSeriesConfig, epoch_id: str) -> TimelineEpochConfig:
    e = next((e for e in cfg.epochs if e.id == epoch_id), None)
    if e is None:
        raise TimelineError(404, "epoch_not_found", f"{cfg.label} has no epoch '{epoch_id}'.")
    return e


def _sources(
    registry: Registry, cfg: TimelineSeriesConfig, a: TimelineEpochConfig, b: TimelineEpochConfig
) -> tuple[Path, int, Path, int]:
    paths = raster_paths(registry.data_dir, cfg.city_id)
    if cfg.difference == "water":
        return paths.lake_water(a.id), 1, paths.lake_water(b.id), 1
    assert a.band is not None and b.band is not None
    return paths.ghsl_built_s, a.band, paths.ghsl_built_s, b.band


def _legend(kind: str) -> list[LegendItem]:
    def hex_(c: tuple[int, int, int]) -> str:
        return "#{:02X}{:02X}{:02X}".format(*c)

    if kind == "water":
        return [
            LegendItem(label="Water in the later epoch only", color=hex_(CYAN), shape="fill"),
            LegendItem(label="Water in the earlier epoch only", color=hex_(RED), shape="fill"),
        ]
    return [
        LegendItem(label="More built on", color=hex_(AMBER), shape="fill"),
        LegendItem(label="Less built on", color=hex_(CYAN), shape="fill"),
    ]


def _caveats(kind: str) -> list[str]:
    if kind == "water":
        return [
            "Post-monsoon water depends on each year's rainfall; a difference is not evidence "
            "of encroachment and no cause is inferred.",
            "Pixels unobserved (cloud) in either epoch are not drawn.",
            "Water under floating vegetation reads as land.",
        ]
    return [
        "GHSL is a model: differences show where the modelled built-up surface changed, not "
        "individual buildings.",
        f"Cells changing by less than {int(BUILT_CHANGE_MIN_M2):,} square metres are not drawn.",
        "Interpolated epochs (1980, 1985, 1995, 2005, 2010) are estimates between satellite "
        "anchors; 2025 and 2030 are projections.",
    ]


@lru_cache(maxsize=16)
def _render(
    kind: str, a_path: Path, a_band: int, b_path: Path, b_band: int, mtimes: tuple[float, float]
) -> tuple[Difference, bytes, list[list[float]], float, float]:
    a = _read(a_path, a_band)
    b = _read(b_path, b_band)
    if a.array.shape != b.array.shape or a.transform != b.transform:
        raise TimelineError(500, "grid_mismatch", "The two epochs are not on one grid.")
    if kind == "water":
        diff = water_difference(a.array, b.array)
    else:
        diff = built_difference(a.array, b.array, a.nodata)
    image, corners = to_web_mercator(diff.rgba, a.transform, a.crs)
    pixel_size = abs(a.transform.a)
    pixel_area = abs(a.transform.a * a.transform.e)
    return diff, encode_png(image), corners, pixel_size, pixel_area


def render_difference(
    registry: Registry, city_id: str, series_id: str, from_id: str, to_id: str
) -> RenderedDifference:
    cfg = _series(registry, city_id, series_id)
    a = _epoch_cfg(cfg, from_id)
    b = _epoch_cfg(cfg, to_id)
    if cfg.comparison != "difference" or cfg.difference is None:
        raise TimelineError(422, "not_comparable", cfg.comparison_note)
    if a.id == b.id:
        raise TimelineError(422, "same_epoch", "Choose two different epochs.")
    a_path, a_band, b_path, b_band = _sources(registry, cfg, a, b)
    for p in (a_path, b_path):
        if not p.is_file():
            recipe = "lakes" if cfg.difference == "water" else "rasters"
            raise TimelineError(
                404, "difference_not_built", f"{p.name} is missing. Run `just {recipe}`."
            )
    diff, png, corners, pixel_size, pixel_area = _render(
        cfg.difference,
        a_path,
        a_band,
        b_path,
        b_band,
        (a_path.stat().st_mtime, b_path.stat().st_mtime),
    )
    is_water = cfg.difference == "water"
    entry = registry.dataset(cfg.dataset_id)
    methods = {m.year: m.method for m in entry.epochs} if entry else {}
    simulated = any(methods.get(e.year) == "simulated" for e in (a, b))
    if is_water:
        lakes = lake_data(registry, city_id)
        provenance = lakes.provenance if lakes else [registry.provenance_for(LAKE_DATASET_ID)]
    else:
        provenance = [registry.provenance_for(cfg.dataset_id)]
    meta = TimelineDifference(
        series_id=cfg.id,
        from_epoch=a.id,
        to_epoch=b.id,
        method="simulated" if simulated else "derived",
        image_url=(f"/api/cities/{city_id}/timeline/{cfg.id}/difference.png?from={a.id}&to={b.id}"),
        coordinates=corners,
        legend=_legend(cfg.difference),
        pixel_size_m=pixel_size,
        gained_pixels=diff.gained,
        lost_pixels=diff.lost,
        unchanged_pixels=diff.unchanged,
        unobserved_pixels=diff.unobserved,
        gained_m2=diff.gained * pixel_area if is_water else None,
        lost_m2=diff.lost * pixel_area if is_water else None,
        caveats=_caveats(cfg.difference),
        provenance=provenance,
    )
    return RenderedDifference(meta=meta, png=png)

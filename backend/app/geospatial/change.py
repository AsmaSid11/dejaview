"""Change statistics on the EPSG:32644 grids: vegetation and water indices, a three-class
transition matrix, zonal sums per neighbourhood, and sum-preserving resampling of GHSL.

Everything here is pure array arithmetic with a documented threshold; nothing calls a
service or guesses a value. Unobserved pixels are counted, never classified.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from statistics import median_low

import numpy as np
import rasterio
from numpy.typing import NDArray
from rasterio.crs import CRS
from rasterio.warp import Resampling, reproject

from app.geospatial.lakes import UNOBSERVED, WATER

GREEN_NDVI_THRESHOLD = 0.4
"""Post-monsoon median NDVI at or above this is 'green' (trees, crops, grass in leaf)."""

WATER_CLASS, GREEN_CLASS, OTHER_CLASS = 0, 1, 2
N_CLASSES = 3
CLASS_LABELS = ("Open water", "Green vegetation", "Other (built, bare or dry)")
NO_CLASS = 255

SEASON_MAX_DAY_GAP = 15
"""Vegetation is compared only when the epochs' median acquisition days are this close:
post-monsoon NDVI falls steeply from October to December as fields are harvested."""

BUILT_SHARE_BREAKS = (0.10, 0.50)
"""GHSL cells: open under 10% built-up surface, partly built to 50%, mostly built above."""


def normalised_difference(a: NDArray[np.floating], b: NDArray[np.floating]) -> NDArray[np.float32]:
    """(a - b) / (a + b); NaN where either input is NaN or the sum is zero."""
    with np.errstate(invalid="ignore", divide="ignore"):
        total = a + b
        index = (a - b) / total
    index[~np.isfinite(index) | (total == 0)] = np.nan
    return index.astype(np.float32)


def ndvi(nir: NDArray[np.floating], red: NDArray[np.floating]) -> NDArray[np.float32]:
    return normalised_difference(nir, red)


def ndwi(green: NDArray[np.floating], nir: NDArray[np.floating]) -> NDArray[np.float32]:
    """McFeeters (1996) NDWI: open water and very wet surfaces are positive."""
    return normalised_difference(green, nir)


def nanmedian_stack(stack: NDArray[np.floating]) -> NDArray[np.float32]:
    """Per-pixel median over axis 0, ignoring NaN; NaN where no observation is clear."""
    valid = np.isfinite(stack).any(axis=0)
    out = np.full(stack.shape[1:], np.nan, dtype=np.float32)
    if valid.any():
        out[valid] = np.nanmedian(stack[:, valid].astype(np.float32), axis=0)
    return out


def classify(water: NDArray[np.uint8], ndvi_median: NDArray[np.floating]) -> NDArray[np.uint8]:
    """Water from the lake-epoch mask wins; then green by NDVI; else other.

    A pixel is unclassified (NO_CLASS) when the water mask is unobserved or NDVI is NaN."""
    if water.shape != ndvi_median.shape:
        raise ValueError("water mask and NDVI must share a grid")
    out = np.full(water.shape, OTHER_CLASS, dtype=np.uint8)
    with np.errstate(invalid="ignore"):
        out[ndvi_median >= GREEN_NDVI_THRESHOLD] = GREEN_CLASS
    out[water == WATER] = WATER_CLASS
    out[(water == UNOBSERVED) | ~np.isfinite(ndvi_median)] = NO_CLASS
    return out


def built_share_classes(built_m2: NDArray[np.floating], cell_m2: float) -> NDArray[np.uint8]:
    """0 open, 1 partly built, 2 mostly built by modelled built-up share; NO_CLASS for NaN."""
    share = built_m2.astype(np.float64) / cell_m2
    out = np.digitize(np.nan_to_num(share, nan=0.0), BUILT_SHARE_BREAKS).astype(np.uint8)
    out[~np.isfinite(share)] = NO_CLASS
    return out


def median_day_of_year(dates: Sequence[date]) -> int:
    """Lower median day of year; the season window (October to December) never wraps."""
    if not dates:
        raise ValueError("need at least one date")
    return median_low(d.timetuple().tm_yday for d in dates)


def same_season(a: Sequence[date], b: Sequence[date]) -> bool:
    return abs(median_day_of_year(a) - median_day_of_year(b)) <= SEASON_MAX_DAY_GAP


@dataclass(frozen=True)
class ZonalTransitions:
    """Per-zone pixel counts. Zone 0 is the whole grid; zones 1..n are the labels."""

    matrix: NDArray[np.int64]
    """Shape (n_zones + 1, 3, 3): rows are the earlier class, columns the later class."""
    observed: NDArray[np.int64]
    """Pixels classified in both epochs."""
    total: NDArray[np.int64]
    """All pixels in the zone, observed or not."""


def zonal_transitions(
    before: NDArray[np.uint8],
    after: NDArray[np.uint8],
    zones: NDArray[np.integer] | None = None,
    n_zones: int = 0,
) -> ZonalTransitions:
    """Count class transitions per zone with one bincount. ``zones`` holds 0 outside every
    zone and 1..n_zones inside; pixel-centre rasterisation keeps zones disjoint."""
    if before.shape != after.shape:
        raise ValueError("epochs must share a grid")
    labels = np.zeros(before.shape, dtype=np.int64) if zones is None else zones.astype(np.int64)
    if labels.shape != before.shape:
        raise ValueError("zones must share the epoch grid")
    if labels.size and (labels.min() < 0 or labels.max() > n_zones):
        raise ValueError("zone labels must be in 0..n_zones")
    size = n_zones + 1
    ok = (before != NO_CLASS) & (after != NO_CLASS)
    code = labels[ok] * 9 + before[ok].astype(np.int64) * 3 + after[ok].astype(np.int64)
    per_zone = np.bincount(code, minlength=size * 9).reshape(size, 3, 3)
    observed = np.bincount(labels[ok], minlength=size)
    total = np.bincount(labels.ravel(), minlength=size)
    # Zone 0 becomes the whole grid: inside-any-zone counts are added back.
    per_zone[0] = per_zone.sum(axis=0)
    observed[0] = observed.sum()
    total[0] = total.sum()
    return ZonalTransitions(matrix=per_zone, observed=observed, total=total)


def zonal_mean(
    values: NDArray[np.floating],
    zones: NDArray[np.integer] | None = None,
    n_zones: int = 0,
    mask: NDArray[np.bool_] | None = None,
) -> NDArray[np.float64]:
    """Mean of finite values per zone (index 0 = whole grid); NaN where a zone has none."""
    labels = np.zeros(values.shape, dtype=np.int64) if zones is None else zones.astype(np.int64)
    ok = np.isfinite(values)
    if mask is not None:
        ok &= mask
    size = n_zones + 1
    sums = np.bincount(labels[ok], weights=values[ok].astype(np.float64), minlength=size)
    counts = np.bincount(labels[ok], minlength=size).astype(np.float64)
    sums[0], counts[0] = sums.sum(), counts.sum()
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(counts > 0, sums / counts, np.nan)


def zonal_sum(
    values: NDArray[np.floating],
    zones: NDArray[np.integer] | None = None,
    n_zones: int = 0,
) -> NDArray[np.float64]:
    """Sum of finite values per zone (index 0 = whole grid)."""
    labels = np.zeros(values.shape, dtype=np.int64) if zones is None else zones.astype(np.int64)
    ok = np.isfinite(values)
    sums = np.bincount(labels[ok], weights=values[ok].astype(np.float64), minlength=n_zones + 1)
    sums[0] = sums.sum()
    return sums


def resample_sum_preserving(
    source: NDArray[np.floating],
    src_transform: rasterio.Affine,
    src_crs: str,
    dst_transform: rasterio.Affine,
    dst_crs: str,
    dst_shape: tuple[int, int],
    src_nodata: float | None = None,
) -> NDArray[np.float32]:
    """Move a per-cell quantity (e.g. m² of built-up surface) to another grid so that totals
    are preserved: convert to density per m², area-weighted average onto the target grid,
    multiply by the target cell area. Both grids must have square-metre cells in their CRS
    (equal-area or a local projected CRS); geographic grids are refused."""
    for crs in (src_crs, dst_crs):
        if CRS.from_user_input(crs).is_geographic:
            raise ValueError("sum-preserving resampling needs projected grids in metres")
    src_cell = abs(src_transform.a * src_transform.e)
    dst_cell = abs(dst_transform.a * dst_transform.e)
    density = source.astype(np.float64) / src_cell
    if src_nodata is not None:
        density[source == src_nodata] = np.nan
    out = np.full(dst_shape, np.nan, dtype=np.float64)
    reproject(
        source=density,
        destination=out,
        src_transform=src_transform,
        src_crs=src_crs,
        src_nodata=np.nan,
        dst_transform=dst_transform,
        dst_crs=dst_crs,
        dst_nodata=np.nan,
        resampling=Resampling.average,
    )
    return (out * dst_cell).astype(np.float32)


def class_areas_m2(matrix: NDArray[np.integer], pixel_area_m2: float) -> dict[str, list[float]]:
    """Row sums are the earlier epoch's class areas, column sums the later epoch's."""
    return {
        "before": [float(v) * pixel_area_m2 for v in matrix.sum(axis=1)],
        "after": [float(v) * pixel_area_m2 for v in matrix.sum(axis=0)],
    }


def gained_lost(matrix: NDArray[np.integer], cls: int) -> tuple[int, int]:
    """Pixels that became ``cls`` and pixels that stopped being ``cls``."""
    gained = int(matrix[:, cls].sum() - matrix[cls, cls])
    lost = int(matrix[cls, :].sum() - matrix[cls, cls])
    return gained, lost


def same_instrument(a: Sequence[str], b: Sequence[str]) -> bool:
    """True when both epochs come from one instrument family (TM, ETM+ or OLI)."""

    def family(platform: str) -> str:
        p = platform.lower().replace("-", "_")
        if p.endswith(("_5", "_4")):
            return "TM"
        if p.endswith("_7"):
            return "ETM+"
        if p.endswith(("_8", "_9")):
            return "OLI"
        return p

    fa, fb = {family(p) for p in a}, {family(p) for p in b}
    return len(fa) == 1 and fa == fb

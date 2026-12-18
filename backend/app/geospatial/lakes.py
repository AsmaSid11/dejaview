"""Observed water extent from Landsat Collection 2 Level-2 and per-lake pixel statistics.

Pure numpy/scipy so every step is fixture-tested. The method is documented in
docs/METHODOLOGY.md ("Observed water extent"):

1. Scale surface reflectance, mask fill, cloud, dilated cloud, cirrus and shadow (QA_PIXEL).
2. MNDWI = (green - swir1) / (green + swir1) per clear observation.
3. Per-pixel median over the epoch's clear observations; water where median > threshold
   and at least MIN_CLEAR_OBS clear observations exist, otherwise 'unobserved'.
4. A lake's footprint is every pixel that was water in any epoch, or inside its current
   OSM polygon, connected to that polygon and within FOOTPRINT_MAX_DISTANCE_PX of it.
   Pixels are assigned to the nearest lake so neighbouring tanks are not double-counted.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import cast

import numpy as np
from numpy.typing import NDArray
from scipy import ndimage

SR_SCALE = 0.0000275
SR_OFFSET = -0.2
"""Collection 2 Level-2 surface reflectance: reflectance = DN * scale + offset."""

QA_FILL = 1 << 0
QA_DILATED_CLOUD = 1 << 1
QA_CIRRUS = 1 << 2
QA_CLOUD = 1 << 3
QA_CLOUD_SHADOW = 1 << 4
QA_REJECT = QA_FILL | QA_DILATED_CLOUD | QA_CIRRUS | QA_CLOUD | QA_CLOUD_SHADOW

WATER_MNDWI_THRESHOLD = 0.0
MIN_CLEAR_OBS = 2
FOOTPRINT_MAX_DISTANCE_PX = 33
"""About 1 km at 30 m: historical water further than this from today's outline is not
attributed to the lake (it may be a separate tank that has since vanished)."""

LAND, WATER, UNOBSERVED = 0, 1, 255


def surface_reflectance(dn: NDArray[np.integer]) -> NDArray[np.float32]:
    """Scale Level-2 DNs; DN 0 is fill and becomes NaN."""
    out = dn.astype(np.float32) * SR_SCALE + SR_OFFSET
    out[dn == 0] = np.nan
    return out


def clear_mask(qa: NDArray[np.integer]) -> NDArray[np.bool_]:
    return (qa.astype(np.uint32) & QA_REJECT) == 0


def mndwi(green: NDArray[np.floating], swir1: NDArray[np.floating]) -> NDArray[np.float32]:
    """Modified normalised difference water index (Xu 2006). NaN where undefined."""
    with np.errstate(invalid="ignore", divide="ignore"):
        total = green + swir1
        index = (green - swir1) / total
    index = index.astype(np.float32)
    index[~np.isfinite(index) | (total == 0)] = np.nan
    return index


@dataclass(frozen=True)
class Composite:
    median_mndwi: NDArray[np.float32]
    clear_count: NDArray[np.int16]
    water: NDArray[np.uint8]
    """LAND, WATER or UNOBSERVED per pixel."""


def composite_water(
    observations: Sequence[NDArray[np.floating]],
    *,
    threshold: float = WATER_MNDWI_THRESHOLD,
    min_clear: int = MIN_CLEAR_OBS,
) -> Composite:
    """Median MNDWI over clear observations (NaN = not clear) and the water class."""
    if not observations:
        raise ValueError("an epoch needs at least one observation")
    stack = np.stack(observations).astype(np.float32)
    count = np.isfinite(stack).sum(axis=0).astype(np.int16)
    median = np.full(stack.shape[1:], np.nan, dtype=np.float32)
    seen = count > 0
    if seen.any():
        median[seen] = np.nanmedian(stack[:, seen], axis=0)
    water = np.full(stack.shape[1:], UNOBSERVED, dtype=np.uint8)
    observed = count >= min_clear
    water[observed] = LAND
    water[observed & (median > threshold)] = WATER
    return Composite(median_mndwi=median, clear_count=count, water=water)


def boundary_pixels(water: NDArray[np.bool_]) -> NDArray[np.bool_]:
    """Water pixels with at least one 4-connected non-water neighbour (or the array edge).

    Their count times the pixel area bounds how much a one-pixel shoreline shift,
    e.g. from co-registration between sensors, can move the measured area."""
    padded = np.pad(water, 1, constant_values=False)
    interior = padded[:-2, 1:-1] & padded[2:, 1:-1] & padded[1:-1, :-2] & padded[1:-1, 2:]
    return water & ~interior


def lake_footprints(
    lake_ids: NDArray[np.integer],
    water_epochs: Sequence[NDArray[np.uint8]],
    *,
    max_distance_px: float = FOOTPRINT_MAX_DISTANCE_PX,
) -> NDArray[np.int32]:
    """Assign pixels to lakes. ``lake_ids`` is the rasterised OSM lake index (0 = none)."""
    lakes = lake_ids > 0
    if not lakes.any():
        return np.zeros(lake_ids.shape, dtype=np.int32)
    union = lakes.copy()
    for epoch in water_epochs:
        union |= epoch == WATER
    components, _ = cast(
        tuple[NDArray[np.int32], int],
        ndimage.label(union, structure=np.ones((3, 3), dtype=bool)),
    )
    distance, indices = cast(
        tuple[NDArray[np.float64], NDArray[np.intp]],
        ndimage.distance_transform_edt(~lakes, return_indices=True),
    )
    nearest_row, nearest_col = indices[0], indices[1]
    nearest_lake = lake_ids[nearest_row, nearest_col]
    same_component = components == components[nearest_row, nearest_col]
    keep = union & same_component & (distance <= max_distance_px)
    return np.where(keep, nearest_lake, 0).astype(np.int32)


@dataclass(frozen=True)
class LakePixels:
    footprint: int
    water: int
    unobserved: int
    boundary: int
    median_clear_obs: float


def lake_pixel_stats(
    footprints: NDArray[np.integer],
    composite: Composite,
    n_lakes: int,
) -> list[LakePixels]:
    """Per-lake pixel counts for one epoch. Index i in the result is lake id i + 1."""
    ids = footprints.ravel()
    size = n_lakes + 1
    water = composite.water.ravel()
    is_water = composite.water == WATER
    edge = boundary_pixels(is_water).ravel()
    footprint_px = np.bincount(ids, minlength=size)
    water_px = np.bincount(ids, weights=(water == WATER), minlength=size)
    unobserved_px = np.bincount(ids, weights=(water == UNOBSERVED), minlength=size)
    boundary_px = np.bincount(ids, weights=edge, minlength=size)
    counts = composite.clear_count.ravel()
    order = np.argsort(ids, kind="stable")
    sorted_ids = ids[order]
    starts = np.searchsorted(sorted_ids, np.arange(size), side="left")
    ends = np.searchsorted(sorted_ids, np.arange(size), side="right")
    result: list[LakePixels] = []
    for lake in range(1, size):
        lake_counts = counts[order[starts[lake] : ends[lake]]]
        result.append(
            LakePixels(
                footprint=int(footprint_px[lake]),
                water=int(water_px[lake]),
                unobserved=int(unobserved_px[lake]),
                boundary=int(boundary_px[lake]),
                median_clear_obs=float(np.median(lake_counts)) if lake_counts.size else 0.0,
            )
        )
    return result

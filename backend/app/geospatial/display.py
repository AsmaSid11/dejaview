"""Display rendering for raster epochs: composites, fixed stretches and colour ramps.

Nothing here measures anything. Every epoch of a series goes through the same stretch so
two images can be compared by eye; measurements stay on the source grids.
"""

from __future__ import annotations

import warnings
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from app.geospatial.lakes import LAND, WATER

TRUE_COLOUR_RANGE = (0.0, 0.3)
"""Surface reflectance mapped to 1..255. Fixed for all epochs so brightness is comparable."""
TRUE_COLOUR_GAMMA = 1 / 1.4

GHSL_CELL_M2 = 10_000.0
BUILT_CHANGE_MIN_M2 = 1_000.0
"""Same threshold as point inspection: smaller differences are within the model's noise."""

AMBER = (231, 173, 101)
VIOLET = (196, 181, 253)
CYAN = (82, 214, 232)
RED = (224, 122, 106)
EMERALD = (105, 198, 154)

WORLDCOVER_PALETTE: dict[int, tuple[int, int, int]] = {
    10: (0, 100, 0),
    20: (255, 187, 34),
    30: (255, 255, 76),
    40: (240, 150, 255),
    50: (250, 0, 0),
    60: (180, 180, 180),
    70: (240, 240, 240),
    80: (0, 100, 200),
    90: (0, 150, 160),
    95: (0, 207, 117),
    100: (250, 230, 160),
}
"""ESA WorldCover v100/v200 product colours (Product User Manual)."""

RampStop = tuple[float, tuple[int, int, int, int]]

LST_STOPS: list[RampStop] = [
    (28.0, (44, 26, 92, 150)),
    (34.0, (122, 36, 112, 180)),
    (40.0, (204, 64, 82, 205)),
    (46.0, (240, 128, 48, 220)),
    (52.0, (250, 214, 110, 235)),
]
"""Land-surface temperature in degrees C. Fixed for every scene so dates compare by eye."""

POPULATION_STOPS: list[RampStop] = [
    (1.0, (58, 72, 92, 70)),
    (25.0, (92, 112, 136, 140)),
    (100.0, (150, 168, 188, 185)),
    (250.0, (205, 216, 228, 215)),
    (500.0, (244, 248, 252, 235)),
]
"""Modelled residents per 100 m cell (one hectare). Cells under one resident stay clear."""


def median_composite(stack: NDArray[np.floating]) -> NDArray[np.float32]:
    """Per-pixel median over axis 0, ignoring NaN; NaN where nothing was observed."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=RuntimeWarning)
        return np.nanmedian(stack, axis=0).astype(np.float32)


def stretch_to_byte(
    reflectance: NDArray[np.floating],
    lo: float = TRUE_COLOUR_RANGE[0],
    hi: float = TRUE_COLOUR_RANGE[1],
    gamma: float = TRUE_COLOUR_GAMMA,
) -> NDArray[np.uint8]:
    """Linear stretch to 1..255 with gamma; 0 is reserved for no data (NaN)."""
    scaled = np.clip((np.nan_to_num(reflectance, nan=lo) - lo) / (hi - lo), 0, 1) ** gamma
    out = (1 + np.round(scaled * 254)).astype(np.uint8)
    out[np.isnan(reflectance)] = 0
    return out


def _rgba(shape: tuple[int, ...]) -> NDArray[np.uint8]:
    return np.zeros((4, *shape), dtype=np.uint8)


def built_up_rgba(
    built_m2: NDArray[np.floating],
    nodata: float | None,
    colour: tuple[int, int, int] = AMBER,
) -> NDArray[np.uint8]:
    """Single hue; opacity follows the built-up share of the cell. Empty cells are clear."""
    values = built_m2.astype(np.float32)
    share = np.clip(values / GHSL_CELL_M2, 0, 1)
    valid = values > 0
    if nodata is not None:
        valid &= values != nodata
    out = _rgba(values.shape)
    for band, c in enumerate(colour):
        out[band][valid] = c
    out[3][valid] = np.round(40 + share[valid] * 200).astype(np.uint8)
    return out


def ramp_rgba(
    values: NDArray[np.floating], stops: list[RampStop], *, clear_below: bool = False
) -> NDArray[np.uint8]:
    """Piecewise-linear colour and opacity between fixed stops, clamped at both ends.
    NaN stays clear; so do values below the first stop when ``clear_below`` is set."""
    levels = np.array([s[0] for s in stops], dtype=np.float64)
    if np.any(np.diff(levels) <= 0):
        raise ValueError("Ramp stops must increase")
    v = values.astype(np.float64)
    shown = np.isfinite(v)
    if clear_below:
        shown &= v >= levels[0]
    clipped = np.clip(np.where(shown, v, levels[0]), levels[0], levels[-1])
    out = _rgba(values.shape)
    for band in range(4):
        channel = np.interp(clipped, levels, [s[1][band] for s in stops])
        out[band] = np.where(shown, np.round(channel), 0).astype(np.uint8)
    return out


def categorical_rgba(
    classes: NDArray[np.integer], palette: dict[int, tuple[int, int, int]], alpha: int = 210
) -> NDArray[np.uint8]:
    out = _rgba(classes.shape)
    for value, colour in palette.items():
        hit = classes == value
        for band, c in enumerate(colour):
            out[band][hit] = c
        out[3][hit] = alpha
    return out


@dataclass(frozen=True)
class Difference:
    rgba: NDArray[np.uint8]
    gained: int
    lost: int
    unchanged: int
    unobserved: int


def water_difference(before: NDArray[np.integer], after: NDArray[np.integer]) -> Difference:
    """Water gained (cyan) and lost (red) between two observed-extent epochs on one grid.
    Pixels unobserved in either epoch are left clear and counted separately."""
    if before.shape != after.shape:
        raise ValueError("Epochs must share one grid")
    observed = np.isin(before, (LAND, WATER)) & np.isin(after, (LAND, WATER))
    gained = observed & (before == LAND) & (after == WATER)
    lost = observed & (before == WATER) & (after == LAND)
    out = _rgba(before.shape)
    for mask, colour in ((gained, CYAN), (lost, RED)):
        for band, c in enumerate(colour):
            out[band][mask] = c
        out[3][mask] = 230
    return Difference(
        rgba=out,
        gained=int(gained.sum()),
        lost=int(lost.sum()),
        unchanged=int((observed & ~gained & ~lost).sum()),
        unobserved=int((~observed).sum()),
    )


def built_difference(
    before: NDArray[np.floating],
    after: NDArray[np.floating],
    nodata: float | None,
    min_change_m2: float = BUILT_CHANGE_MIN_M2,
) -> Difference:
    """Modelled built-up gain (amber) and loss (cyan) per cell, only beyond the threshold.
    Opacity follows the size of the change."""
    if before.shape != after.shape:
        raise ValueError("Epochs must share one grid")
    a = before.astype(np.float32)
    b = after.astype(np.float32)
    valid = np.isfinite(a) & np.isfinite(b)
    if nodata is not None:
        valid &= (a != nodata) & (b != nodata)
    delta = np.where(valid, b - a, 0)
    gained = valid & (delta >= min_change_m2)
    lost = valid & (delta <= -min_change_m2)
    strength = np.clip(np.abs(delta) / GHSL_CELL_M2, 0, 1)
    out = _rgba(a.shape)
    for mask, colour in ((gained, AMBER), (lost, CYAN)):
        for band, c in enumerate(colour):
            out[band][mask] = c
        out[3][mask] = np.round(90 + strength[mask] * 160).astype(np.uint8)
    return Difference(
        rgba=out,
        gained=int(gained.sum()),
        lost=int(lost.sum()),
        unchanged=int((valid & ~gained & ~lost).sum()),
        unobserved=int((~valid).sum()),
    )


def class_change_rgba(
    before: NDArray[np.integer],
    after: NDArray[np.integer],
    *,
    water: int,
    green: int,
    no_class: int,
    include_green: bool = True,
) -> NDArray[np.uint8]:
    """Water gained (cyan) and lost (red) first, then green gained (emerald) and lost
    (amber). Unchanged and unobserved pixels stay clear."""
    if before.shape != after.shape:
        raise ValueError("Epochs must share one grid")
    observed = (before != no_class) & (after != no_class)
    changed = observed & (before != after)
    layers = [
        (changed & (after == water), CYAN),
        (changed & (before == water), RED),
    ]
    if include_green:
        layers += [
            (changed & (after == green) & (before != water), EMERALD),
            (changed & (before == green) & (after != water), AMBER),
        ]
    out = _rgba(before.shape)
    for mask, colour in layers:
        for band, c in enumerate(colour):
            out[band][mask] = c
        out[3][mask] = 220
    return out

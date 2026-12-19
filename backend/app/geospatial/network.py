"""Road-graph helpers shared by `just graph` and the mobility API.

Every length is measured on EPSG:32644 geometry. Travel times are free-flow estimates from
posted limits or an assumed speed per road class; they ignore traffic, signals and turns
and are never presented as live conditions.
"""

from __future__ import annotations

from collections.abc import Hashable, Iterable, Sequence

import numpy as np
import shapely
from numpy.typing import NDArray
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from scipy.ndimage import binary_dilation
from shapely.geometry import LineString, MultiPolygon, Polygon, shape

CLASS_ORDER = (
    "motorway",
    "trunk",
    "primary",
    "secondary",
    "tertiary",
    "unclassified",
    "residential",
    "living_street",
    "road",
)
"""Drivable OSM highway classes, most to least important. Links take their parent class."""

MAJOR_CLASSES = frozenset(CLASS_ORDER[:5])

SPEED_KPH: dict[str, float] = {
    "motorway": 80.0,
    "trunk": 60.0,
    "primary": 50.0,
    "secondary": 40.0,
    "tertiary": 30.0,
    "unclassified": 25.0,
    "residential": 20.0,
    "living_street": 10.0,
    "road": 20.0,
}
"""Assumed free-flow speed where no maxspeed is tagged."""

CENTRALITY_BREAKS = (0.50, 0.80, 0.95)
"""Quantiles of the non-zero edge betweenness that start classes 2, 3 and 4: class 4 is the
top 5% of edges that lie on any sampled shortest path."""


def road_class(highway: str | Sequence[str] | None) -> str:
    """Most important class among the (possibly merged) highway values; links -> parent."""
    values = [highway] if isinstance(highway, str) else list(highway or [])
    found = [v.removesuffix("_link") for v in values if v]
    ranked = [v for v in found if v in CLASS_ORDER]
    if not ranked:
        return "road"
    return min(ranked, key=CLASS_ORDER.index)


def class_speeds() -> dict[str, float]:
    """Speed table keyed by every highway value OSMnx will see, links included."""
    table = dict(SPEED_KPH)
    for cls in CLASS_ORDER[:5]:
        table[f"{cls}_link"] = SPEED_KPH[cls]
    return table


def travel_time_s(length_m: NDArray[np.floating] | float, speed_kph: NDArray[np.floating] | float):
    return np.asarray(length_m, dtype=np.float64) / (np.asarray(speed_kph, dtype=np.float64) / 3.6)


def centrality_classes(
    values: NDArray[np.floating], breaks: Sequence[float] = CENTRALITY_BREAKS
) -> NDArray[np.uint8]:
    """0 for edges on no sampled path; 1 up to the first break, then one class per break."""
    out = np.zeros(values.shape, dtype=np.uint8)
    positive = values > 0
    if not positive.any():
        return out
    thresholds = np.quantile(values[positive], breaks)
    out[positive] = 1
    for cls, t in enumerate(thresholds, start=2):
        out[positive & (values >= t)] = cls
    return out


def top_share_overlap(a: NDArray[np.floating], b: NDArray[np.floating], share: float) -> float:
    """Jaccard overlap of the top `share` of edges by two centrality estimates."""
    n = max(1, round(a.size * share))
    top_a = set(np.argsort(a)[-n:].tolist())
    top_b = set(np.argsort(b)[-n:].tolist())
    return len(top_a & top_b) / len(top_a | top_b)


TWO_WAY_TOLERANCE_M = 0.5


def road_length_m(edges: Iterable[tuple[Hashable, Hashable, float]]) -> float:
    """Length of road with a two-way road counted once. A directed edge whose reverse exists
    with the same length (within 0.5 m) is half of a two-way road."""
    by_pair: dict[tuple[Hashable, Hashable], list[float]] = {}
    for u, v, length in edges:
        by_pair.setdefault((u, v), []).append(length)
    total = 0.0
    for (u, v), lengths in by_pair.items():
        reverse = by_pair.get((v, u), []) if u != v else []
        for length in lengths:
            two_way = any(abs(length - r) <= TWO_WAY_TOLERANCE_M for r in reverse)
            total += length / 2 if two_way else length
    return total


def reach_polygons(
    segments: Iterable[tuple[LineString, int]],
    n_bands: int,
    cell_m: float = 50.0,
    buffer_cells: int = 2,
) -> list[Polygon | MultiPolygon | None]:
    """Area within ``buffer_cells * cell_m`` of road segments, cumulative per time band.

    ``segments`` are (projected line, band index) pairs; band k includes every segment of
    bands 0..k. Rasterised on a ``cell_m`` grid, dilated, then traced back to polygons, so
    lakes and fields far from any reached road stay outside.
    """
    items = [(line, band) for line, band in segments if not line.is_empty]
    if not items:
        return [None] * n_bands
    bounds = np.array([line.bounds for line, _ in items])
    pad = (buffer_cells + 2) * cell_m
    west, south = bounds[:, 0].min() - pad, bounds[:, 1].min() - pad
    east, north = bounds[:, 2].max() + pad, bounds[:, 3].max() + pad
    width = int(np.ceil((east - west) / cell_m))
    height = int(np.ceil((north - south) / cell_m))
    transform = from_origin(west, north, cell_m, cell_m)
    # Drawn latest band first, so where pieces overlap the earliest band wins.
    bands = np.asarray(
        rasterize(
            ((line, band + 1) for line, band in sorted(items, key=lambda i: -i[1])),
            out_shape=(height, width),
            transform=transform,
            fill=0,
            dtype="int16",
            all_touched=True,
        )
    )
    structure = np.ones((3, 3), dtype=bool)
    out: list[Polygon | MultiPolygon | None] = []
    for k in range(1, n_bands + 1):
        mask = (bands > 0) & (bands <= k)
        if not mask.any():
            out.append(None)
            continue
        mask = binary_dilation(mask, structure=structure, iterations=buffer_cells)
        polys = [
            shape(geom)
            for geom, value in shapes(mask.astype(np.uint8), mask=mask, transform=transform)
            if value == 1
        ]
        merged = shapely.union_all(polys)
        out.append(merged if isinstance(merged, Polygon | MultiPolygon) else None)
    return out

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
from rasterio.features import shapes
from rasterio.transform import from_origin
from scipy.ndimage import binary_dilation
from shapely.geometry import MultiPolygon, Polygon, shape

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


def line_samples(
    xy: NDArray[np.floating], path: NDArray[np.integer], spacing: float
) -> tuple[NDArray[np.float64], NDArray[np.int64], NDArray[np.float64]]:
    """Points along polylines no further apart than ``spacing``, vertices included.

    ``xy`` holds the vertices of every line in order and ``path`` the line each vertex
    belongs to. Returns the points, the line of each point and how far along its line
    the point lies, as a fraction of the line's length (0 for a zero-length line).
    """
    xy = np.asarray(xy, dtype=np.float64)
    path = np.asarray(path, dtype=np.int64)
    if len(xy) < 2:
        return np.empty((0, 2)), np.empty(0, dtype=np.int64), np.empty(0)
    same = path[:-1] == path[1:]
    a, b, line = xy[:-1][same], xy[1:][same], path[:-1][same]
    length = np.hypot(*(b - a).T)
    ends = np.cumsum(length)
    starts = ends - length
    lines, first_seg = np.unique(line, return_index=True)
    along_start = starts - starts[first_seg][np.searchsorted(lines, line)]
    line_length = np.bincount(line, weights=length)

    steps = np.maximum(1, np.ceil(length / spacing).astype(np.int64))
    seg = np.repeat(np.arange(len(a)), steps + 1)
    first = np.repeat(np.cumsum(steps + 1) - (steps + 1), steps + 1)
    t = (np.arange(len(seg)) - first) / steps[seg]
    total = line_length[line[seg]]
    along = along_start[seg] + t * length[seg]
    fraction = np.divide(along, total, out=np.zeros_like(along), where=total > 0)
    return a[seg] + (b - a)[seg] * t[:, None], line[seg], fraction


POINT_BLOCK = 250_000


def reach_polygons(
    points: NDArray[np.floating],
    band: NDArray[np.integer],
    n_bands: int,
    cell_m: float = 50.0,
    buffer_cells: int = 2,
) -> list[Polygon | MultiPolygon | None]:
    """Area within ``buffer_cells * cell_m`` of reached road points, cumulative per band.

    ``points`` are projected samples along reached roads, no more than half a cell apart,
    and ``band`` the time band of each; band k includes every point of bands 0..k. Points
    are binned to a ``cell_m`` grid, dilated, then traced back to polygons, so lakes and
    fields far from any reached road stay outside.
    """
    if len(points) == 0:
        return [None] * n_bands
    pad = (buffer_cells + 2) * cell_m
    west, south = points.min(axis=0).astype(np.float64) - pad
    east, north = points.max(axis=0).astype(np.float64) + pad
    width = int(np.ceil((east - west) / cell_m))
    height = int(np.ceil((north - south) / cell_m))
    transform = from_origin(west, north, cell_m, cell_m)
    # First band to reach each cell, filled a block of points at a time to keep memory low.
    first = np.full((height, width), n_bands, dtype=np.int16)
    for lo in range(0, len(points), POINT_BLOCK):
        xy = points[lo : lo + POINT_BLOCK].astype(np.float64)
        b = band[lo : lo + POINT_BLOCK]
        col = ((xy[:, 0] - west) // cell_m).astype(np.int64)
        row = ((north - xy[:, 1]) // cell_m).astype(np.int64)
        for k in range(n_bands):
            r, c = row[b == k], col[b == k]
            first[r, c] = np.minimum(first[r, c], k)
    structure = np.ones((3, 3), dtype=bool)
    out: list[Polygon | MultiPolygon | None] = []
    for k in range(n_bands):
        mask = first <= k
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

"""Shortest free-flow routes and drive-time reach on the OSM road graph from `just graph`.

The API loads the routing arrays once, keeps only the largest strongly connected part (so
every snapped pair has a path), and runs SciPy's compiled Dijkstra on free-flow times from
EPSG:32644 lengths. Nothing here is traffic: there are no live or historical speeds.
"""

from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Sequence
from contextlib import suppress
from dataclasses import dataclass, replace
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from threading import Lock
from typing import Any

import numpy as np
from numpy.typing import NDArray
from scipy.sparse import csr_array
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import KDTree
from shapely.geometry import LineString, mapping

from app.geospatial.network import CLASS_ORDER, SPEED_KPH, line_samples, reach_polygons
from app.geospatial.projection import WGS84, get_transformer, transform_geometry
from app.schemas.city import City
from app.schemas.mobility import (
    NetworkSummary,
    ReachBand,
    ReachResult,
    RouteResult,
    SnappedPoint,
    SpeedClass,
)
from app.services.registry import Registry

NETWORK_DATASET_ID = "dejaview_road_graph"
OSM_DATASET_ID = "osm_geofabrik_southern_zone"
MAX_SNAP_M = 500.0
REACH_CELL_M = 50.0
REACH_BUFFER_CELLS = 2
MAX_REACH_MINUTES = 30
VIA_MIN_M = 200.0
SAMPLE_CHUNK_EDGES = 50_000
REACH_CHUNK_NODES = 20_000

CLASS_LABELS = {
    "motorway": "Motorway",
    "trunk": "Trunk road",
    "primary": "Primary road",
    "secondary": "Secondary road",
    "tertiary": "Tertiary road",
    "unclassified": "Unclassified road",
    "residential": "Residential street",
    "living_street": "Living street",
    "road": "Road of unknown class",
}

CAVEATS = [
    "Free-flow estimates: posted limits where OpenStreetMap has a maxspeed, otherwise an "
    "assumed speed per road class. No traffic, signals, turns or congestion; this is not a "
    "journey-time prediction and not live traffic.",
    "Only public drivable roads mapped in OpenStreetMap. Missing or mis-tagged roads, "
    "one-way errors and access restrictions change the result.",
    "Lengths are measured along EPSG:32644 geometry.",
]
REACH_CAVEAT = (
    "Shaded areas lie within {buffer} m of a road reachable in the time. They are not "
    "everywhere one can be, and lakes or fields between roads are left out."
)


class MobilityError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass(frozen=True)
class NetworkPaths:
    work: Path
    arrays: Path
    summary: Path
    tiles: Path


def network_paths(data_dir: Path, city_id: str) -> NetworkPaths:
    processed = data_dir / "processed" / "network"
    return NetworkPaths(
        work=processed / "work",
        arrays=processed / f"{city_id}-drive.npz",
        summary=processed / f"{city_id}-network.json",
        tiles=data_dir / "tiles" / f"{city_id}-roads.pmtiles",
    )


@dataclass(frozen=True)
class RoadNetwork:
    graph: csr_array
    """Main strongly connected part as a free-flow time matrix (seconds), rows = from node.
    Parallel edges keep the fastest; ``graph_edge`` is its edge index, entry for entry."""
    graph_edge: NDArray[np.int64]
    node_xy: NDArray[np.float64]
    main_nodes: NDArray[np.int64]
    tree: KDTree
    edge_length_m: NDArray[np.float32]
    edge_time_s: NDArray[np.float32]
    edge_name: NDArray[np.int32]
    names: NDArray[np.str_]
    geom_offsets: NDArray[np.int64]
    geom_xy: NDArray[np.float32]
    sample_offsets: NDArray[np.int64]
    """Points every half reach cell along each edge, computed once: edge i owns
    ``sample_xy[sample_offsets[i]:sample_offsets[i + 1]]``."""
    sample_xy: NDArray[np.float32]
    sample_fraction: NDArray[np.float32]
    edge_u: NDArray[np.int64]
    edge_v: NDArray[np.int64]
    ordered: NDArray[np.int64]
    """Every usable edge, slower parallels included, sorted by from node, to node and time."""

    def without(self, edges: NDArray[np.int64]) -> RoadNetwork:
        """The same network with these edges closed; an open parallel edge takes over."""
        ordered = self.ordered[~np.isin(self.ordered, edges)]
        graph, graph_edge = _time_matrix(
            self.edge_u, self.edge_v, self.edge_time_s, ordered, len(self.node_xy)
        )
        return replace(self, graph=graph, graph_edge=graph_edge, ordered=ordered)

    def line(self, edge: int) -> NDArray[np.float64]:
        a, b = self.geom_offsets[edge], self.geom_offsets[edge + 1]
        return self.geom_xy[a:b].astype(np.float64)

    def edge_between(self, a: int, b: int) -> int:
        lo, hi = self.graph.indptr[a], self.graph.indptr[a + 1]
        k = lo + int(np.searchsorted(self.graph.indices[lo:hi], b))
        return int(self.graph_edge[k])


def _time_matrix(
    u: NDArray[np.int64],
    v: NDArray[np.int64],
    times: NDArray[np.floating],
    ordered: NDArray[np.int64],
    n: int,
) -> tuple[csr_array, NDArray[np.int64]]:
    """Time matrix keeping the first, so fastest, of each run of parallel edges."""
    fastest = np.ones(len(ordered), dtype=bool)
    fastest[1:] = (u[ordered][1:] != u[ordered][:-1]) | (v[ordered][1:] != v[ordered][:-1])
    keep = ordered[fastest]
    indptr = np.concatenate([[0], np.cumsum(np.bincount(u[keep], minlength=n))])
    weights = times[keep].astype(np.float64)
    return csr_array((weights, v[keep].astype(np.int32), indptr), shape=(n, n)), keep


def _edge_samples(
    xy: NDArray[np.float32], offsets: NDArray[np.int64]
) -> tuple[NDArray[np.int64], NDArray[np.float32], NDArray[np.float32]]:
    """Sample offsets, points and fractions for every edge, worked out a block of edges at a
    time: all at once needs about 900 MB for the city, too much for a small server."""
    n = len(offsets) - 1
    counts = np.zeros(n, dtype=np.int64)
    points = [np.empty((0, 2), dtype=np.float32)]
    fractions = [np.empty(0, dtype=np.float32)]
    for lo in range(0, n, SAMPLE_CHUNK_EDGES):
        hi = min(lo + SAMPLE_CHUNK_EDGES, n)
        owner = np.repeat(np.arange(hi - lo), np.diff(offsets[lo : hi + 1]))
        p, edge, f = line_samples(xy[offsets[lo] : offsets[hi]], owner, REACH_CELL_M / 2)
        counts[lo:hi] = np.bincount(edge, minlength=hi - lo)
        points.append(p.astype(np.float32))
        fractions.append(f.astype(np.float32))
    return (
        np.concatenate([[0], np.cumsum(counts)]),
        np.concatenate(points),
        np.concatenate(fractions),
    )


def load_network(path: Path) -> RoadNetwork:
    with np.load(path, allow_pickle=False) as z:
        arrays = {k: z[k] for k in z.files}
    main = arrays["node_main"]
    u, v = arrays["edge_u"].astype(np.int64), arrays["edge_v"].astype(np.int64)
    times = arrays["edge_time_s"]
    keep = np.flatnonzero(main[u] & main[v] & (u != v))
    ordered = keep[np.lexsort((times[keep], v[keep], u[keep]))]
    graph, graph_edge = _time_matrix(u, v, times, ordered, len(main))
    xy = np.column_stack([arrays["node_x"], arrays["node_y"]])
    main_nodes = np.flatnonzero(main)
    offsets = arrays["geom_offsets"]
    sample_offsets, sample_xy, sample_fraction = _edge_samples(arrays["geom_xy"], offsets)
    return RoadNetwork(
        graph=graph,
        graph_edge=graph_edge,
        node_xy=xy,
        main_nodes=main_nodes,
        tree=KDTree(xy[main_nodes]),
        edge_length_m=arrays["edge_length_m"],
        edge_time_s=times,
        edge_name=arrays["edge_name"],
        names=arrays["names"],
        geom_offsets=offsets,
        geom_xy=arrays["geom_xy"],
        sample_offsets=sample_offsets,
        sample_xy=sample_xy,
        sample_fraction=sample_fraction,
        edge_u=u,
        edge_v=v,
        ordered=ordered,
    )


_LOAD_LOCK = Lock()


@lru_cache(maxsize=2)
def _cached_network(path: Path, mtime: float) -> RoadNetwork:
    return load_network(path)


def network_for(registry: Registry, city_id: str) -> RoadNetwork:
    path = network_paths(registry.data_dir, city_id).arrays
    if not path.is_file():
        raise MobilityError(
            404, "network_not_built", "The road graph is not built here. Run `just graph`."
        )
    # One load at a time: a request that arrives while the roads are loading waits for them.
    with _LOAD_LOCK:
        return _cached_network(path, path.stat().st_mtime)


def warm_network(registry: Registry, city_id: str) -> None:
    """Load the roads after the panel's first response, so the first drive does not wait."""
    with suppress(MobilityError):
        network_for(registry, city_id)


def network_provenance(registry: Registry) -> list[Any]:
    return [
        registry.provenance_for(ds)
        for ds in (NETWORK_DATASET_ID, OSM_DATASET_ID)
        if registry.dataset(ds) is not None
    ]


def network_summary(registry: Registry, city_id: str) -> NetworkSummary:
    speeds = [
        SpeedClass(road_class=c, label=CLASS_LABELS[c], speed_kph=SPEED_KPH[c]) for c in CLASS_ORDER
    ]
    path = network_paths(registry.data_dir, city_id).summary
    if not path.is_file():
        return NetworkSummary(
            city_id=city_id,
            available=False,
            unavailable_reason="The road graph is not built here. Run `just graph`.",
            speeds=speeds,
            caveats=CAVEATS,
        )
    raw = json.loads(path.read_text(encoding="utf-8"))
    return NetworkSummary(
        city_id=city_id,
        available=True,
        nodes=raw["nodes"],
        edges=raw["edges"],
        length_km=raw["length_km"],
        weak_components=raw["weak_components"],
        strong_components=raw["strong_components"],
        main_share=raw["main_share"],
        maxspeed_tagged_share=raw["maxspeed_tagged_share"],
        centrality_sources=raw["centrality"]["sources"],
        centrality_stability=raw["centrality"]["top5_overlap_between_halves"],
        speeds=speeds,
        caveats=CAVEATS,
        provenance=network_provenance(registry),
    )


def snap(net: RoadNetwork, city: City, lon: float, lat: float) -> tuple[int, SnappedPoint]:
    x, y = get_transformer(WGS84, city.projected_crs).transform(lon, lat)
    distance, k = net.tree.query([x, y])
    node = int(net.main_nodes[int(k)])
    if distance > MAX_SNAP_M:
        raise MobilityError(
            422,
            "no_road_nearby",
            f"No connected public road within {MAX_SNAP_M:.0f} m of ({lat:.5f}, {lon:.5f}).",
        )
    sx, sy = net.node_xy[node]
    slon, slat = get_transformer(city.projected_crs, WGS84).transform(sx, sy)
    return node, SnappedPoint(
        lon=lon,
        lat=lat,
        snapped_lon=round(float(slon), 6),
        snapped_lat=round(float(slat), 6),
        snap_distance_m=round(float(distance), 1),
    )


def _geojson(geom: Any, crs: str, simplify_m: float = 0.0) -> dict[str, Any]:
    if simplify_m:
        geom = geom.simplify(simplify_m, preserve_topology=True)
    return mapping(transform_geometry(geom, crs, WGS84))


def path_edges(
    net: RoadNetwork, pred: NDArray[np.integer], start: int, end: int
) -> list[int] | None:
    """Edges of the shortest path from a Dijkstra predecessor row; None when unreachable."""
    if start == end:
        return []
    if pred[end] < 0:
        return None
    path = [end]
    while path[-1] != start:
        path.append(int(pred[path[-1]]))
    path.reverse()
    return [net.edge_between(p, q) for p, q in pairwise(path)]


def path_coords(net: RoadNetwork, edges: Sequence[int]) -> NDArray[np.float64]:
    parts = [net.line(e) for e in edges]
    return np.concatenate([parts[0], *(p[1:] for p in parts[1:])])


def route(
    registry: Registry, city: City, origin: tuple[float, float], destination: tuple[float, float]
) -> RouteResult:
    net = network_for(registry, city.id)
    a, snapped_a = snap(net, city, *origin)
    b, snapped_b = snap(net, city, *destination)
    if a == b:
        raise MobilityError(422, "same_point", "Both points snap to the same road junction.")
    _, pred = dijkstra(net.graph, indices=a, return_predecessors=True)
    edges = path_edges(net, pred, a, b)
    if edges is None:
        raise MobilityError(422, "no_route", "No drivable route joins these two points.")
    coords = path_coords(net, edges)
    by_name: dict[str, float] = defaultdict(float)
    for e in edges:
        if net.edge_name[e] >= 0:
            by_name[str(net.names[net.edge_name[e]])] += float(net.edge_length_m[e])
    via = [n for n, m in sorted(by_name.items(), key=lambda kv: -kv[1]) if m >= VIA_MIN_M][:3]
    return RouteResult(
        city_id=city.id,
        origin=snapped_a,
        destination=snapped_b,
        length_m=round(float(net.edge_length_m[edges].sum()), 1),
        free_flow_s=round(float(net.edge_time_s[edges].sum()), 1),
        via=via,
        geometry=_geojson(LineString(coords), city.projected_crs),
        caveats=CAVEATS,
        provenance=network_provenance(registry),
    )


def _ranges(
    offsets: NDArray[np.integer], ids: NDArray[np.integer]
) -> tuple[NDArray[np.int64], NDArray[np.int64]]:
    """Concatenated ``offsets[i]:offsets[i + 1]`` for each id, and the length of each."""
    starts = offsets[ids].astype(np.int64)
    counts = offsets[ids + 1].astype(np.int64) - starts
    shift = np.repeat(starts - np.cumsum(counts) + counts, counts)
    return shift + np.arange(int(counts.sum())), counts


def _reach_samples(
    net: RoadNetwork, dist: NDArray[np.float64], limits: Sequence[float]
) -> tuple[NDArray[np.float32], NDArray[np.uint8]]:
    """Points every half cell along roads leaving reached junctions, with the first band
    each is reached in. Time along an edge is interpolated by distance, so an edge that
    crosses a limit is split at it; points past the last limit are dropped."""
    all_reached = np.flatnonzero(np.isfinite(dist))
    points = [np.empty((0, 2), dtype=np.float32)]
    bands = [np.empty(0, dtype=np.uint8)]
    for lo in range(0, len(all_reached), REACH_CHUNK_NODES):  # in blocks, to keep memory low
        reached = all_reached[lo : lo + REACH_CHUNK_NODES]
        entry, counts = _ranges(net.graph.indptr, reached)
        sample, per_entry = _ranges(net.sample_offsets, net.graph_edge[entry])
        start_s = np.repeat(dist[reached], counts)
        owner = np.repeat(np.arange(len(entry)), per_entry)
        seconds = start_s[owner] + net.graph.data[entry][owner] * net.sample_fraction[sample]
        keep = seconds <= limits[-1]
        band = np.searchsorted(np.asarray(limits, dtype=np.float64), seconds[keep], side="left")
        points.append(net.sample_xy[sample[keep]])
        bands.append(band.astype(np.uint8))
    return np.concatenate(points), np.concatenate(bands)


def reach(
    registry: Registry, city: City, origin: tuple[float, float], minutes: Sequence[int]
) -> ReachResult:
    bands = sorted(set(minutes))
    if not bands or bands[0] < 1 or bands[-1] > MAX_REACH_MINUTES or len(bands) > 4:
        raise MobilityError(
            422,
            "bad_minutes",
            f"Give one to four time limits between 1 and {MAX_REACH_MINUTES} minutes.",
        )
    net = network_for(registry, city.id)
    node, snapped = snap(net, city, *origin)
    limits = [m * 60.0 for m in bands]
    dist = np.asarray(dijkstra(net.graph, indices=node, limit=limits[-1]), dtype=np.float64)
    polygons = reach_polygons(
        *_reach_samples(net, dist, limits),
        len(bands),
        cell_m=REACH_CELL_M,
        buffer_cells=REACH_BUFFER_CELLS,
    )
    buffer_m = REACH_CELL_M * REACH_BUFFER_CELLS
    return ReachResult(
        city_id=city.id,
        origin=snapped,
        buffer_m=buffer_m,
        bands=[
            ReachBand(
                minutes=m,
                area_km2=round(p.area / 1e6, 2) if p is not None else 0.0,
                geometry=_geojson(p, city.projected_crs, simplify_m=REACH_CELL_M / 2)
                if p is not None
                else None,
            )
            for m, p in zip(bands, polygons, strict=True)
        ],
        caveats=[*CAVEATS, REACH_CAVEAT.format(buffer=round(buffer_m))],
        provenance=network_provenance(registry),
    )

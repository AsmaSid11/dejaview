"""Shortest free-flow routes and drive-time reach on the OSM road graph from `just graph`.

The API loads the routing arrays once, keeps only the largest strongly connected part (so
every snapped pair has a path), and runs SciPy's compiled Dijkstra on free-flow times from
EPSG:32644 lengths. Nothing here is traffic: there are no live or historical speeds.
"""

from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray
from scipy.sparse import csr_array
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import KDTree
from shapely.geometry import LineString, mapping
from shapely.ops import substring

from app.geospatial.network import CLASS_ORDER, SPEED_KPH, reach_polygons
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

    def line(self, edge: int) -> NDArray[np.float64]:
        a, b = self.geom_offsets[edge], self.geom_offsets[edge + 1]
        return self.geom_xy[a:b].astype(np.float64)

    def edge_between(self, a: int, b: int) -> int:
        lo, hi = self.graph.indptr[a], self.graph.indptr[a + 1]
        k = lo + int(np.searchsorted(self.graph.indices[lo:hi], b))
        return int(self.graph_edge[k])


def load_network(path: Path) -> RoadNetwork:
    with np.load(path, allow_pickle=False) as z:
        arrays = {k: z[k] for k in z.files}
    main = arrays["node_main"]
    u, v = arrays["edge_u"].astype(np.int64), arrays["edge_v"].astype(np.int64)
    times = arrays["edge_time_s"]
    keep = np.flatnonzero(main[u] & main[v] & (u != v))
    keep = keep[np.lexsort((times[keep], v[keep], u[keep]))]
    fastest = np.ones(len(keep), dtype=bool)
    fastest[1:] = (u[keep][1:] != u[keep][:-1]) | (v[keep][1:] != v[keep][:-1])
    keep = keep[fastest]
    n = len(main)
    indptr = np.concatenate([[0], np.cumsum(np.bincount(u[keep], minlength=n))])
    weights = times[keep].astype(np.float64)
    graph = csr_array((weights, v[keep].astype(np.int32), indptr), shape=(n, n))
    xy = np.column_stack([arrays["node_x"], arrays["node_y"]])
    main_nodes = np.flatnonzero(main)
    return RoadNetwork(
        graph=graph,
        graph_edge=keep,
        node_xy=xy,
        main_nodes=main_nodes,
        tree=KDTree(xy[main_nodes]),
        edge_length_m=arrays["edge_length_m"],
        edge_time_s=times,
        edge_name=arrays["edge_name"],
        names=arrays["names"],
        geom_offsets=arrays["geom_offsets"],
        geom_xy=arrays["geom_xy"],
    )


@lru_cache(maxsize=2)
def _cached_network(path: Path, mtime: float) -> RoadNetwork:
    return load_network(path)


def network_for(registry: Registry, city_id: str) -> RoadNetwork:
    path = network_paths(registry.data_dir, city_id).arrays
    if not path.is_file():
        raise MobilityError(
            404, "network_not_built", "The road graph is not built here. Run `just graph`."
        )
    return _cached_network(path, path.stat().st_mtime)


def _provenance(registry: Registry) -> list[Any]:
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
        provenance=_provenance(registry),
    )


def _snap(net: RoadNetwork, city: City, lon: float, lat: float) -> tuple[int, SnappedPoint]:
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


def route(
    registry: Registry, city: City, origin: tuple[float, float], destination: tuple[float, float]
) -> RouteResult:
    net = network_for(registry, city.id)
    a, snapped_a = _snap(net, city, *origin)
    b, snapped_b = _snap(net, city, *destination)
    if a == b:
        raise MobilityError(422, "same_point", "Both points snap to the same road junction.")
    _, pred = dijkstra(net.graph, indices=a, return_predecessors=True)
    if pred[b] < 0:
        raise MobilityError(422, "no_route", "No drivable route joins these two points.")
    path = [b]
    while path[-1] != a:
        path.append(int(pred[path[-1]]))
    path.reverse()
    edges = [net.edge_between(p, q) for p, q in pairwise(path)]
    parts = [net.line(e) for e in edges]
    coords = np.concatenate([parts[0], *(p[1:] for p in parts[1:])])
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
        provenance=_provenance(registry),
    )


def _ranges(
    offsets: NDArray[np.integer], ids: NDArray[np.integer]
) -> tuple[NDArray[np.int64], NDArray[np.int64]]:
    """Concatenated ``offsets[i]:offsets[i + 1]`` for each id, and the length of each."""
    starts = offsets[ids].astype(np.int64)
    counts = offsets[ids + 1].astype(np.int64) - starts
    shift = np.repeat(starts - np.cumsum(counts) + counts, counts)
    return shift + np.arange(int(counts.sum())), counts


def _reach_segments(
    net: RoadNetwork, dist: NDArray[np.float64], limits: Sequence[float]
) -> tuple[NDArray[np.float64], NDArray[np.int64], NDArray[np.int64]]:
    """Reached road pieces as flat vertices, line index per vertex and band per line.

    An edge that stays inside one band is taken whole; an edge that crosses a limit is cut
    at it, each piece in the band it falls in.
    """
    reached = np.flatnonzero(np.isfinite(dist))
    entry, counts = _ranges(net.graph.indptr, reached)
    start_s = np.repeat(dist[reached], counts)
    edge_s = net.graph.data[entry]
    edge = net.graph_edge[entry]
    lim = np.asarray(limits, dtype=np.float64)
    first = np.searchsorted(lim, start_s, side="left")
    whole = first == np.searchsorted(lim, start_s + edge_s, side="left")

    vertex, n_vertices = _ranges(net.geom_offsets, edge[whole])
    xy = [net.geom_xy[vertex].astype(np.float64)]
    path = [np.repeat(np.arange(len(n_vertices)), n_vertices)]
    band = [first[whole]]
    next_path = len(n_vertices)
    for e, tu, w in zip(edge[~whole], start_s[~whole], edge_s[~whole], strict=True):
        line = LineString(net.line(int(e)))
        start = 0.0
        for b, limit in enumerate(lim):
            end = min(1.0, (limit - tu) / w)
            if end <= start:
                continue
            piece = substring(line, start, end, normalized=True)
            if isinstance(piece, LineString) and piece.length > 0:
                coords = np.asarray(piece.coords, dtype=np.float64)
                xy.append(coords)
                path.append(np.full(len(coords), next_path))
                band.append(np.array([b]))
                next_path += 1
            start = end
            if start >= 1.0:
                break
    return np.concatenate(xy), np.concatenate(path), np.concatenate(band)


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
    node, snapped = _snap(net, city, *origin)
    limits = [m * 60.0 for m in bands]
    dist = np.asarray(dijkstra(net.graph, indices=node, limit=limits[-1]), dtype=np.float64)
    polygons = reach_polygons(
        *_reach_segments(net, dist, limits),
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
        provenance=_provenance(registry),
    )

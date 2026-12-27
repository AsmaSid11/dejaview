"""Drivable OSM road graph for one city: routing arrays, components, centrality and tiles.

    just graph
    uv run --project backend --group network python -m scripts.network.build_graph

Needs `just tiles-basemap` (the city extract) and Docker. Steps (recorded in
data/runs/<utc>-road-graph.json):
  1. osmium tags-filter the city extract to drivable highway classes, then drop ways
     tagged private, no motor vehicles or area=yes -> OSM XML
  2. OSMnx: graph from XML with topology simplification; posted maxspeed where tagged,
     otherwise the class speed table; project to EPSG:32644; length and free-flow time
     from the projected geometry
  3. NetworkX: weak and strong components; edge betweenness on free-flow time from a
     fixed random sample of source nodes, computed as two halves whose top 5% are
     compared for stability
  4. Outputs: routing arrays (npz), a summary (JSON) and one vector PMTiles via
     tippecanoe (major roads from zoom 9, every edge from zoom 13)
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.geospatial.network import (  # noqa: E402
    CENTRALITY_BREAKS,
    CLASS_ORDER,
    MAJOR_CLASSES,
    SPEED_KPH,
    centrality_classes,
    class_speeds,
    road_class,
    road_length_m,
    top_share_overlap,
    travel_time_s,
)
from app.geospatial.projection import HYDERABAD_UTM, WGS84, get_transformer  # noqa: E402
from app.services.mobility import NETWORK_DATASET_ID, network_paths  # noqa: E402
from app.services.registry import Registry  # noqa: E402
from scripts.lib.run_manifest import RunManifest  # noqa: E402
from scripts.tiles.build_basemap import (  # noqa: E402
    DATA,
    OSMIUM_IMAGE,
    container_path,
    docker,
    ensure_osmium_image,
    snapshot_date,
)
from scripts.water.build_lakes import TIPPECANOE_IMAGE, ensure_tippecanoe  # noqa: E402

OSM_DATASET_ID = "osm_geofabrik_southern_zone"
OSM_ATTRIBUTION = "© OpenStreetMap contributors"
MAJOR_MINZOOM = 9
MINOR_MINZOOM = 13
DRIVABLE = ",".join(
    [*CLASS_ORDER, *(f"{c}_link" for c in CLASS_ORDER[:5])],
)
EXCLUDE = ["w/access=private,no", "w/motor_vehicle=private,no", "w/area=yes"]
SAMPLE_SOURCES = 48
SEED = 20261219


def extract_roads(city_pbf: Path, work: Path) -> Path:
    work.mkdir(parents=True, exist_ok=True)
    roads = work / "roads.osm.pbf"
    public = work / "roads-public.osm.pbf"
    xml = work / "roads.osm"
    docker(
        OSMIUM_IMAGE,
        "tags-filter",
        container_path(city_pbf),
        f"w/highway={DRIVABLE}",
        "-o",
        container_path(roads),
        "--overwrite",
    )
    docker(
        OSMIUM_IMAGE,
        "tags-filter",
        "-i",
        container_path(roads),
        *EXCLUDE,
        "-o",
        container_path(public),
        "--overwrite",
    )
    docker(OSMIUM_IMAGE, "cat", container_path(public), "-o", container_path(xml), "--overwrite")
    return xml


def first(value: Any) -> Any:
    return value[0] if isinstance(value, list) else value


def build(xml: Path) -> dict[str, Any]:
    import networkx as nx
    import osmnx as ox
    from shapely.geometry import LineString

    t0 = time.perf_counter()
    graph = ox.graph_from_xml(xml, bidirectional=False, simplify=True, retain_all=True)
    graph.remove_nodes_from(list(nx.isolates(graph)))
    timings = {"parse_and_simplify_s": round(time.perf_counter() - t0, 1)}
    print(f"  graph: {graph.number_of_nodes():,} nodes, {graph.number_of_edges():,} edges")

    graph = ox.add_edge_speeds(graph, hwy_speeds=class_speeds())
    graph = ox.project_graph(graph, to_crs=HYDERABAD_UTM)
    for u, v, data in graph.edges(data=True):
        geom = data.get("geometry") or LineString(
            [(graph.nodes[u]["x"], graph.nodes[u]["y"]), (graph.nodes[v]["x"], graph.nodes[v]["y"])]
        )
        data["geometry"] = geom
        data["length_m"] = float(geom.length)
        data["cls"] = road_class(data.get("highway"))
        data["time_s"] = float(travel_time_s(data["length_m"], data["speed_kph"]))

    digraph = ox.convert.to_digraph(graph, weight="time_s")
    weak = sorted(nx.weakly_connected_components(digraph), key=len, reverse=True)
    strong = sorted(nx.strongly_connected_components(digraph), key=len, reverse=True)
    main = strong[0]
    main_graph = digraph.subgraph(main).copy()
    edges_m = [(u, v, d["length_m"]) for u, v, d in graph.edges(data=True)]
    total_m = road_length_m(edges_m)
    main_m = road_length_m((u, v, m) for u, v, m in edges_m if u in main and v in main)
    weak_main_m = road_length_m((u, v, m) for u, v, m in edges_m if u in weak[0])
    tagged_m = road_length_m(
        (u, v, d["length_m"]) for u, v, d in graph.edges(data=True) if d.get("maxspeed") is not None
    )
    print(f"  components: {len(weak):,} weak, {len(strong):,} strong; main {len(main):,} nodes")

    t0 = time.perf_counter()
    rng = np.random.default_rng(SEED)
    nodes = sorted(main_graph.nodes)
    sources = rng.choice(len(nodes), SAMPLE_SOURCES, replace=False)
    halves = [
        [nodes[i] for i in sources[: SAMPLE_SOURCES // 2]],
        [nodes[i] for i in sources[SAMPLE_SOURCES // 2 :]],
    ]
    edges = list(main_graph.edges)
    estimates = []
    for half in halves:
        bc = nx.edge_betweenness_centrality_subset(
            main_graph, sources=half, targets=nodes, weight="time_s"
        )
        estimates.append(np.array([bc.get(e, 0.0) for e in edges], dtype=np.float64))
    stability = top_share_overlap(estimates[0], estimates[1], 0.05)
    betweenness = dict(zip(edges, estimates[0] + estimates[1], strict=True))
    timings["centrality_s"] = round(time.perf_counter() - t0, 1)
    print(f"  centrality: {timings['centrality_s']} s, top-5% overlap {stability:.2f}")

    classes = centrality_classes(np.array(list(betweenness.values())))
    cent_class = dict(zip(betweenness, classes.tolist(), strict=True))

    return {
        "graph": graph,
        "digraph": digraph,
        "main": main,
        "weak_main": weak[0],
        "betweenness": betweenness,
        "cent_class": cent_class,
        "summary": {
            "nodes": digraph.number_of_nodes(),
            "edges": digraph.number_of_edges(),
            "length_km": round(total_m / 1000, 1),
            "weak_components": len(weak),
            "strong_components": len(strong),
            "main_nodes": len(main),
            "main_length_km": round(main_m / 1000, 1),
            "main_share": round(main_m / total_m, 4),
            "weak_main_share": round(weak_main_m / total_m, 4),
            "maxspeed_tagged_share": round(tagged_m / total_m, 4),
            "centrality": {
                "sources": SAMPLE_SOURCES,
                "seed": SEED,
                "weight": "free-flow time",
                "breaks": list(CENTRALITY_BREAKS),
                "top5_overlap_between_halves": round(stability, 3),
            },
            "timings": timings,
        },
    }


def write_arrays(result: dict[str, Any], out: Path) -> None:
    digraph = result["digraph"]
    main = result["main"]
    ids = list(digraph.nodes)
    index = {n: i for i, n in enumerate(ids)}
    names: list[str] = []
    name_index: dict[str, int] = {}
    u, v, length, seconds, cls, name, offsets, coords = [], [], [], [], [], [], [0], []
    for a, b, d in digraph.edges(data=True):
        u.append(index[a])
        v.append(index[b])
        length.append(d["length_m"])
        seconds.append(d["time_s"])
        cls.append(CLASS_ORDER.index(d["cls"]))
        label = first(d.get("name"))
        if isinstance(label, str) and label:
            name.append(name_index.setdefault(label, len(names)))
            if name[-1] == len(names):
                names.append(label)
        else:
            name.append(-1)
        xy = np.asarray(d["geometry"].coords, dtype=np.float64)
        coords.append(xy)
        offsets.append(offsets[-1] + len(xy))
    out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        out,
        node_x=np.array([digraph.nodes[n]["x"] for n in ids], dtype=np.float64),
        node_y=np.array([digraph.nodes[n]["y"] for n in ids], dtype=np.float64),
        node_main=np.array([n in main for n in ids], dtype=bool),
        edge_u=np.array(u, dtype=np.int32),
        edge_v=np.array(v, dtype=np.int32),
        edge_length_m=np.array(length, dtype=np.float32),
        edge_time_s=np.array(seconds, dtype=np.float32),
        edge_class=np.array(cls, dtype=np.uint8),
        edge_name=np.array(name, dtype=np.int32),
        names=np.array(names, dtype=str),
        geom_offsets=np.array(offsets, dtype=np.int64),
        geom_xy=np.concatenate(coords).astype(np.float32),
    )


def write_tiles(result: dict[str, Any], work: Path, out: Path) -> dict[str, int]:
    """One vector PMTiles, layer `roads`: major classes from zoom 9, every edge from 13."""
    to_lonlat = get_transformer(HYDERABAD_UTM, WGS84)
    seq = work / "roads.geojsonseq"
    counts = {"major": 0, "all": 0}
    with seq.open("w", encoding="utf-8") as fh:
        for a, b, d in result["graph"].edges(data=True):
            label = first(d.get("name"))
            major = d["cls"] in MAJOR_CLASSES
            xs, ys = to_lonlat.transform(*np.asarray(d["geometry"].coords).T)
            feature = {
                "type": "Feature",
                "tippecanoe": {"minzoom": MAJOR_MINZOOM if major else MINOR_MINZOOM},
                "properties": {
                    "class": d["cls"],
                    "name": label if isinstance(label, str) else None,
                    "speed": round(float(d["speed_kph"])),
                    "cent": int(result["cent_class"].get((a, b), 0)),
                    "main": int(a in result["weak_main"]),
                },
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [round(x, 6), round(y, 6)] for x, y in zip(xs, ys, strict=True)
                    ],
                },
            }
            fh.write(json.dumps(feature, ensure_ascii=False) + "\n")
            counts["all"] += 1
            counts["major"] += major
    ensure_tippecanoe()
    docker(
        TIPPECANOE_IMAGE,
        "-o",
        container_path(out),
        "--force",
        "-l",
        "roads",
        "-Z",
        str(MAJOR_MINZOOM),
        "-z",
        "14",
        "--no-feature-limit",
        "--no-tile-size-limit",
        f"--attribution={OSM_ATTRIBUTION}",
        "-P",
        container_path(seq),
    )
    print(f"  {out.relative_to(DATA)}: {counts['all']:,} edges, {out.stat().st_size / 1e6:.1f} MB")
    return counts


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city", default="hyderabad")
    args = parser.parse_args()
    try:
        import networkx as nx
        import osmnx as ox
    except ImportError as exc:
        raise SystemExit("Run `just setup-ingest` first (network libraries).") from exc

    registry = Registry.load(DATA)
    city = registry.city(args.city)
    if city is None:
        raise SystemExit(f"Unknown city {args.city}")
    city_pbf = DATA / "processed" / "osm" / f"{city.id}.osm.pbf"
    if not city_pbf.is_file():
        raise SystemExit(f"{city_pbf.relative_to(DATA)} is missing. Run `just tiles-basemap`.")
    paths = network_paths(DATA, city.id)
    run = RunManifest(
        pipeline="road-graph",
        command=sys.argv,
        parameters={
            "city_id": city.id,
            "highway": DRIVABLE.split(","),
            "excluded": EXCLUDE,
            "speed_kph_where_untagged": SPEED_KPH,
        },
    )
    run.tools["osmium"] = ensure_osmium_image()
    run.tools["osmnx"] = ox.__version__
    run.tools["networkx"] = nx.__version__
    run.add_input(city_pbf, source_id=OSM_DATASET_ID, snapshot_date=snapshot_date(city_pbf))

    print("1/4 osmium: drivable roads")
    xml = extract_roads(city_pbf, paths.work)
    print("2/4 OSMnx graph, speeds, EPSG:32644 lengths; 3/4 components and centrality")
    result = build(xml)
    print("4/4 outputs")
    write_arrays(result, paths.arrays)
    tile_counts = write_tiles(result, paths.work, paths.tiles)
    summary = {**result["summary"], "tiles": tile_counts, "built": date.today().isoformat()}
    paths.summary.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    run.parameters["summary"] = summary
    for out in (paths.arrays, paths.summary, paths.tiles):
        run.add_output(out)
    run.produces.append({"dataset_id": NETWORK_DATASET_ID})
    entry = registry.dataset(OSM_DATASET_ID)
    if entry is not None:
        run.attribution.append(entry.attribution)
    path = run.write()
    print(f"Run manifest: {path.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Mobility API on a hand-built grid network.

A 5 x 5 grid of junctions 200 m apart (EPSG:32644), two-way streets at 10 m/s (20 s per
block). The bottom row is "Tank Bund Road". One extra pair of junctions is a fragment that
is not connected to the grid, so it is never snapped to.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.geospatial.projection import HYDERABAD_UTM, WGS84, transform_point
from app.services import mobility
from app.services.mobility import load_network, network_paths

LON, LAT = 78.40, 17.40
STEP = 200.0
SIDE = 5


def _xy0() -> tuple[float, float]:
    return transform_point(LON, LAT, WGS84, HYDERABAD_UTM)


def _lonlat(x: float, y: float) -> tuple[float, float]:
    return transform_point(x, y, HYDERABAD_UTM, WGS84)


def build_network(data_dir: Path) -> None:
    x0, y0 = _xy0()
    node_x, node_y = [], []
    for r in range(SIDE):
        for c in range(SIDE):
            node_x.append(x0 + c * STEP)
            node_y.append(y0 + r * STEP)
    # fragment far from the grid's snapping radius of interest
    node_x += [x0 + 5000, x0 + 5200]
    node_y += [y0, y0]
    main = [True] * SIDE * SIDE + [False, False]

    u, v, names = [], [], []
    for r in range(SIDE):
        for c in range(SIDE):
            n = r * SIDE + c
            if c + 1 < SIDE:
                u += [n, n + 1]
                v += [n + 1, n]
                names += [0 if r == 0 else -1] * 2
            if r + 1 < SIDE:
                u += [n, n + SIDE]
                v += [n + SIDE, n]
                names += [-1, -1]
    u += [SIDE * SIDE, SIDE * SIDE + 1]
    v += [SIDE * SIDE + 1, SIDE * SIDE]
    names += [-1, -1]

    offsets, coords = [0], []
    for a, b in zip(u, v, strict=True):
        coords.append([[node_x[a], node_y[a]], [node_x[b], node_y[b]]])
        offsets.append(offsets[-1] + 2)
    paths = network_paths(data_dir, "hyderabad")
    paths.arrays.parent.mkdir(parents=True, exist_ok=True)
    n_edges = len(u)
    np.savez_compressed(
        paths.arrays,
        node_x=np.array(node_x),
        node_y=np.array(node_y),
        node_main=np.array(main),
        edge_u=np.array(u, dtype=np.int32),
        edge_v=np.array(v, dtype=np.int32),
        edge_length_m=np.full(n_edges, STEP, dtype=np.float32),
        edge_time_s=np.full(n_edges, STEP / 10.0, dtype=np.float32),
        edge_class=np.full(n_edges, 6, dtype=np.uint8),
        edge_name=np.array(names, dtype=np.int32),
        names=np.array(["Tank Bund Road"]),
        geom_offsets=np.array(offsets, dtype=np.int64),
        geom_xy=np.array(coords, dtype=np.float32).reshape(-1, 2),
    )
    paths.summary.write_text(
        json.dumps(
            {
                "nodes": SIDE * SIDE + 2,
                "edges": n_edges,
                "length_km": round(n_edges * STEP / 1000, 1),
                "weak_components": 2,
                "strong_components": 2,
                "main_nodes": SIDE * SIDE,
                "main_length_km": 16.0,
                "main_share": 0.9756,
                "weak_main_share": 0.9756,
                "maxspeed_tagged_share": 0.0,
                "centrality": {"sources": 48, "top5_overlap_between_halves": 0.71},
            }
        ),
        encoding="utf-8",
    )


@pytest.fixture
def network(data_dir: Path) -> None:
    build_network(data_dir)


def _node(c: int, r: int, dx: float = 0.0, dy: float = 0.0) -> tuple[float, float]:
    x0, y0 = _xy0()
    return _lonlat(x0 + c * STEP + dx, y0 + r * STEP + dy)


def test_parallel_edges_keep_the_fastest_and_zero_time_edges_stay(tmp_path: Path):
    path = tmp_path / "net.npz"
    np.savez(
        path,
        node_x=np.array([0.0, 100.0, 100.0]),
        node_y=np.array([0.0, 0.0, 0.0]),
        node_main=np.array([True, True, True]),
        edge_u=np.array([0, 0, 1, 1, 2], dtype=np.int32),
        edge_v=np.array([1, 1, 0, 2, 1], dtype=np.int32),
        edge_length_m=np.array([150, 100, 100, 0, 0], dtype=np.float32),
        edge_time_s=np.array([20, 8, 9, 0, 0], dtype=np.float32),
        edge_class=np.zeros(5, dtype=np.uint8),
        edge_name=np.full(5, -1, dtype=np.int32),
        names=np.array(["x"]),
        geom_offsets=np.arange(0, 12, 2, dtype=np.int64),
        geom_xy=np.zeros((10, 2), dtype=np.float32),
    )
    net = load_network(path)
    assert net.edge_between(0, 1) == 1
    assert net.graph[0, 1] == 8
    assert net.graph.nnz == 4
    assert net.edge_between(1, 2) == 3


def test_summary_without_a_build_names_the_recipe(client: TestClient):
    body = client.get("/api/cities/hyderabad/mobility").json()
    assert body["available"] is False
    assert "just graph" in body["unavailable_reason"]
    assert {s["road_class"] for s in body["speeds"]} >= {"motorway", "residential"}


def test_summary_reports_components_and_centrality(client: TestClient, network: None):
    body = client.get("/api/cities/hyderabad/mobility").json()
    assert body["available"] is True
    assert body["weak_components"] == 2
    assert body["centrality_stability"] == 0.71
    assert any("not live traffic" in c for c in body["caveats"])


def test_route_follows_the_grid(client: TestClient, network: None):
    (alon, alat), (blon, blat) = _node(0, 0, dx=30), _node(4, 2, dy=-20)
    response = client.get(
        "/api/cities/hyderabad/mobility/route",
        params={"from_lon": alon, "from_lat": alat, "to_lon": blon, "to_lat": blat},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    # Manhattan distance: 4 blocks east and 2 north
    assert body["length_m"] == pytest.approx(6 * STEP)
    assert body["free_flow_s"] == pytest.approx(6 * STEP / 10)
    assert body["origin"]["snap_distance_m"] == pytest.approx(30, abs=0.5)
    assert body["destination"]["snap_distance_m"] == pytest.approx(20, abs=0.5)
    assert body["geometry"]["type"] == "LineString"
    assert len(body["geometry"]["coordinates"]) == 7
    assert body["method"] == "derived"


def test_route_names_the_longest_road(client: TestClient, network: None):
    (alon, alat), (blon, blat) = _node(0, 0), _node(4, 0)
    body = client.get(
        "/api/cities/hyderabad/mobility/route",
        params={"from_lon": alon, "from_lat": alat, "to_lon": blon, "to_lat": blat},
    ).json()
    assert body["via"] == ["Tank Bund Road"]


def test_route_errors(client: TestClient, network: None):
    (alon, alat) = _node(0, 0)
    far = _node(2, 2, dx=3000)
    same = client.get(
        "/api/cities/hyderabad/mobility/route",
        params={"from_lon": alon, "from_lat": alat, "to_lon": alon, "to_lat": alat},
    )
    assert same.json()["error"]["code"] == "same_point"
    off = client.get(
        "/api/cities/hyderabad/mobility/route",
        params={"from_lon": alon, "from_lat": alat, "to_lon": far[0], "to_lat": far[1]},
    )
    assert off.status_code == 422 and off.json()["error"]["code"] == "no_road_nearby"
    outside = client.get(
        "/api/cities/hyderabad/mobility/route",
        params={"from_lon": 72.8, "from_lat": 19.0, "to_lon": alon, "to_lat": alat},
    )
    assert outside.json()["error"]["code"] == "outside_city"


def test_route_without_a_build(client: TestClient):
    (alon, alat), (blon, blat) = _node(0, 0), _node(1, 0)
    response = client.get(
        "/api/cities/hyderabad/mobility/route",
        params={"from_lon": alon, "from_lat": alat, "to_lon": blon, "to_lat": blat},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "network_not_built"


def test_reach_bands_grow_with_time(client: TestClient, network: None):
    lon, lat = _node(0, 0)
    response = client.get(
        "/api/cities/hyderabad/mobility/reach",
        params=[("lon", lon), ("lat", lat), ("minutes", 1), ("minutes", 2)],
    )
    assert response.status_code == 200, response.text
    body = response.json()
    one, two = body["bands"]
    assert (one["minutes"], two["minutes"]) == (1, 2)
    # 60 s = 3 blocks of street from the corner; 120 s reaches the far corner (8 blocks)
    assert 0 < one["area_km2"] < two["area_km2"]
    assert two["geometry"]["type"] in {"Polygon", "MultiPolygon"}
    assert body["buffer_m"] == 100
    assert any("within 100 m" in c for c in body["caveats"])


def test_reach_rejects_bad_minutes(client: TestClient, network: None):
    lon, lat = _node(0, 0)
    response = client.get(
        "/api/cities/hyderabad/mobility/reach",
        params=[("lon", lon), ("lat", lat), ("minutes", 45)],
    )
    assert response.json()["error"]["code"] == "bad_minutes"


def test_opening_the_panel_loads_the_roads_once(
    client: TestClient, network: None, monkeypatch: pytest.MonkeyPatch
):
    loads: list[Path] = []
    real = mobility.load_network
    monkeypatch.setattr(mobility, "load_network", lambda p: loads.append(p) or real(p))
    mobility._cached_network.cache_clear()
    client.get("/api/cities/hyderabad/mobility")
    assert len(loads) == 1
    (a, b), (c, d) = _node(0, 0), _node(1, 0)
    url = f"/api/cities/hyderabad/mobility/route?from_lon={a}&from_lat={b}&to_lon={c}&to_lat={d}"
    assert client.get(url).status_code == 200
    assert len(loads) == 1

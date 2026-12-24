"""Scenario results against hand counts on small synthetic inputs.

Roads use the 5 x 5 grid of test_mobility (200 m blocks, 20 s each).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import rasterio
from fastapi.testclient import TestClient
from rasterio.transform import from_origin

from app.geospatial.projection import HYDERABAD_UTM, WGS84, transform_point
from app.services.inspect import raster_paths
from app.services.mobility import load_network
from app.services.scenarios import _road_names
from tests.test_lakes_service import pixels, raw_epoch
from tests.test_mobility import STEP, _node, build_network

RUN = "/api/scenarios/run"
LON, LAT = 78.45, 17.40


def _p(at: tuple[float, float]) -> dict[str, float]:
    return {"lon": at[0], "lat": at[1]}


def _figures(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {f["label"]: f for f in body["figures"]}


def _kinds(body: dict[str, Any]) -> list[str]:
    return [f["properties"]["kind"] for f in body["features"]["features"]]


def _assert_scenario_rules(body: dict[str, Any]) -> None:
    assert body["method"] == "simulated"
    assert body["confidence"]["level"] == "low"
    assert body["confidence"]["reason"].startswith("Simplified scenario.")
    assert body["confidence"]["factors"] is None
    assert body["assumptions"] and body["inputs"] and body["limitations"] and body["provenance"]


# --- roads ------------------------------------------------------------------------------


@pytest.fixture
def network(data_dir: Path) -> None:
    build_network(data_dir)


def _closure(closed: tuple[float, float], a: tuple[float, float], b: tuple[float, float]):
    return {
        "case": "road_closure",
        "city_id": "hyderabad",
        "closed_at": _p(closed),
        "origin": _p(a),
        "destination": _p(b),
    }


def test_closing_one_block_forces_a_detour_around_it(client: TestClient, network: None):
    # Bottom row, second block, clicked 40 m south of the road.
    request = _closure(_node(1, 0, dx=100, dy=-40), _node(0, 0), _node(4, 0))
    response = client.post(RUN, json=request)
    assert response.status_code == 200, response.text
    body = response.json()
    _assert_scenario_rules(body)
    time, distance = _figures(body)["Free-flow time"], _figures(body)["Distance"]
    assert (time["now"], time["scenario"], time["difference"]) == (80.0, 120.0, 40.0)
    assert (distance["now"], distance["scenario"]) == (4 * STEP, 6 * STEP)
    assert "Tank Bund Road" in body["statement"]
    assert _kinds(body) == ["route_now", "route_scenario", "closed", "point", "point"]


def test_a_closure_elsewhere_changes_nothing_and_says_so(client: TestClient, network: None):
    request = _closure(_node(2, 4, dx=100), _node(0, 0), _node(4, 0))
    body = client.post(RUN, json=request).json()
    assert _figures(body)["Free-flow time"]["difference"] == 0
    assert "does not slow this trip" in body["statement"]


def test_a_closure_can_leave_no_route(client: TestClient, network: None):
    # Shutting the corner junction closes both of its streets.
    request = _closure(_node(0, 0), _node(0, 0), _node(4, 0))
    body = client.post(RUN, json=request).json()
    time = _figures(body)["Free-flow time"]
    assert (time["now"], time["scenario"], time["difference"]) == (80.0, None, None)
    assert "no drivable route is left" in body["statement"]
    assert "route_scenario" not in _kinds(body)


def test_one_road_spelled_two_ways_is_named_once():
    assert _road_names(["Road No. 12", "Road No 12", "Tank Bund Road"]) == (
        "Road No 12, Tank Bund Road"
    )
    assert _road_names([]) == "an unnamed road"


def test_closure_needs_a_road(client: TestClient, network: None):
    request = _closure(_node(1, 0, dy=-400), _node(0, 0), _node(4, 0))
    assert client.post(RUN, json=request).json()["error"]["code"] == "no_road_nearby"


def test_an_open_parallel_edge_takes_over(tmp_path: Path):
    path = tmp_path / "net.npz"
    np.savez(
        path,
        node_x=np.array([0.0, 100.0]),
        node_y=np.array([0.0, 0.0]),
        node_main=np.array([True, True]),
        edge_u=np.array([0, 0, 1], dtype=np.int32),
        edge_v=np.array([1, 1, 0], dtype=np.int32),
        edge_length_m=np.array([150, 100, 100], dtype=np.float32),
        edge_time_s=np.array([20, 8, 9], dtype=np.float32),
        edge_name=np.full(3, -1, dtype=np.int32),
        names=np.array(["x"]),
        geom_offsets=np.arange(0, 8, 2, dtype=np.int64),
        geom_xy=np.array([[0, 0], [100, 0]] * 3, dtype=np.float32),
    )
    net = load_network(path)
    closed = net.without(np.array([1]))
    assert (net.graph[0, 1], closed.graph[0, 1]) == (8, 20)
    assert closed.edge_between(0, 1) == 0
    assert closed.graph[1, 0] == 9
    assert net.edge_between(0, 1) == 1  # the original is untouched


def _corridor(speed: int, a: tuple[float, float], b: tuple[float, float]):
    return {
        "case": "corridor",
        "city_id": "hyderabad",
        "start": _p(_node(0, 0)),
        "end": _p(_node(4, 4)),
        "origin": _p(a),
        "destination": _p(b),
        "speed_kph": speed,
    }


@pytest.mark.parametrize("reverse", [False, True])
def test_a_diagonal_road_shortens_the_trip(client: TestClient, network: None, reverse: bool):
    # From one block along the bottom to the far corner: 7 blocks now (140 s). Back one
    # block (20 s), then 800 * sqrt(2) m at 72 km/h = 56.57 s. Same the other way round.
    ends = (_node(1, 0), _node(4, 4))
    response = client.post(RUN, json=_corridor(72, *(reversed(ends) if reverse else ends)))
    assert response.status_code == 200, response.text
    body = response.json()
    _assert_scenario_rules(body)
    f = _figures(body)
    diagonal = 800 * np.sqrt(2)
    assert f["Free-flow time"]["now"] == 140.0
    assert f["Free-flow time"]["scenario"] == pytest.approx(20 + diagonal / 20, abs=0.1)
    assert f["Distance"]["scenario"] == pytest.approx(STEP + diagonal, abs=0.1)
    assert f["New road length"]["scenario"] == pytest.approx(diagonal, abs=0.1)
    assert "corridor" in _kinds(body) and "route_scenario" in _kinds(body)


def test_a_slow_road_is_not_used(client: TestClient, network: None):
    body = client.post(RUN, json=_corridor(20, _node(0, 0), _node(4, 4))).json()
    # 1131 m at 20 km/h takes 204 s; the grid takes 160 s.
    assert _figures(body)["Free-flow time"]["difference"] == 0
    assert "would not gain from the new road" in body["statement"]
    assert "route_scenario" not in _kinds(body)


def test_road_cases_without_a_graph_or_outside_the_city(client: TestClient, data_dir: Path):
    request = _closure(_node(1, 0), _node(0, 0), _node(4, 0))
    response = client.post(RUN, json=request)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "network_not_built"
    request["origin"] = {"lon": 72.8, "lat": 19.0}
    assert client.post(RUN, json=request).json()["error"]["code"] == "outside_city"


# --- lakes ------------------------------------------------------------------------------


def _write(path: Path, data: np.ndarray, transform: Any, crs: str, nodata: float) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        height=data.shape[0],
        width=data.shape[1],
        count=1,
        dtype=data.dtype,
        crs=crs,
        transform=transform,
        nodata=nodata,
    ) as dst:
        dst.write(data, 1)


def _worldcover(data_dir: Path, class_at: Any) -> None:
    """A WorldCover tile around (LON, LAT); class_at(x, y) takes UTM offsets in metres."""
    x0, y0 = transform_point(LON, LAT, WGS84, HYDERABAD_UTM)
    step, n = 1 / 12000, 360
    west, north = LON - n / 2 * step, LAT + n / 2 * step
    lon, lat = np.meshgrid(west + (np.arange(n) + 0.5) * step, north - (np.arange(n) + 0.5) * step)
    from app.geospatial.projection import get_transformer

    x, y = get_transformer(WGS84, HYDERABAD_UTM).transform(lon, lat)
    data = class_at(np.asarray(x) - x0, np.asarray(y) - y0).astype(np.uint8)
    path = raster_paths(data_dir, "hyderabad").worldcover[2021]
    _write(path, data, from_origin(west, north, step, step), WGS84, 0)


def _build_lakes(data_dir: Path) -> None:
    """Labels 1 and 3 have pixels; label 2 had none, so the lake list has two rows."""
    x0, y0 = transform_point(LON, LAT, WGS84, HYDERABAD_UTM)
    grid = from_origin(x0 - 300, y0 + 300, 30, 30)
    labels = np.zeros((20, 20), dtype=np.int32)
    labels[0:4, 0:4] = 1
    labels[8:18, 5:15] = 3  # 100 px
    past = np.zeros((20, 20), dtype=np.uint8)
    past[0:4, 0:4] = 1
    past[8:18, 5:15] = 1
    now = past.copy()
    now[8:13, 5:15] = 0  # 50 px dried
    now[8, 5] = 255  # one of them unobserved: not claimed
    paths = raster_paths(data_dir, "hyderabad")
    _write(paths.lakes_dir / "hyderabad-lake-footprints.tif", labels, grid, HYDERABAD_UTM, 0)
    for epoch, data in (("c1990", past), ("c2005", past), ("c2023", now)):
        _write(paths.lake_water(epoch), data, grid, HYDERABAD_UTM, 255)

    def lake(ident: str, name: str, before: int, after: int, footprint: int) -> dict[str, Any]:
        def px(water: int) -> dict[str, Any]:
            return pixels(water, footprint=footprint, boundary=5)

        return {
            "id": ident,
            "osm_id": ident,
            "name": name,
            "lon": LON,
            "lat": LAT,
            "osm_area_m2": 90_000.0,
            "epochs": {"c1990": px(before), "c2005": px(before), "c2023": px(after)},
        }

    (paths.lakes_dir / "hyderabad-lake-epochs.json").write_text(
        json.dumps(
            {
                "city_id": "hyderabad",
                "run_id": "test",
                "pixel_area_m2": 900.0,
                "processing": "fixture",
                "epochs": [raw_epoch(e, int(e[1:])) for e in ("c1990", "c2005", "c2023")],
                "lakes": [
                    lake("w1", "Steady Cheruvu", 16, 16, 16),
                    lake("w3", "Dry Cheruvu", 100, 50, 100),
                ],
            }
        ),
        "utf-8",
    )


def _lake(lake_id: str, epoch: str = "c1990") -> dict[str, Any]:
    return {
        "case": "lake_restoration",
        "city_id": "hyderabad",
        "lake_id": lake_id,
        "epoch_id": epoch,
    }


def test_refilled_lake_counts_only_pixels_seen_dry(client: TestClient, data_dir: Path):
    _build_lakes(data_dir)
    response = client.post(RUN, json=_lake("w3"))
    assert response.status_code == 200, response.text
    body = response.json()
    _assert_scenario_rules(body)
    water = _figures(body)["Open water"]
    assert (water["now"], water["difference"]) == (50 * 900, 49 * 900)
    assert water["scenario"] == 99 * 900
    assert _kinds(body) == ["area_now", "area_added"]
    assert any("just rasters" in text for text in body["limitations"])


def test_refilled_area_is_described_by_its_land_cover(client: TestClient, data_dir: Path):
    _build_lakes(data_dir)
    # The dry part spans x -150..150 m: built-up west of the middle, grass east of it.
    _worldcover(data_dir, lambda x, y: np.where(x < 0, 50, 30))
    body = client.post(RUN, json=_lake("w3")).json()
    f = _figures(body)
    assert f["Refilled area now mapped as built-up"]["now"] == pytest.approx(24 / 49, abs=0.03)
    assert f["Refilled area now mapped as grassland"]["now"] == pytest.approx(25 / 49, abs=0.03)
    assert body["provenance"][-1]["source_id"] == "esa_worldcover"
    assert body["provenance"][-1]["date_range"]["start"] == "2021-01-01"


def test_a_lake_without_measured_loss_is_refused(client: TestClient, data_dir: Path):
    _build_lakes(data_dir)
    response = client.post(RUN, json=_lake("w1"))
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "no_measured_loss"
    assert "no change is claimed" in response.json()["error"]["message"]
    assert client.post(RUN, json=_lake("nope")).status_code == 404
    assert client.post(RUN, json=_lake("w3", "c2023")).status_code == 404

    lakes = client.get("/api/cities/hyderabad/scenarios").json()["lakes"]
    assert [lake["lake_id"] for lake in lakes] == ["w3"]
    assert [e["loss_m2"] for e in lakes[0]["epochs"]] == [45_000, 45_000]


# --- trees ------------------------------------------------------------------------------


def _green(share: int = 50, radius: int = 500) -> dict[str, Any]:
    return {
        "case": "added_green",
        "city_id": "hyderabad",
        "center": {"lon": LON, "lat": LAT},
        "radius_m": radius,
        "share_percent": share,
    }


def test_trees_go_only_on_open_ground(client: TestClient, data_dir: Path):
    # Quadrants: trees, cropland, built-up and grass, a quarter of the circle each.
    def quadrants(x: np.ndarray, y: np.ndarray) -> np.ndarray:
        return np.where(y > 0, np.where(x < 0, 10, 40), np.where(x < 0, 50, 30))

    _worldcover(data_dir, quadrants)
    response = client.post(RUN, json=_green())
    assert response.status_code == 200, response.text
    body = response.json()
    _assert_scenario_rules(body)
    f = _figures(body)
    quarter = np.pi * 500**2 / 4
    assert f["Tree cover"]["now"] == pytest.approx(quarter, rel=0.03)
    assert f["Open ground available"]["now"] == pytest.approx(quarter, rel=0.03)
    assert f["Tree cover"]["difference"] == f["Open ground available"]["now"] / 2
    assert f["Tree share of the circle"]["scenario"] == pytest.approx(0.375, abs=0.01)
    assert _kinds(body) == ["zone", "open_ground"]
    assert any("No cooling is estimated" in text for text in body["limitations"])


def test_no_open_ground_adds_nothing(client: TestClient, data_dir: Path):
    _worldcover(data_dir, lambda x, y: np.full(x.shape, 50))
    body = client.post(RUN, json=_green(100)).json()
    assert _figures(body)["Tree cover"]["scenario"] == 0
    assert "adds nothing here" in body["statement"]
    assert _kinds(body) == ["zone"]


# --- ids and catalogue ------------------------------------------------------------------


def test_the_id_reruns_the_same_scenario(client: TestClient, network: None):
    body = client.post(RUN, json=_corridor(72, _node(1, 0), _node(4, 4))).json()
    assert client.get(f"/api/scenarios/{body['id']}").json() == body
    for bad in ("nope", "e30", "not base64!"):
        response = client.get(f"/api/scenarios/{bad}")
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "scenario_not_found"


def test_catalogue_names_what_is_missing(client: TestClient):
    body = client.get("/api/cities/hyderabad/scenarios").json()
    reasons = {c["case"]: c["unavailable_reason"] for c in body["cases"]}
    assert not any(c["available"] for c in body["cases"])
    assert "just graph" in reasons["road_closure"] and "just graph" in reasons["corridor"]
    assert "just lakes" in reasons["lake_restoration"]
    assert "just rasters" in reasons["added_green"]
    assert body["lakes"] == []
    assert client.get("/api/cities/atlantis/scenarios").status_code == 404


def test_requests_are_validated(client: TestClient):
    for bad in ({"case": "flood"}, _green(share=0), _green(radius=5000)):
        response = client.post(RUN, json=bad)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "validation_error"
    unknown = _green() | {"city_id": "atlantis"}
    assert client.post(RUN, json=unknown).status_code == 404

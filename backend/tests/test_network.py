"""Road-graph helpers: classes, speeds, centrality classes and reach polygons."""

from __future__ import annotations

import numpy as np
import pytest
from shapely.geometry import LineString, Point

from app.geospatial.network import (
    centrality_classes,
    class_speeds,
    reach_polygons,
    road_class,
    road_length_m,
    top_share_overlap,
    travel_time_s,
)


def test_road_length_counts_a_two_way_road_once():
    two_way = [("a", "b", 100.0), ("b", "a", 100.2)]
    one_way = [("b", "c", 50.0)]
    different_road_back = [("c", "b", 80.0)]
    loop = [("d", "d", 30.0)]
    assert road_length_m(two_way) == pytest.approx(100.1)
    assert road_length_m(two_way + one_way + different_road_back + loop) == pytest.approx(260.1)


def test_road_class_picks_the_most_important_and_folds_links():
    assert road_class("primary_link") == "primary"
    assert road_class(["residential", "secondary"]) == "secondary"
    assert road_class(None) == "road"
    assert road_class(["busway"]) == "road"


def test_speed_table_covers_links():
    speeds = class_speeds()
    assert speeds["trunk_link"] == speeds["trunk"] == 60.0
    assert travel_time_s(1000.0, 36.0) == pytest.approx(100.0)


def test_centrality_classes_by_quantile_of_non_zero_values():
    values = np.array([0.0, 0.0, *np.arange(1, 101, dtype=float)])
    classes = centrality_classes(values)
    assert classes[:2].tolist() == [0, 0]
    counts = np.bincount(classes, minlength=5)
    # 100 non-zero values: < 50th pct -> 1, 50-80 -> 2, 80-95 -> 3, >= 95th -> 4
    assert counts.tolist() == [2, 50, 30, 15, 5]


def test_top_share_overlap():
    a = np.arange(100, dtype=float)
    assert top_share_overlap(a, a, 0.1) == 1.0
    assert top_share_overlap(a, -a, 0.1) == 0.0


def test_reach_polygons_are_cumulative_and_hug_the_roads():
    near = LineString([(0, 0), (1000, 0)])
    far = LineString([(1000, 0), (3000, 0)])
    first, second = reach_polygons([(near, 0), (far, 1)], n_bands=2, cell_m=50, buffer_cells=2)
    assert first is not None and second is not None
    assert first.contains(Point(500, 0)) and not first.contains(Point(2500, 0))
    assert second.contains(Point(2500, 0)) and second.contains(Point(500, 0))
    # 100 m either side of a 1 km road, give or take one 50 m cell at each edge
    assert 150_000 < first.area < 400_000
    assert not first.contains(Point(500, 400))


def test_reach_polygons_without_segments():
    assert reach_polygons([], n_bands=3) == [None, None, None]

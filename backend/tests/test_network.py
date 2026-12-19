"""Road-graph helpers: classes, speeds, centrality classes and reach polygons."""

from __future__ import annotations

import numpy as np
import pytest
from shapely.geometry import Point

from app.geospatial.network import (
    centrality_classes,
    class_speeds,
    line_samples,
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


def test_line_samples_stay_within_spacing_and_keep_lines_apart():
    xy = np.array([(0, 0), (100, 0), (100, 30), (500, 500), (500, 520)], dtype=float)
    path = np.array([0, 0, 0, 1, 1])
    points, line, fraction = line_samples(xy, path, spacing=25)
    first = points[line == 0]
    assert np.allclose(first[0], (0, 0)) and np.allclose(first[-1], (100, 30))
    assert np.hypot(*np.diff(first, axis=0).T).max() <= 25 + 1e-9
    assert len(first) == 4 + 1 + 2 + 1  # 100 m in 4 steps, then 30 m in 2
    # fraction of the 130 m line: the corner is at 100 m
    assert fraction[line == 0][4] == pytest.approx(100 / 130)
    assert fraction[line == 0][-1] == pytest.approx(1.0)
    # no sample on the jump from the end of line 0 to the start of line 1
    assert not ((points[:, 0] > 100) & (points[:, 0] < 500)).any()
    assert np.allclose(fraction[line == 1], [0.0, 1.0])


def test_reach_polygons_are_cumulative_and_hug_the_roads():
    near = np.column_stack([np.arange(0, 1001, 25), np.zeros(41)])
    far = np.column_stack([np.arange(1000, 3001, 25), np.zeros(81)])
    first, second = reach_polygons(
        np.vstack([near, far]),
        np.repeat([0, 1], [41, 81]),
        n_bands=2,
        cell_m=50,
        buffer_cells=2,
    )
    assert first is not None and second is not None
    assert first.contains(Point(500, 0)) and not first.contains(Point(2500, 0))
    assert second.contains(Point(2500, 0)) and second.contains(Point(500, 0))
    # 100 m either side of a 1 km road, give or take one 50 m cell at each edge
    assert 150_000 < first.area < 400_000
    assert not first.contains(Point(500, 400))


def test_reach_polygons_without_points():
    empty = np.empty((0, 2))
    assert reach_polygons(empty, np.empty(0, dtype=np.int64), n_bands=3) == [None, None, None]

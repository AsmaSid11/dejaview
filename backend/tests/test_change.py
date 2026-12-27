from __future__ import annotations

from datetime import date

import numpy as np
import pytest
from rasterio.transform import from_origin

from app.geospatial.change import (
    GREEN_CLASS,
    NO_CLASS,
    OTHER_CLASS,
    WATER_CLASS,
    built_share_classes,
    class_areas_m2,
    classify,
    gained_lost,
    median_day_of_year,
    nanmedian_stack,
    ndvi,
    ndwi,
    resample_sum_preserving,
    same_instrument,
    same_season,
    zonal_mean,
    zonal_sum,
    zonal_transitions,
)
from app.geospatial.lakes import LAND, UNOBSERVED, WATER

UTM = "EPSG:32644"


def test_indices_and_nan_handling() -> None:
    nir = np.array([0.5, 0.2, np.nan, 0.0], dtype=np.float32)
    red = np.array([0.1, 0.2, 0.1, 0.0], dtype=np.float32)
    out = ndvi(nir, red)
    assert out[0] == pytest.approx(0.4 / 0.6)
    assert out[1] == 0
    assert np.isnan(out[2]) and np.isnan(out[3])
    assert ndwi(np.array([0.3]), np.array([0.1]))[0] == pytest.approx(0.5)


def test_nanmedian_stack_ignores_cloud() -> None:
    stack = np.array([[[0.1, np.nan]], [[0.3, np.nan]], [[np.nan, np.nan]]], dtype=np.float32)
    out = nanmedian_stack(stack)
    assert out[0, 0] == pytest.approx(0.2)
    assert np.isnan(out[0, 1])


def test_classify_water_wins_and_unobserved_is_unclassified() -> None:
    water = np.array([[WATER, LAND, LAND, UNOBSERVED, LAND]], dtype=np.uint8)
    veg = np.array([[0.8, 0.8, 0.1, 0.8, np.nan]], dtype=np.float32)
    assert classify(water, veg).tolist() == [
        [WATER_CLASS, GREEN_CLASS, OTHER_CLASS, NO_CLASS, NO_CLASS]
    ]


def test_zonal_transitions_counts_per_zone_and_whole_grid() -> None:
    before = np.array([[0, 1, 1, 2], [2, 2, NO_CLASS, 1]], dtype=np.uint8)
    after = np.array([[0, 2, 1, 2], [1, 2, 2, NO_CLASS]], dtype=np.uint8)
    zones = np.array([[1, 1, 2, 2], [0, 0, 2, 2]])
    t = zonal_transitions(before, after, zones, n_zones=2)
    assert t.matrix[1].tolist() == [[1, 0, 0], [0, 0, 1], [0, 0, 0]]
    assert t.matrix[2].tolist() == [[0, 0, 0], [0, 1, 0], [0, 0, 1]]
    whole = t.matrix[0]
    assert whole.sum() == 6
    assert whole[2, 1] == 1  # the unzoned other -> green pixel still counts city-wide
    assert t.observed.tolist() == [6, 2, 2]
    assert t.total.tolist() == [8, 2, 4]
    assert gained_lost(whole, GREEN_CLASS) == (1, 1)
    areas = class_areas_m2(t.matrix[1], 900.0)
    assert areas["before"] == [900.0, 900.0, 0.0]
    assert areas["after"] == [900.0, 0.0, 900.0]


def test_zonal_transitions_rejects_bad_zones() -> None:
    a = np.zeros((2, 2), dtype=np.uint8)
    with pytest.raises(ValueError):
        zonal_transitions(a, a, np.full((2, 2), 3), n_zones=2)


def test_zonal_mean_and_sum() -> None:
    values = np.array([[1.0, 3.0], [np.nan, 5.0]])
    zones = np.array([[1, 1], [1, 2]])
    mean = zonal_mean(values, zones, 2)
    assert mean.tolist() == [3.0, 2.0, 5.0]
    assert zonal_sum(values, zones, 2).tolist() == [9.0, 4.0, 5.0]
    assert np.isnan(zonal_mean(values, zones, 3)[3])


def test_resample_sum_preserving_splits_a_point_mass() -> None:
    src = np.zeros((4, 4), dtype=np.float32)
    src[1, 1] = 4_000.0  # m² of built-up surface in one 100 m cell
    src_tf = from_origin(500_000, 2_000_000, 100, 100)
    dst_tf = from_origin(500_050, 1_999_950, 100, 100)  # shifted half a cell
    out = resample_sum_preserving(src, src_tf, UTM, dst_tf, UTM, (3, 3))
    assert float(np.nansum(out)) == pytest.approx(4_000.0, rel=1e-6)
    assert out[0, 0] == pytest.approx(1_000.0, rel=1e-6)
    assert out[1, 1] == pytest.approx(1_000.0, rel=1e-6)


def test_resample_sum_preserving_to_finer_grid_and_nodata() -> None:
    src = np.array([[10_000.0, 65_535.0]], dtype=np.float32)
    src_tf = from_origin(0, 100, 100, 100)
    dst_tf = from_origin(0, 100, 50, 50)
    out = resample_sum_preserving(src, src_tf, UTM, dst_tf, UTM, (2, 4), src_nodata=65_535.0)
    assert out[:, :2].tolist() == [[2_500.0, 2_500.0], [2_500.0, 2_500.0]]
    assert np.isnan(out[:, 2:]).all()


def test_resample_sum_preserving_refuses_degrees() -> None:
    src = np.ones((2, 2), dtype=np.float32)
    tf = from_origin(78, 17, 0.001, 0.001)
    with pytest.raises(ValueError):
        resample_sum_preserving(src, tf, "EPSG:4326", tf, UTM, (2, 2))


def test_built_share_classes() -> None:
    built = np.array([0.0, 999.0, 1_000.0, 4_999.0, 5_000.0, np.nan], dtype=np.float32)
    assert built_share_classes(built, 10_000.0).tolist() == [0, 0, 1, 1, 2, NO_CLASS]


def test_season_gate_uses_median_acquisition_day() -> None:
    december = [date(1990, 12, 26), date(1991, 12, 13), date(1992, 11, 29)]
    november = [date(2004, 11, 14), date(2005, 11, 17), date(2006, 10, 19)]
    assert median_day_of_year(december) == date(1991, 12, 13).timetuple().tm_yday
    assert not same_season(december, november)
    assert same_season(november, [date(2023, 11, 11), date(2024, 11, 21)])


def test_same_instrument() -> None:
    assert same_instrument(["landsat-5"], ["landsat-5"])
    assert same_instrument(["landsat-8", "landsat-9"], ["landsat-9"])
    assert not same_instrument(["landsat-5"], ["landsat-8", "landsat-9"])
    assert not same_instrument(["landsat-5", "landsat-7"], ["landsat-5"])

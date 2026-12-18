import numpy as np
import pytest

from app.geospatial.lakes import (
    LAND,
    QA_CLOUD,
    QA_CLOUD_SHADOW,
    QA_FILL,
    UNOBSERVED,
    WATER,
    Composite,
    boundary_pixels,
    clear_mask,
    composite_water,
    lake_footprints,
    lake_pixel_stats,
    mndwi,
    surface_reflectance,
)

NAN = np.nan


def test_surface_reflectance_scaling_and_fill():
    dn = np.array([0, 7273, 43636], dtype=np.uint16)
    sr = surface_reflectance(dn)
    assert np.isnan(sr[0])
    assert sr[1] == pytest.approx(0.0, abs=1e-4)
    assert sr[2] == pytest.approx(1.0, abs=1e-4)


def test_clear_mask_rejects_fill_cloud_and_shadow():
    qa = np.array([21824, QA_FILL, 21824 | QA_CLOUD, 21824 | QA_CLOUD_SHADOW], dtype=np.uint16)
    assert clear_mask(qa).tolist() == [True, False, False, False]


def test_mndwi_known_values_and_undefined():
    green = np.array([0.10, 0.05, 0.0, NAN])
    swir = np.array([0.02, 0.15, 0.0, 0.1])
    out = mndwi(green, swir)
    assert out[0] == pytest.approx(0.08 / 0.12)
    assert out[1] == pytest.approx(-0.5)
    assert np.isnan(out[2]) and np.isnan(out[3])


def test_composite_median_threshold_and_min_clear():
    # pixel 0: three clear obs, median 0.3 -> water
    # pixel 1: two clear obs, median -0.2 -> land
    # pixel 2: one clear obs -> unobserved even though it reads as water
    obs = [
        np.array([0.3, -0.1, 0.5]),
        np.array([0.4, -0.3, NAN]),
        np.array([-0.2, NAN, NAN]),
    ]
    comp = composite_water(obs, threshold=0.0, min_clear=2)
    assert comp.clear_count.tolist() == [3, 2, 1]
    assert comp.median_mndwi[0] == pytest.approx(0.3)
    assert comp.water.tolist() == [WATER, LAND, UNOBSERVED]


def test_composite_needs_observations():
    with pytest.raises(ValueError):
        composite_water([])


def test_boundary_pixels_of_a_square():
    water = np.zeros((5, 5), dtype=bool)
    water[1:4, 1:4] = True
    edge = boundary_pixels(water)
    assert edge.sum() == 8
    assert not edge[2, 2]


def _grid(rows):
    return np.array(rows, dtype=np.uint8)


def test_footprint_follows_historical_water_beyond_current_outline():
    # Lake 1 today is one pixel; in an older epoch the water reached two pixels east.
    lake_ids = np.zeros((3, 6), dtype=np.int32)
    lake_ids[1, 1] = 1
    old = _grid([[0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0]])
    fp = lake_footprints(lake_ids, [old], max_distance_px=10)
    assert fp[1].tolist() == [1, 1, 1, 1, 0, 0]
    assert fp[0].sum() == 0


def test_footprint_ignores_disconnected_and_distant_water():
    lake_ids = np.zeros((1, 12), dtype=np.int32)
    lake_ids[0, 0] = 1
    water = _grid([[1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1]])
    fp = lake_footprints(lake_ids, [water], max_distance_px=5)
    assert fp.tolist() == [[1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]]


def test_footprint_splits_connected_lakes_by_nearest_outline():
    lake_ids = np.zeros((1, 7), dtype=np.int32)
    lake_ids[0, 0] = 1
    lake_ids[0, 6] = 2
    water = _grid([[1, 1, 1, 1, 1, 1, 1]])
    fp = lake_footprints(lake_ids, [water], max_distance_px=10)
    assert fp.tolist() == [[1, 1, 1, 1, 2, 2, 2]]


def test_lake_pixel_stats_counts_water_unobserved_and_boundary():
    footprints = np.array([[1, 1, 1], [1, 1, 1], [2, 2, 0]], dtype=np.int32)
    water = _grid([[1, 1, 0], [1, 1, UNOBSERVED], [1, 0, 1]])
    clear = np.array([[5, 5, 5], [5, 5, 1], [3, 3, 3]], dtype=np.int16)
    comp = Composite(median_mndwi=np.zeros((3, 3), np.float32), clear_count=clear, water=water)
    stats = lake_pixel_stats(footprints, comp, n_lakes=2)
    one, two = stats
    assert (one.footprint, one.water, one.unobserved) == (6, 4, 1)
    assert one.boundary == 4
    assert one.median_clear_obs == 5
    assert (two.footprint, two.water, two.unobserved) == (2, 1, 0)

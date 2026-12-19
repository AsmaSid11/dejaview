import numpy as np
import pytest

from app.geospatial.display import (
    AMBER,
    CYAN,
    RED,
    WORLDCOVER_PALETTE,
    built_difference,
    built_up_rgba,
    categorical_rgba,
    median_composite,
    stretch_to_byte,
    water_difference,
)
from app.geospatial.lakes import LAND, UNOBSERVED, WATER


def test_median_composite_ignores_nan_and_keeps_unobserved():
    stack = np.array(
        [
            [[0.1, np.nan]],
            [[0.3, np.nan]],
            [[np.nan, np.nan]],
        ],
        dtype=np.float32,
    )
    out = median_composite(stack)
    assert out[0, 0] == pytest.approx(0.2)
    assert np.isnan(out[0, 1])


def test_stretch_reserves_zero_for_no_data_and_clips():
    refl = np.array([[np.nan, -0.1, 0.0, 0.3, 0.9]], dtype=np.float32)
    out = stretch_to_byte(refl)
    assert out.tolist() == [[0, 1, 1, 255, 255]]


def test_stretch_is_identical_across_epochs():
    a = stretch_to_byte(np.array([[0.12]], dtype=np.float32))
    b = stretch_to_byte(np.array([[0.12]], dtype=np.float32))
    assert a.tolist() == b.tolist()


def test_built_up_rgba_clear_where_empty_or_nodata():
    values = np.array([[0, 5000, 10000, -1]], dtype=np.float32)
    out = built_up_rgba(values, nodata=-1)
    assert out[3].tolist() == [[0, 140, 240, 0]]
    assert tuple(out[:3, 0, 2]) == AMBER


def test_categorical_rgba_uses_palette_and_skips_unknown_classes():
    classes = np.array([[10, 50, 0]], dtype=np.uint8)
    out = categorical_rgba(classes, WORLDCOVER_PALETTE)
    assert tuple(out[:3, 0, 0]) == WORLDCOVER_PALETTE[10]
    assert tuple(out[:3, 0, 1]) == WORLDCOVER_PALETTE[50]
    assert out[3, 0, 2] == 0


def test_water_difference_counts_and_colours():
    before = np.array([[LAND, WATER, WATER, UNOBSERVED]], dtype=np.uint8)
    after = np.array([[WATER, LAND, WATER, WATER]], dtype=np.uint8)
    diff = water_difference(before, after)
    assert (diff.gained, diff.lost, diff.unchanged, diff.unobserved) == (1, 1, 1, 1)
    assert tuple(diff.rgba[:3, 0, 0]) == CYAN
    assert tuple(diff.rgba[:3, 0, 1]) == RED
    assert diff.rgba[3, 0, 2] == 0
    assert diff.rgba[3, 0, 3] == 0


def test_water_difference_requires_one_grid():
    with pytest.raises(ValueError):
        water_difference(np.zeros((2, 2), np.uint8), np.zeros((3, 3), np.uint8))


def test_built_difference_applies_threshold_both_ways():
    before = np.array([[0, 0, 5000, 2000, -1]], dtype=np.float32)
    after = np.array([[999, 4000, 1000, 2000, 8000]], dtype=np.float32)
    diff = built_difference(before, after, nodata=-1)
    assert (diff.gained, diff.lost, diff.unchanged, diff.unobserved) == (1, 1, 2, 1)
    assert diff.rgba[3, 0, 0] == 0
    assert tuple(diff.rgba[:3, 0, 1]) == AMBER
    assert tuple(diff.rgba[:3, 0, 2]) == CYAN

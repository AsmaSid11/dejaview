import numpy as np
import pytest

from app.geospatial.display import LST_STOPS, POPULATION_STOPS, ramp_rgba
from app.geospatial.heat import summarise, surface_temperature_c, uncertainty_k


def test_surface_temperature_uses_usgs_scale_factors():
    # 300 K = 26.85 C  ->  DN = (300 - 149) / 0.00341802
    dn = np.array([[round((300 - 149) / 0.00341802), 0]], dtype=np.uint16)
    out = surface_temperature_c(dn)
    assert out[0, 0] == pytest.approx(26.85, abs=0.01)
    assert np.isnan(out[0, 1])


def test_uncertainty_fill_is_nan():
    out = uncertainty_k(np.array([250, -9999, 0], dtype=np.int16))
    assert out[0] == pytest.approx(2.5)
    assert np.isnan(out[1]) and np.isnan(out[2])


def test_summary_ignores_nan():
    values = np.array([np.nan, *range(101)], dtype=np.float32)
    assert summarise(values) == {"p2": 2.0, "median": 50.0, "p98": 98.0}
    assert summarise(np.array([np.nan]))["median"] is None


def test_ramp_hits_stops_and_clamps():
    lo, hi = LST_STOPS[0], LST_STOPS[-1]
    values = np.array([np.nan, lo[0] - 1, lo[0], hi[0], hi[0] + 10], dtype=np.float32)
    rgba = ramp_rgba(values, LST_STOPS)
    assert rgba[3, 0] == 0
    assert tuple(rgba[:, 1]) == tuple(rgba[:, 2]) == lo[1]
    assert tuple(rgba[:, 3]) == hi[1] == tuple(rgba[:, 4])


def test_ramp_can_clear_values_below_the_first_stop():
    rgba = ramp_rgba(np.array([0.5, 1.0]), POPULATION_STOPS, clear_below=True)
    assert rgba[3, 0] == 0 and rgba[3, 1] == POPULATION_STOPS[0][1][3]


def test_ramp_interpolates_between_stops():
    (a, ca), (b, cb) = POPULATION_STOPS[1], POPULATION_STOPS[2]
    rgba = ramp_rgba(np.array([(a + b) / 2]), POPULATION_STOPS)
    assert rgba[0, 0] == round((ca[0] + cb[0]) / 2)


def test_ramp_rejects_unordered_stops():
    with pytest.raises(ValueError):
        ramp_rgba(np.zeros(2), [(1.0, (0, 0, 0, 0)), (1.0, (0, 0, 0, 0))])

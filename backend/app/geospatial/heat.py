"""Landsat Collection 2 Level-2 surface temperature.

Land-surface temperature is the radiative skin temperature of roofs, roads, soil and
canopy at the moment of the overpass (about 10:30 IST). It is not air temperature and it
is not a daily or seasonal mean.
"""

from __future__ import annotations

import numpy as np
from numpy.typing import NDArray

ST_SCALE = 0.00341802
ST_OFFSET = 149.0
ST_QA_SCALE = 0.01
"""USGS Collection 2 Level-2 scale factors for ST_B10 (kelvin) and ST_QA (kelvin)."""
KELVIN = 273.15

MAX_UNCERTAINTY_K = 5.0
"""Pixels whose USGS uncertainty exceeds this are dropped; they cluster at cloud edges."""


def surface_temperature_c(dn: NDArray[np.integer]) -> NDArray[np.float32]:
    """ST_B10 digital numbers to degrees C; fill (0) becomes NaN."""
    celsius = dn.astype(np.float64) * ST_SCALE + ST_OFFSET - KELVIN
    celsius[dn == 0] = np.nan
    return celsius.astype(np.float32)


def uncertainty_k(dn: NDArray[np.integer]) -> NDArray[np.float32]:
    """ST_QA digital numbers to kelvin; fill (-9999 or 0) becomes NaN."""
    k = dn.astype(np.float64) * ST_QA_SCALE
    k[(dn <= 0)] = np.nan
    return k.astype(np.float32)


def summarise(celsius: NDArray[np.floating]) -> dict[str, float | None]:
    """Percentiles over valid pixels, rounded to 0.1 degrees C."""
    valid = celsius[np.isfinite(celsius)]
    if valid.size == 0:
        return {"p2": None, "median": None, "p98": None}
    p2, median, p98 = np.percentile(valid, [2, 50, 98])
    return {
        "p2": round(float(p2), 1),
        "median": round(float(median), 1),
        "p98": round(float(p98), 1),
    }

"""Modelled built-up surface of the whole study area, one total per GHSL epoch."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio


def ghsl_utm_path(data_dir: Path, city_id: str) -> Path:
    """GHSL built-up on the 100 m EPSG:32644 grid, written by `just indices`."""
    return data_dir / "processed" / "change" / f"{city_id}-ghsl-built-s-utm100.tif"


@lru_cache(maxsize=4)
def _totals(path: Path, mtime: float) -> dict[int, float]:
    with rasterio.open(path) as src:
        # Bands are described as "1975 (derived)"; cells hold square metres of built-up surface.
        return {
            int(d.split(" ")[0]): float(np.nansum(src.read(i), dtype=np.float64))
            for i, d in enumerate(src.descriptions, start=1)
            if d
        }


def built_up_totals(data_dir: Path, city_id: str) -> dict[int, float]:
    path = ghsl_utm_path(data_dir, city_id)
    return _totals(path, path.stat().st_mtime) if path.is_file() else {}

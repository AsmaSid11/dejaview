"""Raster sampling at a point. Never reads a whole raster into memory."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from rasterio.io import DatasetReader
from rasterio.windows import Window

from app.geospatial.projection import WGS84, transform_point


@dataclass(frozen=True)
class RasterSample:
    value: float | None
    row: int | None
    col: int | None
    status: str
    """'ok', 'nodata', or 'outside'."""


def sample_point(
    dataset: DatasetReader, lon: float, lat: float, band: int = 1, src_crs: str = WGS84
) -> RasterSample:
    """Read one pixel under (lon, lat). Reads a single-pixel window only."""
    if dataset.crs is None:
        raise ValueError("raster has no CRS; refusing to guess")
    x, y = transform_point(lon, lat, src_crs, dataset.crs.to_string())
    row, col = dataset.index(x, y)
    if not (0 <= row < dataset.height and 0 <= col < dataset.width):
        return RasterSample(value=None, row=None, col=None, status="outside")
    pixel = dataset.read(
        band, window=Window.from_slices((row, row + 1), (col, col + 1)), masked=True
    )
    if np.ma.is_masked(pixel) and bool(np.ma.getmaskarray(pixel)[0, 0]):
        return RasterSample(value=None, row=row, col=col, status="nodata")
    return RasterSample(value=float(pixel[0, 0]), row=row, col=col, status="ok")

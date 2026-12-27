"""CRS handling. Every area and distance is computed in a projected CRS."""

from __future__ import annotations

from functools import lru_cache

import numpy as np
import shapely
from pyproj import CRS, Transformer
from shapely.geometry.base import BaseGeometry

WGS84 = "EPSG:4326"
HYDERABAD_UTM = "EPSG:32644"


@lru_cache(maxsize=32)
def get_transformer(src_crs: str, dst_crs: str) -> Transformer:
    return Transformer.from_crs(src_crs, dst_crs, always_xy=True)


def require_projected(crs: str) -> None:
    parsed = CRS.from_user_input(crs)
    if not parsed.is_projected:
        raise ValueError(f"{crs} is not a projected CRS; areas and distances need metres")


def transform_point(x: float, y: float, src_crs: str, dst_crs: str) -> tuple[float, float]:
    tx, ty = get_transformer(src_crs, dst_crs).transform(x, y)
    return float(tx), float(ty)


def transform_geometry(geom: BaseGeometry, src_crs: str, dst_crs: str) -> BaseGeometry:
    if src_crs == dst_crs:
        return geom
    transformer = get_transformer(src_crs, dst_crs)

    def _apply(coords: np.ndarray) -> np.ndarray:
        xs, ys = transformer.transform(coords[:, 0], coords[:, 1])
        return np.column_stack([xs, ys])

    return shapely.transform(geom, _apply)


def area_m2(geom: BaseGeometry, src_crs: str = WGS84, projected_crs: str = HYDERABAD_UTM) -> float:
    """Planar area in square metres, measured in ``projected_crs``."""
    require_projected(projected_crs)
    return float(transform_geometry(geom, src_crs, projected_crs).area)


def length_m(geom: BaseGeometry, src_crs: str = WGS84, projected_crs: str = HYDERABAD_UTM) -> float:
    """Planar length (or perimeter) in metres, measured in ``projected_crs``."""
    require_projected(projected_crs)
    return float(transform_geometry(geom, src_crs, projected_crs).length)

"""Vector queries. Inputs are EPSG:4326 unless stated; measures happen in metres."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from shapely.geometry import Point
from shapely.geometry.base import BaseGeometry

from app.geospatial.projection import (
    HYDERABAD_UTM,
    WGS84,
    require_projected,
    transform_geometry,
)


def point_in_polygon(lon: float, lat: float, polygon: BaseGeometry) -> bool:
    """True when the point is inside or on the boundary of ``polygon``."""
    return bool(polygon.intersects(Point(lon, lat)))


@dataclass(frozen=True)
class NearestResult:
    index: int
    distance_m: float


def nearest_feature(
    lon: float,
    lat: float,
    geometries: Sequence[BaseGeometry],
    projected_crs: str = HYDERABAD_UTM,
    max_distance_m: float | None = None,
) -> NearestResult | None:
    """Closest geometry to the point, by planar distance in ``projected_crs``."""
    require_projected(projected_crs)
    if not geometries:
        return None
    point = transform_geometry(Point(lon, lat), WGS84, projected_crs)
    best: NearestResult | None = None
    for i, geom in enumerate(geometries):
        d = float(point.distance(transform_geometry(geom, WGS84, projected_crs)))
        if best is None or d < best.distance_m:
            best = NearestResult(index=i, distance_m=d)
    if best is not None and max_distance_m is not None and best.distance_m > max_distance_m:
        return None
    return best


def buffer_m(
    geom: BaseGeometry, distance_m: float, projected_crs: str = HYDERABAD_UTM
) -> BaseGeometry:
    """Buffer by a distance in metres; returns EPSG:4326."""
    require_projected(projected_crs)
    projected = transform_geometry(geom, WGS84, projected_crs)
    return transform_geometry(projected.buffer(distance_m), projected_crs, WGS84)


def intersection_area_m2(
    a: BaseGeometry, b: BaseGeometry, projected_crs: str = HYDERABAD_UTM
) -> float:
    require_projected(projected_crs)
    pa = transform_geometry(a, WGS84, projected_crs)
    pb = transform_geometry(b, WGS84, projected_crs)
    return float(pa.intersection(pb).area)

"""OSM polygons around a point, from PostGIS (table osm_areas, EPSG:32644).

Loaded by `just db-seed`. Inspection works without the database; it then says that
nearby water and the ward are unavailable instead of guessing them.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Protocol

from sqlalchemy import Connection, text
from sqlalchemy.exc import SQLAlchemyError

from app.database import get_engine

DB_HINT = "Run `just db-up`, `just db-migrate` and `just db-seed`."


class FeaturesUnavailableError(RuntimeError):
    pass


@dataclass(frozen=True)
class AreaHit:
    id: str
    kind: str
    name: str | None
    admin_level: int | None
    area_m2: float


@dataclass(frozen=True)
class WaterHit:
    id: str
    name: str | None
    distance_m: float
    area_m2: float


@dataclass(frozen=True)
class AreaShape:
    id: str
    name: str | None
    area_m2: float
    geometry: dict[str, Any]
    """GeoJSON geometry in EPSG:32644 metres."""


class FeatureLookup(Protocol):
    def containing(self, city_id: str, lon: float, lat: float) -> list[AreaHit]: ...

    def nearby_water(
        self, city_id: str, lon: float, lat: float, radius_m: float, limit: int
    ) -> list[WaterHit]: ...

    def areas(self, city_id: str, kind: str) -> list[AreaShape]: ...


_POINT = "ST_Transform(ST_SetSRID(ST_MakePoint(:lon, :lat), 4326), 32644)"

_CONTAINING = text(
    f"""
    SELECT id, kind, name, admin_level, ST_Area(geom) AS area_m2
    FROM osm_areas
    WHERE city_id = :city_id AND ST_Intersects(geom, {_POINT})
    ORDER BY ST_Area(geom)
    """
)

_NEARBY_WATER = text(
    f"""
    SELECT id, name, ST_Distance(geom, {_POINT}) AS distance_m, ST_Area(geom) AS area_m2
    FROM osm_areas
    WHERE city_id = :city_id AND kind = 'water' AND ST_DWithin(geom, {_POINT}, :radius)
    ORDER BY distance_m, area_m2 DESC
    LIMIT :limit
    """
)

_AREAS = text(
    """
    SELECT id, name, ST_Area(geom) AS area_m2, ST_AsGeoJSON(geom) AS geometry
    FROM osm_areas
    WHERE city_id = :city_id AND kind = :kind
    ORDER BY id
    """
)

_COUNT = text("SELECT count(*) FROM osm_areas WHERE city_id = :city_id")


class PostgisFeatures:
    """Raises FeaturesUnavailableError when PostGIS is down, unmigrated or not seeded."""

    def _ready(self, conn: Connection, city_id: str) -> None:
        count = conn.execute(_COUNT, {"city_id": city_id}).scalar_one()
        if not count:
            raise FeaturesUnavailableError(f"No OSM areas are loaded for {city_id}. {DB_HINT}")

    def containing(self, city_id: str, lon: float, lat: float) -> list[AreaHit]:
        try:
            with get_engine().connect() as conn:
                self._ready(conn, city_id)
                rows = conn.execute(_CONTAINING, {"city_id": city_id, "lon": lon, "lat": lat})
                return [
                    AreaHit(r.id, r.kind, r.name, r.admin_level, float(r.area_m2)) for r in rows
                ]
        except SQLAlchemyError as exc:
            raise FeaturesUnavailableError(f"PostGIS is not reachable. {DB_HINT}") from exc

    def nearby_water(
        self, city_id: str, lon: float, lat: float, radius_m: float, limit: int
    ) -> list[WaterHit]:
        params = {"city_id": city_id, "lon": lon, "lat": lat, "radius": radius_m, "limit": limit}
        try:
            with get_engine().connect() as conn:
                self._ready(conn, city_id)
                rows = conn.execute(_NEARBY_WATER, params)
                return [WaterHit(r.id, r.name, float(r.distance_m), float(r.area_m2)) for r in rows]
        except SQLAlchemyError as exc:
            raise FeaturesUnavailableError(f"PostGIS is not reachable. {DB_HINT}") from exc

    def areas(self, city_id: str, kind: str) -> list[AreaShape]:
        try:
            with get_engine().connect() as conn:
                self._ready(conn, city_id)
                rows = conn.execute(_AREAS, {"city_id": city_id, "kind": kind})
                return [
                    AreaShape(r.id, r.name, float(r.area_m2), json.loads(r.geometry)) for r in rows
                ]
        except SQLAlchemyError as exc:
            raise FeaturesUnavailableError(f"PostGIS is not reachable. {DB_HINT}") from exc

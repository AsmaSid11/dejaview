"""Upsert data/cities.yaml and data/manifest.yaml into PostGIS, and load OSM polygons
used by point inspection (water, GHMC wards, named places, parks).

uv run --project backend python scripts/db_seed.py
"""

from __future__ import annotations

import json
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "backend"))
sys.path.insert(0, str(REPO_ROOT))

from sqlalchemy import Connection, text  # noqa: E402
from sqlalchemy.dialects.postgresql import insert  # noqa: E402

from app.database import get_engine  # noqa: E402
from app.models import CityRow, DatasetRow  # noqa: E402
from app.services.registry import Registry  # noqa: E402
from scripts.tiles.build_basemap import osm_ref  # noqa: E402

OSM_ID = "osm_geofabrik_southern_zone"
PLACE_KINDS = {"neighbourhood", "suburb", "quarter", "locality", "village", "hamlet", "town"}

_INSERT_AREA = text(
    """
    INSERT INTO osm_areas (id, city_id, kind, name, admin_level, tags, geom, snapshot_date)
    VALUES (
        :id, :city_id, :kind, :name, :admin_level, CAST(:tags AS json),
        ST_Multi(ST_CollectionExtract(ST_MakeValid(
            ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(:geometry), 4326), 32644)), 3)),
        :snapshot_date
    )
    ON CONFLICT (id, city_id) DO NOTHING
    """
)


def area_kind(props: dict[str, Any]) -> str | None:
    """Which inspection role an OSM polygon plays, or None to skip it."""
    if props.get("natural") == "water" or props.get("landuse") in {"reservoir", "basin"}:
        return "water"
    if props.get("boundary") == "administrative" and props.get("admin_level") == "10":
        return "ward"
    if props.get("place") in PLACE_KINDS and props.get("name"):
        return "place"
    if props.get("leisure") == "park" and props.get("name"):
        return "park"
    return None


def osm_areas(gazetteer_seq: Path) -> Iterator[dict[str, Any]]:
    for line in gazetteer_seq.read_text(encoding="utf-8").splitlines():
        line = line.strip().lstrip("\x1e")
        if not line:
            continue
        feat = json.loads(line)
        geom = feat.get("geometry")
        if not geom or geom["type"] not in {"Polygon", "MultiPolygon"}:
            continue
        props = feat.get("properties", {})
        kind = area_kind(props)
        if kind is None:
            continue
        level = props.get("admin_level")
        yield {
            "id": osm_ref(feat.get("id", "")),
            "kind": kind,
            "name": props.get("name:en") or props.get("name"),
            "admin_level": int(level) if level and level.isdigit() else None,
            "tags": json.dumps({k: v for k, v in props.items() if not k.startswith("name:")}),
            "geometry": json.dumps(geom),
        }


def seed_osm_areas(conn: Connection, registry: Registry, city_id: str) -> int:
    seq = registry.data_dir / "processed" / "osm" / f"{city_id}-gazetteer.geojsonseq"
    if not seq.is_file():
        print(f"  {city_id}: no OSM polygons yet (run `just tiles-basemap`); skipped.")
        return 0
    snapshot = registry.provenance_for(OSM_ID).observation_date
    conn.execute(text("DELETE FROM osm_areas WHERE city_id = :c"), {"c": city_id})
    rows = [row | {"city_id": city_id, "snapshot_date": snapshot} for row in osm_areas(seq)]
    if rows:
        conn.execute(_INSERT_AREA, rows)
    return len(rows)


def main() -> int:
    registry = Registry.load(REPO_ROOT / "data")
    with get_engine().begin() as conn:
        for city in registry.cities:
            row = {
                "id": city.id,
                "name": city.name,
                "projected_crs": city.projected_crs,
                "definition": city.model_dump(mode="json"),
            }
            stmt = insert(CityRow).values(**row)
            conn.execute(stmt.on_conflict_do_update(index_elements=["id"], set_=row))
        count = 0
        for ds in registry.manifest.datasets:
            for city_id in ds.city_ids:
                row = {
                    "id": ds.id,
                    "city_id": city_id,
                    "name": ds.name,
                    "provider": ds.provider,
                    "licence": ds.licence,
                    "method": ds.method,
                    "resolution_m": ds.resolution_m,
                    "verified": ds.verified,
                    "status": ds.status,
                    "definition": ds.model_dump(mode="json"),
                }
                stmt = insert(DatasetRow).values(**row)
                conn.execute(stmt.on_conflict_do_update(index_elements=["id", "city_id"], set_=row))
                count += 1
        print(f"Seeded {len(registry.cities)} cities and {count} dataset rows.")
        for city in registry.cities:
            n = seed_osm_areas(conn, registry, city.id)
            print(f"Loaded {n} OSM areas for {city.id}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

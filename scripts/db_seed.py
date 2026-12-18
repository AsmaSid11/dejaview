"""Upsert data/cities.yaml and data/manifest.yaml into PostGIS.

uv run --project backend python scripts/db_seed.py
"""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from sqlalchemy.dialects.postgresql import insert  # noqa: E402

from app.database import get_engine  # noqa: E402
from app.models import CityRow, DatasetRow  # noqa: E402
from app.services.registry import Registry  # noqa: E402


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
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

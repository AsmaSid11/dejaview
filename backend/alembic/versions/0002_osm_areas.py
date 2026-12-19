"""osm_areas: OSM polygons for point inspection (water, wards, places, parks)

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-19
"""

import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "osm_areas",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("city_id", sa.String(64), sa.ForeignKey("cities.id"), primary_key=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("name", sa.String(300), nullable=True),
        sa.Column("admin_level", sa.Integer, nullable=True),
        sa.Column("tags", sa.JSON, nullable=False),
        sa.Column(
            "geom",
            Geometry("MULTIPOLYGON", srid=32644, spatial_index=False),
            nullable=False,
        ),
        sa.Column("snapshot_date", sa.Date, nullable=True),
        sa.CheckConstraint("kind IN ('water', 'ward', 'place', 'park')", name="ck_osm_area_kind"),
    )
    op.create_index("ix_osm_areas_geom", "osm_areas", ["geom"], postgresql_using="gist")
    op.create_index("ix_osm_areas_city_kind", "osm_areas", ["city_id", "kind"])


def downgrade() -> None:
    op.drop_index("ix_osm_areas_city_kind", table_name="osm_areas")
    op.drop_index("ix_osm_areas_geom", table_name="osm_areas")
    op.drop_table("osm_areas")

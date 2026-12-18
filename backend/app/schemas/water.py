from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import Field

from app.schemas.common import Contract
from app.schemas.provenance import Provenance

BoundaryType = Literal["official", "ftl", "observed_extent"]
"""Official notified boundary, Full Tank Level boundary, or water seen by a sensor.
These are three different things and are never compared as if they were one."""

Season = Literal["pre_monsoon", "monsoon", "post_monsoon", "winter", "annual", "unknown"]


class WaterBoundary(Contract):
    boundary_type: BoundaryType
    lake_id: str
    city_id: str
    geometry: dict[str, Any] = Field(description="GeoJSON geometry in EPSG:4326")
    observation_dates: list[date] = Field(default_factory=list)
    season: Season
    composite_method: str | None = Field(
        default=None, description="e.g. 'median of 4 scenes, Oct-Dec 2023'; null for vectors"
    )
    provenance: Provenance

from __future__ import annotations

from pydantic import Field

from app.schemas.common import Contract, DateRange, Method, PageMeta
from app.schemas.confidence import Confidence
from app.schemas.provenance import Provenance
from app.schemas.water import BoundaryType


class LakeEpoch(Contract):
    """One post-monsoon observed-extent composite."""

    id: str
    label: str
    year_start: int
    year_end: int
    months: list[int] = Field(description="Calendar months included in the season window")
    date_range: DateRange = Field(description="First and last scene actually used")
    scene_count: int = Field(ge=0)
    platforms: list[str]
    sensor: str = Field(description="Sensor family used for like-with-like checks")
    resolution_m: float
    method: Method


class LakeEpochArea(Contract):
    epoch_id: str
    area_m2: float | None = Field(
        description="Observed water area; null when too much of the footprint was unobserved"
    )
    water_pixels: int
    shoreline_uncertainty_m2: float = Field(
        description="Area of shoreline pixels: what a one-pixel shift could move"
    )
    unobserved_fraction: float = Field(ge=0, le=1)
    median_clear_observations: float


class LakeComparison(Contract):
    from_epoch: str
    to_epoch: str
    change_m2: float | None
    percent_change: float | None = Field(
        description="Only for lakes large enough at 30 m and changes beyond the uncertainty"
    )
    within_uncertainty: bool
    statement: str
    confidence: Confidence


class LakeSummary(Contract):
    id: str
    name: str
    osm_id: str
    lon: float
    lat: float
    osm_area_m2: float = Field(description="Area of today's OSM water polygon, EPSG:32644")
    areas: list[LakeEpochArea]


class UnavailableBoundary(Contract):
    boundary_type: BoundaryType
    reason: str


class LakeAutopsy(Contract):
    city_id: str
    lake: LakeSummary
    boundary_type: BoundaryType = Field(description="The only boundary type measured here")
    epochs: list[LakeEpoch]
    comparisons: list[LakeComparison]
    unavailable_boundaries: list[UnavailableBoundary]
    caveats: list[str]
    methodology: str
    provenance: list[Provenance]


class LakeList(Contract):
    city_id: str
    available: bool
    unavailable_reason: str | None
    epochs: list[LakeEpoch]
    items: list[LakeSummary]
    page: PageMeta
    provenance: list[Provenance]

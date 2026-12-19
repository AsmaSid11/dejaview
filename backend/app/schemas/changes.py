from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.common import Contract, DateRange, Method
from app.schemas.confidence import Confidence
from app.schemas.layer import LegendItem
from app.schemas.provenance import Provenance

ChangeClassId = Literal["water", "green", "other", "open", "partly_built", "mostly_built"]
AreaKind = Literal["city", "ward"]


class ChangeClass(Contract):
    id: ChangeClassId
    label: str
    color: str
    definition: str


class ChangeEpoch(Contract):
    id: str
    label: str
    date_range: DateRange
    platforms: list[str]
    scene_count: int
    median_day_of_year: int


class ClassChange(Contract):
    class_id: ChangeClassId
    before_m2: float
    after_m2: float
    gained_m2: float = Field(description="Became this class")
    lost_m2: float = Field(description="Stopped being this class")


class BuiltUpChange(Contract):
    """GHSL modelled built-up surface on the 100 m EPSG:32644 grid (sum-preserving)."""

    from_year: int
    to_year: int
    from_note: str | None
    to_note: str | None
    from_m2: float
    to_m2: float
    transitions_m2: list[list[float]] = Field(
        description="3x3 cell areas by built-up share: rows earlier, columns later"
    )


class AreaChange(Contract):
    id: str
    name: str
    kind: AreaKind
    area_m2: float = Field(description="Pixel-centre area of the zone on the 30 m grid")
    bbox: list[float] | None = Field(
        default=None, description="[west, south, east, north] in degrees, for the map camera"
    )
    observed_fraction: float = Field(ge=0, le=1)
    reportable: bool
    note: str | None = None
    transitions_m2: list[list[float]] | None = Field(
        default=None,
        description="3x3 Landsat classes, rows earlier, columns later; like-for-like pairs only",
    )
    classes: list[ClassChange] = Field(default_factory=list)
    mean_ndvi_before: float | None = None
    mean_ndvi_after: float | None = None
    built_up: BuiltUpChange | None = None
    confidence: Confidence | None = Field(
        default=None, description="For this area's figures; absent when they are withheld"
    )


class ChangeReport(Contract):
    city_id: str
    from_epoch: ChangeEpoch
    to_epoch: ChangeEpoch
    epochs: list[ChangeEpoch] = Field(description="All epochs that can be paired")
    same_instrument: bool
    same_season: bool
    method: Method
    pixel_size_m: float
    green_ndvi_threshold: float
    classes: list[ChangeClass]
    built_classes: list[ChangeClass]
    compared_classes: list[ChangeClassId] = Field(
        description="Landsat classes whose change is reported for this pair"
    )
    comparison_note: str | None = Field(
        default=None, description="Why vegetation is not compared for this pair"
    )
    city: AreaChange
    areas: list[AreaChange]
    areas_unavailable_reason: str | None = None
    overlay_url: str
    overlay_coordinates: list[list[float]]
    overlay_legend: list[LegendItem]
    caveats: list[str]
    confidence: Confidence
    provenance: list[Provenance]

from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.common import Contract, DateRange, LayerIdentity, Method
from app.schemas.layer import LegendItem
from app.schemas.provenance import Provenance

Comparison = Literal["difference", "side_by_side", "none"]
DifferenceKind = Literal["water", "built_up"]


class TimelineEpochConfig(Contract):
    id: str = Field(pattern=r"^[a-z0-9-]+$")
    label: str
    year: int
    path: str = Field(description="Raster PMTiles under data/, served at /tiles")
    band: int | None = Field(default=None, description="Band of the source COG, when stacked")


class TimelineSeriesConfig(Contract):
    """One entry of data/timeline.yaml, as authored."""

    id: str = Field(pattern=r"^[a-z0-9-]+$")
    city_id: str
    label: str
    description: str
    dataset_id: str
    identity: LayerIdentity
    resolution_m: float
    comparison: Comparison
    comparison_note: str
    difference: DifferenceKind | None = None
    build_recipe: str = "timeline"
    legend: list[LegendItem]
    epochs: list[TimelineEpochConfig]


class TimelineEpoch(Contract):
    id: str
    label: str
    year: int
    method: Method
    note: str | None = None
    date_range: DateRange | None = None
    available: bool
    tile_url: str | None = Field(description="Raster PMTiles path, served at /tiles")
    built_up_m2: float | None = Field(
        default=None,
        description="Modelled built-up surface of the study area; null for other series",
    )


class TimelineSeries(Contract):
    id: str
    dataset_id: str
    label: str
    description: str
    identity: LayerIdentity
    resolution_m: float
    comparison: Comparison
    comparison_note: str = Field(description="Why two epochs may or may not be compared")
    difference: DifferenceKind | None
    legend: list[LegendItem]
    available: bool
    unavailable_reason: str | None
    epochs: list[TimelineEpoch]
    provenance: Provenance


class Timeline(Contract):
    city_id: str
    series: list[TimelineSeries]


class TimelineDifference(Contract):
    """A display overlay between two epochs of one series. Counts are of source pixels."""

    series_id: str
    from_epoch: str
    to_epoch: str
    method: Method
    image_url: str
    coordinates: list[list[float]] = Field(
        description="Image corners as [lon, lat]: top-left, top-right, bottom-right, bottom-left"
    )
    legend: list[LegendItem]
    pixel_size_m: float
    gained_pixels: int
    lost_pixels: int
    unchanged_pixels: int
    unobserved_pixels: int
    gained_m2: float | None = Field(description="Only where pixels are equal-area in EPSG:32644")
    lost_m2: float | None
    caveats: list[str]
    provenance: list[Provenance]

from __future__ import annotations

from datetime import datetime

from pydantic import Field

from app.schemas.common import Contract, Method
from app.schemas.layer import LegendItem
from app.schemas.provenance import Provenance


class WardFigure(Contract):
    id: str
    name: str
    bbox: list[float] | None = Field(default=None, description="WGS84 west, south, east, north")
    area_km2: float = Field(description="Pixel count times pixel area on the EPSG:32644 grid")
    reportable: bool
    note: str | None = None


class WardHeat(WardFigure):
    observed_fraction: float = Field(description="Share of the ward's pixels with a valid LST")
    mean_c: float | None = None
    difference_c: float | None = Field(
        default=None, description="Ward mean minus the study-area median, same scene"
    )


class HeatScene(Contract):
    scene_id: str
    platform: str
    acquired: datetime = Field(description="Scene centre time, UTC")
    local_time: str = Field(description="Acquisition time in IST")
    scene_cloud_cover: float = Field(description="USGS whole-scene cloud cover, percent")
    observed_fraction: float = Field(description="Share of study-area pixels kept after QA")


class UrbanHeatReport(Contract):
    """Land-surface temperature from one clear Landsat scene, city-wide and per OSM ward."""

    city_id: str
    available: bool
    unavailable_reason: str | None = None
    scene: HeatScene | None = None
    pixel_size_m: float | None = None
    p2_c: float | None = None
    median_c: float | None = None
    p98_c: float | None = None
    uncertainty_median_k: float | None = Field(
        default=None, description="Median USGS ST_QA uncertainty of the kept pixels"
    )
    wards: list[WardHeat] = Field(default_factory=list)
    wards_unavailable_reason: str | None = None
    legend: list[LegendItem] = Field(default_factory=list)
    method: Method = "derived"
    caveats: list[str] = Field(default_factory=list)
    provenance: list[Provenance] = Field(default_factory=list)


class WardDensity(WardFigure):
    residents: float | None = Field(default=None, description="Modelled, rounded to 100")
    per_km2: float | None = Field(default=None, description="Modelled, rounded to 100")


class DensityReport(Contract):
    """GHS-POP modelled residents, city-wide and per OSM ward. A model, not a census."""

    city_id: str
    available: bool
    unavailable_reason: str | None = None
    epoch_year: int | None = None
    residents: float | None = Field(default=None, description="Study area, rounded to 1,000")
    area_km2: float | None = None
    wards: list[WardDensity] = Field(default_factory=list)
    wards_unavailable_reason: str | None = None
    legend: list[LegendItem] = Field(default_factory=list)
    method: Method = "derived"
    caveats: list[str] = Field(default_factory=list)
    provenance: list[Provenance] = Field(default_factory=list)

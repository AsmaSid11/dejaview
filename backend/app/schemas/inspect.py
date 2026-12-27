from __future__ import annotations

from datetime import date

from pydantic import Field

from app.schemas.common import Contract, Method
from app.schemas.confidence import Confidence
from app.schemas.provenance import Provenance
from app.schemas.water import BoundaryType


class InspectLocation(Contract):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    neighbourhood: str | None = Field(
        default=None, description="Only from a cited polygon; never inferred"
    )
    name: str | None = None
    provenance: Provenance | None = Field(
        default=None, description="Source of name and neighbourhood, when either is set"
    )


class LandCoverSample(Contract):
    classification: str
    value: float | None = Field(
        default=None, description="Raw value when the product is continuous, e.g. built-up m²"
    )
    unit: str | None = None
    observation_date: date | None = None
    epoch_label: str = Field(description="Human label for the epoch, e.g. '1990' or 'Oct-Dec 2023'")
    provenance: Provenance
    confidence: Confidence


class NearbyFeature(Contract):
    feature_id: str
    kind: str = Field(description="e.g. 'lake'")
    name: str | None = None
    distance_m: float = Field(ge=0)
    boundary_type: BoundaryType | None = None
    area_then_m2: float | None = Field(default=None, ge=0)
    area_now_m2: float | None = Field(default=None, ge=0)
    provenance: Provenance


class HistoricalImagery(Contract):
    date: date
    source: str
    tile_url_template: str
    provenance: Provenance


class ObservedChange(Contract):
    description: str
    method: Method
    from_label: str
    to_label: str
    provenance: list[Provenance]
    confidence: Confidence


class InspectResponse(Contract):
    city_id: str
    location: InspectLocation
    samples: list[LandCoverSample] = Field(default_factory=list)
    nearby_features: list[NearbyFeature] = Field(default_factory=list)
    historical_imagery: list[HistoricalImagery] = Field(default_factory=list)
    observed_changes: list[ObservedChange] = Field(default_factory=list)
    unavailable: list[str] = Field(
        default_factory=list, description="What we cannot answer here, stated plainly"
    )

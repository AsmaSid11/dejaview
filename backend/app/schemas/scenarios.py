from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import Field

from app.schemas.common import Contract, Method
from app.schemas.confidence import Confidence
from app.schemas.provenance import Provenance

ScenarioCase = Literal["road_closure", "corridor", "lake_restoration", "added_green"]


class LonLat(Contract):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


class RoadClosureRequest(Contract):
    """Close every mapped road at one place, then drive from origin to destination."""

    case: Literal["road_closure"]
    city_id: str = Field(max_length=40)
    closed_at: LonLat
    origin: LonLat
    destination: LonLat


class CorridorRequest(Contract):
    """Add one straight road between two junctions, then drive from origin to destination."""

    case: Literal["corridor"]
    city_id: str = Field(max_length=40)
    start: LonLat
    end: LonLat
    origin: LonLat
    destination: LonLat
    speed_kph: int = Field(ge=20, le=100)


class LakeRestorationRequest(Contract):
    """Refill the pixels of one lake that held open water in a past epoch."""

    case: Literal["lake_restoration"]
    city_id: str = Field(max_length=40)
    lake_id: str = Field(max_length=40)
    epoch_id: str = Field(max_length=40)


class AddedGreenRequest(Contract):
    """Put tree cover on a share of the open ground inside a circle."""

    case: Literal["added_green"]
    city_id: str = Field(max_length=40)
    center: LonLat
    radius_m: int = Field(ge=100, le=1000)
    share_percent: int = Field(ge=1, le=100)


ScenarioRequest = Annotated[
    RoadClosureRequest | CorridorRequest | LakeRestorationRequest | AddedGreenRequest,
    Field(discriminator="case"),
]


class RestorableEpoch(Contract):
    epoch_id: str
    label: str
    loss_m2: float = Field(description="Observed decrease to the latest epoch, beyond uncertainty")


class RestorableLake(Contract):
    lake_id: str
    name: str
    lon: float
    lat: float
    epochs: list[RestorableEpoch]


class ScenarioDefinition(Contract):
    case: ScenarioCase
    label: str
    question: str
    available: bool
    unavailable_reason: str | None = None
    assumptions: list[str]
    limitations: list[str]


class ScenarioCatalog(Contract):
    city_id: str
    cases: list[ScenarioDefinition]
    lakes: list[RestorableLake] = Field(
        description="Lakes whose observed extent fell by more than the shoreline uncertainty"
    )


class ScenarioInput(Contract):
    label: str
    value: str


class ScenarioFigure(Contract):
    """One quantity today and under the scenario. Null means it does not exist there."""

    label: str
    unit: Literal["s", "m", "m2", "share"]
    now: float | None = None
    scenario: float | None = None
    difference: float | None = None
    note: str | None = None


class ScenarioResult(Contract):
    id: str = Field(description="Encodes the inputs; GET /api/scenarios/{id} computes them again")
    city_id: str
    case: ScenarioCase
    title: str
    statement: str
    assumptions: list[str]
    inputs: list[ScenarioInput]
    limitations: list[str]
    figures: list[ScenarioFigure]
    features: dict[str, Any] = Field(
        description="GeoJSON FeatureCollection in WGS84; properties.kind names each part"
    )
    method: Method = "simulated"
    confidence: Confidence
    provenance: list[Provenance]

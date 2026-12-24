from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field

from app.schemas.common import Contract

ConfidenceLevel = Literal["high", "medium", "low", "unavailable"]

FactorScore = Annotated[int, Field(ge=0, le=2)]


class ConfidenceFactors(Contract):
    """Each factor is scored 0, 1 or 2. See docs/METHODOLOGY.md for the rubric."""

    source_quality: FactorScore
    spatial_resolution: FactorScore
    temporal_coverage: FactorScore
    observation_quality: FactorScore
    observation_count: FactorScore
    source_agreement: FactorScore


class Confidence(Contract):
    """Confidence in one finding. Never a score for a whole location."""

    level: ConfidenceLevel
    factors: ConfidenceFactors | None = Field(
        default=None,
        description="Null when the finding is unavailable, or is a scenario: neither is scored",
    )
    reason: str

from __future__ import annotations

from datetime import date

from pydantic import Field, model_validator

from app.schemas.common import Contract, DateRange, Method


class Provenance(Contract):
    """Where a value came from. Attached to every response that carries data."""

    source_id: str = Field(description="Dataset id from data/manifest.yaml")
    dataset_name: str
    provider: str
    url: str
    licence: str
    attribution: str = Field(description="Exact credit line required by the licence")
    observation_date: date | None = None
    date_range: DateRange | None = None
    resolution_m: float | None = Field(default=None, gt=0)
    method: Method
    processing: str
    limitations: list[str] = Field(default_factory=list)
    prototype: bool = False

    @model_validator(mode="after")
    def _one_temporal_reference(self) -> Provenance:
        if self.observation_date is not None and self.date_range is not None:
            raise ValueError("Give observation_date or date_range, not both")
        return self

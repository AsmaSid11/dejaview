from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.common import Contract, Method

DatasetStatus = Literal["planned", "ingested", "blocked", "deferred", "not_used"]


class Epoch(Contract):
    label: str = Field(description="e.g. '1990' or '2023 Oct-Dec'")
    year: int = Field(ge=1900, le=2100)
    method: Method
    note: str | None = None


class DatasetEntry(Contract):
    id: str = Field(pattern=r"^[a-z0-9_]+$")
    name: str
    provider: str
    url: str
    licence: str
    licence_url: str | None = None
    attribution: str
    citation: str | None = None
    observation: str = Field(description="Observation dates or range, in words")
    epochs: list[Epoch] = Field(default_factory=list)
    resolution_m: float | None = Field(default=None, gt=0)
    coverage: str
    access_method: str
    processing_steps: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    method: Method
    verified: bool
    verification_note: str
    status: DatasetStatus
    phase: int = Field(ge=0, le=9, description="Phase in which the dataset is first used")
    city_ids: list[str] = Field(default_factory=lambda: ["hyderabad"])


class DatasetManifest(Contract):
    version: int
    datasets: list[DatasetEntry]

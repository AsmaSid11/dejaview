from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Method = Literal["observed", "derived", "simulated"]
"""How a value came to exist. Never interchangeable in the UI."""

LayerIdentity = Literal["current", "historical", "environmental", "simulated", "neutral"]
"""Visual identity: cyan, amber, emerald, violet, or neutral chrome."""


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class DateRange(Contract):
    start: date
    end: date

    @model_validator(mode="after")
    def _ordered(self) -> DateRange:
        if self.end < self.start:
            raise ValueError("date_range.end is before date_range.start")
        return self


class ErrorDetail(Contract):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorBody(Contract):
    error: ErrorDetail


class PageMeta(Contract):
    limit: int = Field(ge=1, le=100)
    offset: int = Field(ge=0)
    total: int = Field(ge=0)

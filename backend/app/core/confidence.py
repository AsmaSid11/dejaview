"""Deterministic confidence rubric for a single finding.

A finding is one claim, e.g. "observed water extent of lake X fell by 12% between
the 1995 and 2023 post-monsoon composites". Confidence never describes a location.
The rubric is documented in docs/METHODOLOGY.md; this module is its only implementation.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from app.schemas.common import Method
from app.schemas.confidence import Confidence, ConfidenceFactors
from app.schemas.water import BoundaryType

AGREEMENT_AREA_TOLERANCE = 0.15
"""Maximum relative difference between independent area estimates that still 'agree'."""

RESOLUTION_RATIO_LIMIT = 2.0
"""Coarser/finer resolution above this ratio is not a like-with-like comparison."""

GHSL_PROJECTED_EPOCHS = frozenset({2025, 2030})

SourceKind = Literal["instrument", "modelled", "prototype", "unknown"]
ClaimType = Literal["land_cover_point", "built_up_area", "lake_area"]

FACTOR_LABELS: dict[str, str] = {
    "source_quality": "source quality",
    "spatial_resolution": "spatial resolution",
    "temporal_coverage": "temporal coverage",
    "observation_quality": "observation quality",
    "observation_count": "observation count",
    "source_agreement": "source agreement",
}


# --- factor scorers ---------------------------------------------------------------


def score_source_quality(kind: SourceKind) -> int:
    """2 instrument product with a published spec; 1 modelled/classified; 0 otherwise."""
    return {"instrument": 2, "modelled": 1, "prototype": 0, "unknown": 0}[kind]


def score_spatial_resolution(
    claim: ClaimType,
    resolution_m: float | None = None,
    *,
    pixel_area_fraction: float | None = None,
    vector_same_boundary_type: bool = False,
) -> int:
    """Score resolution relative to the kind of claim being made.

    For lake areas, ``pixel_area_fraction`` is one pixel's area divided by the
    smaller epoch's lake area.
    """
    if claim == "lake_area":
        if vector_same_boundary_type:
            return 2
        if pixel_area_fraction is None or pixel_area_fraction < 0:
            raise ValueError("lake_area needs pixel_area_fraction or a same-type vector boundary")
        if pixel_area_fraction <= 0.02:
            return 2
        if pixel_area_fraction <= 0.10:
            return 1
        return 0

    if resolution_m is None or resolution_m <= 0:
        raise ValueError(f"{claim} needs a positive resolution_m")
    if claim == "land_cover_point":
        return 2 if resolution_m <= 10 else 1 if resolution_m <= 30 else 0
    return 2 if resolution_m <= 10 else 1 if resolution_m <= 100 else 0


@dataclass(frozen=True)
class EpochEvidence:
    """What supports one side of a comparison."""

    in_season_window: bool
    scene_count: int
    multi_year_composite: bool = False


def score_temporal_coverage(epochs: Sequence[EpochEvidence]) -> int:
    """2 every epoch inside the season window and each a composite or >= 3 scenes;
    1 inside the window with 1-2 scenes; 0 if any epoch falls outside the window."""
    if not epochs:
        raise ValueError("temporal coverage needs at least one epoch")
    if not all(e.in_season_window for e in epochs):
        return 0
    if all(e.multi_year_composite or e.scene_count >= 3 for e in epochs):
        return 2
    return 1


def score_observation_quality(
    cloud_fraction: float | None, *, qa_accepted: bool, gap_filled: bool = False
) -> int:
    """2 cloud < 10% with QA accepted; 1 cloud 10-30% or documented gap-fill; else 0."""
    if cloud_fraction is None or not qa_accepted:
        return 0
    if not 0 <= cloud_fraction <= 1:
        raise ValueError("cloud_fraction is a fraction between 0 and 1")
    if cloud_fraction > 0.30:
        return 0
    if cloud_fraction >= 0.10 or gap_filled:
        return 1
    return 2


def score_observation_count(count: int) -> int | None:
    """2 for >= 5, 1 for 2-4, 0 for 1. Zero observations is not a score: returns None."""
    if count < 0:
        raise ValueError("count cannot be negative")
    if count == 0:
        return None
    return 2 if count >= 5 else 1 if count >= 2 else 0


def score_area_agreement(areas_m2: Sequence[float]) -> int:
    """2 if >= 2 independent estimates agree within tolerance, 1 if only one, 0 if they disagree."""
    if not areas_m2:
        raise ValueError("need at least one area estimate")
    if len(areas_m2) == 1:
        return 1
    low, high = min(areas_m2), max(areas_m2)
    if high <= 0:
        return 2 if low == high else 0
    return 2 if (high - low) / high <= AGREEMENT_AREA_TOLERANCE else 0


def score_class_agreement(classes: Sequence[str]) -> int:
    """Land cover agrees only when every independent source gives the same class."""
    if not classes:
        raise ValueError("need at least one classification")
    if len(classes) == 1:
        return 1
    return 2 if len(set(classes)) == 1 else 0


# --- comparison guards ------------------------------------------------------------


@dataclass(frozen=True)
class ComparisonSide:
    dataset_id: str
    sensor: str
    resolution_m: float
    year: int
    method: Method
    boundary_type: BoundaryType | None = None


def comparison_guard(a: ComparisonSide, b: ComparisonSide) -> str | None:
    """Return why a quantitative change between ``a`` and ``b`` must not be reported,
    or None when the comparison is like with like."""
    for side in (a, b):
        if side.dataset_id.startswith("ghsl_") and side.year in GHSL_PROJECTED_EPOCHS:
            return (
                f"GHSL {side.year} is a model projection, not an observation; "
                "it cannot anchor an observed change."
            )
    if a.boundary_type != b.boundary_type:
        return (
            f"Compares a '{a.boundary_type}' boundary with a '{b.boundary_type}' boundary; "
            "official, FTL and observed-extent boundaries are not interchangeable."
        )
    if a.dataset_id == b.dataset_id == "esa_worldcover" and a.year != b.year:
        return (
            "ESA WorldCover 2020 (v100) and 2021 (v200) use different algorithms; "
            "their difference is not a land-cover change."
        )
    if a.sensor != b.sensor:
        return (
            f"Different sensors ({a.sensor} vs {b.sensor}); maps may be shown side by side "
            "but no change figure is reported."
        )
    finer, coarser = sorted((a.resolution_m, b.resolution_m))
    if coarser / finer > RESOLUTION_RATIO_LIMIT:
        return (
            f"Resolution mismatch ({finer:g} m vs {coarser:g} m) exceeds "
            f"{RESOLUTION_RATIO_LIMIT:g}x; not a like-with-like comparison."
        )
    return None


# --- level ------------------------------------------------------------------------


def _factor_summary(factors: ConfidenceFactors) -> str:
    return ", ".join(f"{label} {getattr(factors, key)}/2" for key, label in FACTOR_LABELS.items())


def unavailable(reason: str) -> Confidence:
    return Confidence(level="unavailable", factors=None, reason=reason)


def scenario_confidence(dataset_ids: Sequence[str]) -> Confidence:
    """Always low. The six factors describe observations, so a scenario gets no scores."""
    return Confidence(
        level="low",
        factors=None,
        reason="Simplified scenario. Low by rule: the six factors score observations, and this "
        "is a what-if computed from stated assumptions. "
        f"Datasets: {', '.join(dataset_ids)}.",
    )


def assess(
    factors: ConfidenceFactors | None,
    *,
    method: Method,
    dataset_ids: Sequence[str],
    has_dates: bool = True,
    guard_reason: str | None = None,
    detail: str | None = None,
) -> Confidence:
    """Map six factor scores to a level. Pure and deterministic."""
    if guard_reason:
        return unavailable(guard_reason)
    if not has_dates:
        return unavailable("Observation dates are missing, so this finding cannot be scored.")
    if factors is None:
        return unavailable("One or more confidence factors could not be determined.")

    scores = [getattr(factors, key) for key in FACTOR_LABELS]
    total = sum(scores)
    zeros = scores.count(0)

    if method == "simulated":
        level = "low"
    elif total >= 9 and zeros == 0:
        level = "high"
    elif total >= 6 and zeros <= 1:
        level = "medium"
    else:
        level = "low"

    parts = []
    if method == "simulated":
        parts.append("Simplified scenario.")
    parts.append(f"{level.capitalize()} ({total}/12): {_factor_summary(factors)}.")
    if detail:
        parts.append(detail.rstrip(".") + ".")
    parts.append(f"Datasets: {', '.join(dataset_ids) or 'none'}.")
    return Confidence(level=level, factors=factors, reason=" ".join(parts))

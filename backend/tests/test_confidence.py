from __future__ import annotations

import pytest

from app.core.confidence import (
    AGREEMENT_AREA_TOLERANCE,
    ComparisonSide,
    EpochEvidence,
    assess,
    comparison_guard,
    score_area_agreement,
    score_class_agreement,
    score_observation_count,
    score_observation_quality,
    score_source_quality,
    score_spatial_resolution,
    score_temporal_coverage,
)
from app.schemas.confidence import ConfidenceFactors

IDS = ["jrc_gsw", "landsat_c2_l2"]


def factors(*scores: int) -> ConfidenceFactors:
    keys = [
        "source_quality",
        "spatial_resolution",
        "temporal_coverage",
        "observation_quality",
        "observation_count",
        "source_agreement",
    ]
    return ConfidenceFactors(**dict(zip(keys, scores, strict=True)))


# --- levels required by the plan --------------------------------------------------


def test_all_twos_observed_is_high() -> None:
    result = assess(factors(2, 2, 2, 2, 2, 2), method="observed", dataset_ids=IDS)
    assert result.level == "high"
    assert "12/12" in result.reason
    assert "jrc_gsw" in result.reason


def test_one_zero_sum_ten_is_medium() -> None:
    assert assess(factors(2, 2, 2, 2, 2, 0), method="observed", dataset_ids=IDS).level == "medium"


def test_two_zeros_sum_eight_is_low() -> None:
    assert assess(factors(2, 2, 2, 2, 0, 0), method="derived", dataset_ids=IDS).level == "low"


def test_missing_dates_is_unavailable() -> None:
    result = assess(factors(2, 2, 2, 2, 2, 2), method="observed", dataset_ids=IDS, has_dates=False)
    assert result.level == "unavailable"
    assert result.factors is None


def test_simulated_is_capped_low() -> None:
    result = assess(factors(2, 2, 2, 2, 2, 2), method="simulated", dataset_ids=IDS)
    assert result.level == "low"
    assert result.reason.startswith("Simplified scenario.")


def test_single_source_agreement_one_others_two_is_high() -> None:
    assert assess(factors(2, 2, 2, 2, 2, 1), method="observed", dataset_ids=IDS).level == "high"


def test_unscored_factors_are_unavailable() -> None:
    assert assess(None, method="observed", dataset_ids=IDS).level == "unavailable"


def test_all_zero_scored_vector_is_low() -> None:
    assert assess(factors(0, 0, 0, 0, 0, 0), method="observed", dataset_ids=IDS).level == "low"


def test_sum_eight_without_zero_is_medium() -> None:
    assert assess(factors(2, 2, 1, 1, 1, 1), method="observed", dataset_ids=IDS).level == "medium"


def test_sum_five_without_zero_is_low() -> None:
    assert assess(factors(1, 1, 1, 1, 1, 0), method="observed", dataset_ids=IDS).level == "low"


# --- guards -----------------------------------------------------------------------


def side(**overrides: object) -> ComparisonSide:
    base: dict[str, object] = {
        "dataset_id": "jrc_gsw",
        "sensor": "landsat",
        "resolution_m": 30.0,
        "year": 1995,
        "method": "derived",
        "boundary_type": "observed_extent",
    }
    base.update(overrides)
    return ComparisonSide(**base)  # type: ignore[arg-type]


def test_like_with_like_passes_guard() -> None:
    assert comparison_guard(side(), side(year=2023)) is None


def test_ftl_vs_observed_extent_is_unavailable() -> None:
    reason = comparison_guard(side(boundary_type="ftl"), side())
    assert reason is not None and "not interchangeable" in reason
    assert (
        assess(
            factors(2, 2, 2, 2, 2, 2), method="observed", dataset_ids=IDS, guard_reason=reason
        ).level
        == "unavailable"
    )


def test_resolution_ratio_above_two_is_unavailable() -> None:
    reason = comparison_guard(side(resolution_m=0.5), side(resolution_m=30.0))
    assert reason is not None and "Resolution mismatch" in reason


def test_resolution_ratio_of_exactly_two_passes() -> None:
    assert comparison_guard(side(resolution_m=10.0), side(resolution_m=20.0)) is None


def test_different_sensors_are_unavailable() -> None:
    reason = comparison_guard(side(sensor="sentinel-2"), side())
    assert reason is not None and "Different sensors" in reason


def test_worldcover_2020_vs_2021_is_unavailable() -> None:
    a = side(
        dataset_id="esa_worldcover",
        sensor="s1+s2",
        resolution_m=10.0,
        year=2020,
        boundary_type=None,
    )
    b = side(
        dataset_id="esa_worldcover",
        sensor="s1+s2",
        resolution_m=10.0,
        year=2021,
        boundary_type=None,
    )
    reason = comparison_guard(a, b)
    assert reason is not None and "different algorithms" in reason


@pytest.mark.parametrize("year", [2025, 2030])
def test_ghsl_projection_epochs_are_unavailable(year: int) -> None:
    a = side(
        dataset_id="ghsl_built_s_r2023a",
        sensor="ghsl",
        resolution_m=100.0,
        year=2000,
        boundary_type=None,
    )
    b = side(
        dataset_id="ghsl_built_s_r2023a",
        sensor="ghsl",
        resolution_m=100.0,
        year=year,
        boundary_type=None,
    )
    reason = comparison_guard(a, b)
    assert reason is not None and "projection" in reason


# --- factor scorers ---------------------------------------------------------------


def test_source_quality() -> None:
    assert score_source_quality("instrument") == 2
    assert score_source_quality("modelled") == 1
    assert score_source_quality("prototype") == 0
    assert score_source_quality("unknown") == 0


@pytest.mark.parametrize(
    ("claim", "res", "expected"),
    [
        ("land_cover_point", 10, 2),
        ("land_cover_point", 30, 1),
        ("land_cover_point", 100, 0),
        ("built_up_area", 10, 2),
        ("built_up_area", 100, 1),
        ("built_up_area", 1000, 0),
    ],
)
def test_spatial_resolution(claim: str, res: float, expected: int) -> None:
    assert score_spatial_resolution(claim, res) == expected  # type: ignore[arg-type]


def test_lake_area_resolution_uses_pixel_fraction() -> None:
    # One 30 m pixel is 900 m^2; a 45,000 m^2 lake makes that exactly 2%.
    assert score_spatial_resolution("lake_area", pixel_area_fraction=900 / 45_000) == 2
    assert score_spatial_resolution("lake_area", pixel_area_fraction=0.05) == 1
    assert score_spatial_resolution("lake_area", pixel_area_fraction=0.5) == 0
    assert score_spatial_resolution("lake_area", vector_same_boundary_type=True) == 2
    with pytest.raises(ValueError):
        score_spatial_resolution("lake_area")


def test_temporal_coverage() -> None:
    good = EpochEvidence(in_season_window=True, scene_count=4)
    composite = EpochEvidence(in_season_window=True, scene_count=1, multi_year_composite=True)
    thin = EpochEvidence(in_season_window=True, scene_count=2)
    off = EpochEvidence(in_season_window=False, scene_count=10)
    assert score_temporal_coverage([good, composite]) == 2
    assert score_temporal_coverage([good, thin]) == 1
    assert score_temporal_coverage([good, off]) == 0


def test_observation_quality() -> None:
    assert score_observation_quality(0.05, qa_accepted=True) == 2
    assert score_observation_quality(0.05, qa_accepted=True, gap_filled=True) == 1
    assert score_observation_quality(0.2, qa_accepted=True) == 1
    assert score_observation_quality(0.31, qa_accepted=True) == 0
    assert score_observation_quality(None, qa_accepted=True) == 0
    assert score_observation_quality(0.01, qa_accepted=False) == 0


def test_observation_count() -> None:
    assert score_observation_count(0) is None
    assert score_observation_count(1) == 0
    assert score_observation_count(4) == 1
    assert score_observation_count(5) == 2


def test_area_agreement_tolerance_constant() -> None:
    assert AGREEMENT_AREA_TOLERANCE == 0.15
    assert score_area_agreement([100.0]) == 1
    assert score_area_agreement([100.0, 85.0]) == 2  # exactly 15%
    assert score_area_agreement([100.0, 84.0]) == 0


def test_class_agreement() -> None:
    assert score_class_agreement(["water"]) == 1
    assert score_class_agreement(["water", "water"]) == 2
    assert score_class_agreement(["water", "built"]) == 0

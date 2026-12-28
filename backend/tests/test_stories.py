from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import REPO_ROOT
from app.services.registry import Registry
from app.services.stories import (
    STORIES_DIR,
    FigureUnavailableError,
    LakeChangeFigure,
    LakeNoChangeFigure,
    StoryFile,
    _Context,
    check_story,
    format_area,
    load_stories,
    resolve_figure,
)
from tests.conftest import NoFeatures
from tests.test_lakes_service import write_lake_stats

SHIPPED = REPO_ROOT / "data" / STORIES_DIR / "hyderabad"


def _story(**overrides: Any) -> dict[str, Any]:
    sentence = {"text": "Excavated in 1562.", "cite": ["web"]}
    story: dict[str, Any] = {
        "id": "s",
        "city_id": "hyderabad",
        "title": "T",
        "dek": "D",
        "published": "2026-12-19",
        "chapters": [
            {
                "id": "c",
                "title": "C",
                "camera": {"center": [78.47, 17.42], "zoom": 12},
                "sentences": [sentence],
            }
        ],
        "references": [
            {
                "id": "web",
                "kind": "web",
                "title": "Page",
                "publisher": "Publisher",
                "url": "https://example.org",
                "accessed": "2026-12-19",
            }
        ],
    }
    story.update(overrides)
    return story


def _with_sentence(sentence: dict[str, Any], references: list[dict[str, Any]] | None = None):
    base = _story()
    base["chapters"][0]["sentences"] = [sentence]
    if references is not None:
        base["references"] = references
    return base


LAKES_REF = {"id": "lakes", "kind": "dataset", "dataset": "dejaview_lake_epochs"}
LAKE_FIGURE = {"kind": "lake_area", "lake": "r2833155", "epoch": "c1990"}


def test_valid_story_parses() -> None:
    assert StoryFile.model_validate(_story()).chapters[0].sentences[0].cite == ["web"]


def test_sentence_without_a_citation_is_rejected() -> None:
    with pytest.raises(ValidationError, match="cite"):
        StoryFile.model_validate(_with_sentence({"text": "An uncited claim.", "cite": []}))
    with pytest.raises(ValidationError, match="cite"):
        StoryFile.model_validate(_with_sentence({"text": "An uncited claim."}))


def test_citation_must_resolve_to_a_reference() -> None:
    with pytest.raises(ValidationError, match="unknown references"):
        StoryFile.model_validate(_with_sentence({"text": "Claim.", "cite": ["web", "nowhere"]}))


def test_every_reference_is_cited() -> None:
    story = _story()
    story["references"].append(LAKES_REF)
    with pytest.raises(ValidationError, match="never cited"):
        StoryFile.model_validate(story)


def test_figure_must_cite_its_dataset() -> None:
    sentence = {"text": "Water: {a}.", "cite": ["web"], "figures": {"a": LAKE_FIGURE}}
    with pytest.raises(ValidationError, match="does not cite"):
        StoryFile.model_validate(_with_sentence(sentence, [*_story()["references"], LAKES_REF]))
    sentence["cite"] = ["lakes"]
    StoryFile.model_validate(_with_sentence(sentence, [LAKES_REF]))


def test_placeholders_and_figures_must_match() -> None:
    typed = {"text": "Water: {a} and {b}.", "cite": ["lakes"], "figures": {"a": LAKE_FIGURE}}
    with pytest.raises(ValidationError, match="placeholders"):
        StoryFile.model_validate(_with_sentence(typed, [LAKES_REF]))


def test_web_reference_needs_url_and_access_date() -> None:
    story = _story()
    del story["references"][0]["accessed"]
    with pytest.raises(ValidationError, match="web reference"):
        StoryFile.model_validate(story)


def test_check_story_rejects_unknown_datasets_and_non_story_layers(data_dir: Path) -> None:
    registry = Registry.load(data_dir)
    sentence = {"text": "Claim.", "cite": ["ghost"]}
    story = _with_sentence(sentence, [{"id": "ghost", "kind": "dataset", "dataset": "no_such"}])
    story["chapters"][0]["layers"] = ["road-hierarchy", "missing-layer"]
    problems = check_story(StoryFile.model_validate(story), registry)
    assert any("unknown dataset no_such" in p for p in problems)
    assert any("road-hierarchy is not shown in stories" in p for p in problems)
    assert any("unknown layer missing-layer" in p for p in problems)


@pytest.mark.parametrize(
    ("m2", "unit", "signed", "expected"),
    [
        (4_760_100, "ha", False, "476 ha"),
        (65_000, "ha", False, "6.5 ha"),
        (-390_000, "ha", True, "\u221239 ha"),
        (12_345_000, "ha", True, "+1,234 ha"),
        (0, "ha", True, "±0.0 ha"),
        (115_313_501, "km2", False, "115.3 km²"),
    ],
)
def test_format_area(m2: float, unit: str, signed: bool, expected: str) -> None:
    assert format_area(m2, unit, signed) == expected  # type: ignore[arg-type]


def test_lake_change_is_published_only_beyond_the_uncertainty(data_dir: Path) -> None:
    write_lake_stats(data_dir)
    ctx = _Context(Registry.load(data_dir), NoFeatures(), "hyderabad")

    def figures(to: str):
        pair = {"lake": "w1", "from": "c1990", "to": to}
        return (
            LakeChangeFigure.model_validate({"kind": "lake_change", **pair}),
            LakeNoChangeFigure.model_validate({"kind": "lake_no_change", **pair}),
        )

    # 4000 -> 3000 px with 150 + 150 px of shoreline: a real change.
    change, no_change = figures("c2023")
    assert resolve_figure(ctx, change) == "\u221290 ha"
    with pytest.raises(FigureUnavailableError, match="beyond the shoreline uncertainty"):
        resolve_figure(ctx, no_change)

    # 4000 -> 3800 px: inside the 300 px uncertainty.
    write_lake_stats(data_dir, c2005_water=3800)
    ctx = _Context(Registry.load(data_dir), NoFeatures(), "hyderabad")
    change, no_change = figures("c2005")
    with pytest.raises(FigureUnavailableError, match="no change is claimed"):
        resolve_figure(ctx, change)
    assert resolve_figure(ctx, no_change) == "27 ha"


def test_shipped_stories_are_valid() -> None:
    registry = Registry.load(REPO_ROOT / "data")
    loaded = load_stories(registry, "hyderabad")
    assert loaded.errors == ()
    assert {s.id for s in loaded.stories} == {p.stem for p in SHIPPED.glob("*.yaml")}
    for story in loaded.stories:
        for chapter in story.chapters:
            assert all(s.cite for s in chapter.sentences)


def test_invalid_story_is_not_served(data_dir: Path, client: TestClient) -> None:
    folder = data_dir / STORIES_DIR / "hyderabad"
    folder.mkdir(parents=True)
    (folder / "bad.yaml").write_text(
        "id: bad\ncity_id: hyderabad\ntitle: T\ndek: D\npublished: 2026-12-19\n"
        "chapters:\n  - id: c\n    title: C\n    camera: {center: [78, 17], zoom: 10}\n"
        "    sentences:\n      - text: An uncited claim.\n        cite: []\n"
        "references: []\n",
        encoding="utf-8",
    )
    assert client.get("/api/cities/hyderabad/stories").json()["page"]["total"] == 0
    assert client.get("/api/cities/hyderabad/stories/bad").status_code == 404


def test_stories_without_built_data_explain_each_gap(data_dir: Path, client: TestClient) -> None:
    shutil.copytree(SHIPPED, data_dir / STORIES_DIR / "hyderabad")
    listing = client.get("/api/cities/hyderabad/stories").json()
    assert listing["page"]["total"] == len(list(SHIPPED.glob("*.yaml")))
    by_title = sorted(listing["items"], key=lambda item: item["title"])
    assert listing["items"] == sorted(by_title, key=lambda i: i["published"], reverse=True)

    body = client.get("/api/cities/hyderabad/stories/hussain-sagar").json()
    sentences = [s for c in body["chapters"] for s in c["sentences"]]
    assert all(s["citations"] for s in sentences)
    unavailable = [s for s in sentences if not s["available"]]
    assert unavailable
    assert all(s["text"] is None and "just lakes" in s["unavailable_reason"] for s in unavailable)
    assert sentences[0]["available"] and sentences[0]["text"].startswith("Hussain Sagar was")

    observed = next(c for c in body["chapters"] if c["id"] == "observed")
    assert observed["raster"] is None and observed["raster_unavailable_reason"]

    refs = {r["id"]: r for r in body["references"]}
    assert refs["lake-epochs"]["dataset_id"] == "dejaview_lake_epochs"
    assert refs["hindu-1908"]["url"].startswith("https://www.thehindu.com/")
    assert [p["source_id"] for p in body["provenance"]] == ["dejaview_lake_epochs"]


def test_unknown_story_and_city(client: TestClient) -> None:
    assert client.get("/api/cities/hyderabad/stories/nope").status_code == 404
    assert client.get("/api/cities/atlantis/stories").status_code == 404

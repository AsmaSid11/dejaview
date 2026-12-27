import json
from pathlib import Path

import pytest

from scripts.tiles.build_basemap import osm_ref, write_boundary, write_gazetteer


@pytest.mark.parametrize(
    ("unique_id", "expected"),
    [
        ("a15737071", "r7868535"),
        ("a200", "w100"),
        ("n42", "n42"),
        ("w7", "w7"),
        ("", ""),
    ],
)
def test_osm_ref_maps_osmium_area_ids(unique_id: str, expected: str) -> None:
    assert osm_ref(unique_id) == expected


def _square(x: float, y: float, d: float = 0.01) -> dict:
    return {
        "type": "Polygon",
        "coordinates": [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]],
    }


def _seq(path: Path, features: list[dict]) -> Path:
    path.write_text("".join("\x1e" + json.dumps(f) + "\n" for f in features), encoding="utf-8")
    return path


def test_write_boundary_picks_the_relation_area(tmp_path: Path) -> None:
    seq = _seq(
        tmp_path / "b.geojsonseq",
        [
            {
                "type": "Feature",
                "id": "a31",
                "properties": {"name": "Ward"},
                "geometry": _square(78.4, 17.4),
            },
            {
                "type": "Feature",
                "id": "a15737071",
                "properties": {"name": "Hyderabad", "admin_level": "8"},
                "geometry": _square(78.3, 17.3, 0.3),
            },
        ],
    )
    out = tmp_path / "boundary.geojson"
    write_boundary(seq, 7868535, out, "2026-12-18")
    feature = json.loads(out.read_text(encoding="utf-8"))["features"][0]
    assert feature["properties"]["name"] == "Hyderabad"
    assert feature["properties"]["osm_id"] == "r7868535"
    assert feature["properties"]["snapshot_date"] == "2026-12-18"


def test_write_boundary_fails_loudly_when_missing(tmp_path: Path) -> None:
    seq = _seq(tmp_path / "b.geojsonseq", [])
    with pytest.raises(SystemExit):
        write_boundary(seq, 1, tmp_path / "out.geojson", None)


def test_gazetteer_keeps_named_places_inside_bbox(tmp_path: Path) -> None:
    seq = _seq(
        tmp_path / "g.geojsonseq",
        [
            {
                "type": "Feature",
                "id": "a200",
                "properties": {"name": "Hussain Sagar", "natural": "water"},
                "geometry": _square(78.47, 17.42),
            },
            {
                "type": "Feature",
                "id": "n5",
                "properties": {"name": "Far away", "place": "town"},
                "geometry": {"type": "Point", "coordinates": [80.0, 13.0]},
            },
            {
                "type": "Feature",
                "id": "n6",
                "properties": {"place": "suburb"},
                "geometry": {"type": "Point", "coordinates": [78.4, 17.4]},
            },
        ],
    )
    out = tmp_path / "gaz.json"
    count = write_gazetteer(seq, (78.18, 17.18, 78.72, 17.68), out)
    items = json.loads(out.read_text(encoding="utf-8"))["items"]
    assert count == 1
    assert items[0]["name"] == "Hussain Sagar"
    assert items[0]["osm_id"] == "w100"
    assert items[0]["kind"] == "natural=water"

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from scripts.lib.run_manifest import FileRecord, RunManifest, sha256_file


def test_sha256_streams_known_content(tmp_path: Path) -> None:
    path = tmp_path / "a.bin"
    path.write_bytes(b"dejaview" * 500_000)  # ~4 MB, more than one read chunk
    assert sha256_file(path) == hashlib.sha256(b"dejaview" * 500_000).hexdigest()


def test_file_record_refuses_missing(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        FileRecord.from_path(tmp_path / "nope", "input")


def test_run_manifest_shape(tmp_path: Path) -> None:
    src = tmp_path / "in.pbf"
    out = tmp_path / "out.pmtiles"
    src.write_bytes(b"input")
    out.write_bytes(b"output!")
    run = RunManifest(
        pipeline="osm-basemap",
        command=["just", "tiles-basemap"],
        parameters={"bbox": [78.18, 17.18, 78.72, 17.68]},
        tools={"osmium": "1.16.0"},
        attribution=["© OpenStreetMap contributors"],
    )
    run.add_input(src, source_id="osm_geofabrik_southern_zone", snapshot_date="2026-12-18")
    run.add_output(out)
    path = run.write(runs_dir=tmp_path / "runs")

    data = json.loads(path.read_text(encoding="utf-8"))
    assert path.name == f"{data['run_id']}.json"
    assert data["status"] == "succeeded"
    assert data["pipeline"] == "osm-basemap"
    assert data["inputs"][0]["sha256"] == hashlib.sha256(b"input").hexdigest()
    assert data["inputs"][0]["bytes"] == 5
    assert data["inputs"][0]["snapshot_date"] == "2026-12-18"
    assert data["outputs"][0]["bytes"] == 7
    assert data["software"]["tools"] == {"osmium": "1.16.0"}
    assert data["attribution"] == ["© OpenStreetMap contributors"]
    assert data["finished_at"] is not None

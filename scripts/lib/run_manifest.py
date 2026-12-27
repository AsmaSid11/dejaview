"""Per-run metadata manifests written to data/runs/ (tracked).

Every pipeline records: command, parameters, software versions, git commit,
SHA-256 and size of each input and output, and the attribution it must carry.
"""

from __future__ import annotations

import hashlib
import json
import platform
import subprocess
import sys
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
RUNS_DIR = REPO_ROOT / "data" / "runs"
SCHEMA_VERSION = 1
_CHUNK = 1024 * 1024


def sha256_file(path: Path) -> str:
    """Stream the file so large archives are not held in memory."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(_CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def git_commit(cwd: Path = REPO_ROOT) -> str | None:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=cwd, capture_output=True, text=True, check=True
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    return out.stdout.strip() or None


def _relative(path: Path) -> str:
    try:
        return path.resolve().relative_to(REPO_ROOT).as_posix()
    except ValueError:
        return path.as_posix()


@dataclass
class FileRecord:
    path: str
    sha256: str
    bytes: int
    role: str
    source_id: str | None = None
    url: str | None = None
    snapshot_date: str | None = None

    @classmethod
    def from_path(
        cls,
        path: Path,
        role: str,
        *,
        source_id: str | None = None,
        url: str | None = None,
        snapshot_date: str | None = None,
    ) -> FileRecord:
        if not path.is_file():
            raise FileNotFoundError(f"Cannot record missing file {path}")
        return cls(
            path=_relative(path),
            sha256=sha256_file(path),
            bytes=path.stat().st_size,
            role=role,
            source_id=source_id,
            url=url,
            snapshot_date=snapshot_date,
        )


@dataclass
class RunManifest:
    pipeline: str
    command: list[str]
    parameters: dict[str, Any] = field(default_factory=dict)
    tools: dict[str, str] = field(default_factory=dict)
    attribution: list[str] = field(default_factory=list)
    inputs: list[FileRecord] = field(default_factory=list)
    outputs: list[FileRecord] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    produces: list[dict[str, Any]] = field(default_factory=list)
    """Derived datasets this run built, e.g. {"dataset_id": ..., "date_range": {...}}."""
    started_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    finished_at: datetime | None = None
    status: str = "running"

    def add_input(self, path: Path, **kwargs: Any) -> FileRecord:
        record = FileRecord.from_path(path, "input", **kwargs)
        self.inputs.append(record)
        return record

    def add_output(self, path: Path, **kwargs: Any) -> FileRecord:
        record = FileRecord.from_path(path, "output", **kwargs)
        self.outputs.append(record)
        return record

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": SCHEMA_VERSION,
            "run_id": self.run_id,
            "pipeline": self.pipeline,
            "status": self.status,
            "started_at": self.started_at.isoformat(),
            "finished_at": self.finished_at.isoformat() if self.finished_at else None,
            "git_commit": git_commit(),
            "command": [_relative(Path(a)) if Path(a).is_absolute() else a for a in self.command],
            "parameters": self.parameters,
            "software": {
                "python": sys.version.split()[0],
                "platform": platform.platform(),
                "tools": self.tools,
            },
            "inputs": [vars(r) for r in self.inputs],
            "outputs": [vars(r) for r in self.outputs],
            "produces": self.produces,
            "attribution": self.attribution,
            "notes": self.notes,
        }

    @property
    def run_id(self) -> str:
        return f"{self.started_at.strftime('%Y%m%dT%H%M%SZ')}-{self.pipeline}"

    def write(self, runs_dir: Path = RUNS_DIR, status: str = "succeeded") -> Path:
        self.status = status
        self.finished_at = datetime.now(UTC)
        runs_dir.mkdir(parents=True, exist_ok=True)
        path = runs_dir / f"{self.run_id}.json"
        path.write_text(json.dumps(self.to_dict(), indent=2) + "\n", encoding="utf-8")
        return path

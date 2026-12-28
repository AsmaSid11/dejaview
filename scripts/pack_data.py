"""Pack the built map data that a server needs into one archive.

uv run --project backend python scripts/pack_data.py

Only the files the API and the map read are included, not downloads or build steps. The
archive and its SHA-256 go into a GitHub release, from which the Dockerfile fetches them.
"""

from __future__ import annotations

import hashlib
import tarfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
DATA = REPO_ROOT / "data"
OUT = DATA / "release" / "dejaview-data.tar.gz"
PATTERNS = (
    "tiles/**/*",
    "processed/change/*.tif",
    "processed/lakes/*.tif",
    "processed/lakes/*-lake-epochs.json",
    "processed/network/*-drive.npz",
    "processed/network/*-network.json",
    "processed/rasters/*.tif",
    "processed/systems/*.tif",
    "processed/systems/*.json",
)
NOTICE = """DejaView map data for Hyderabad, built by the recipes in the DejaView repository.

Contains information from OpenStreetMap (c) OpenStreetMap contributors, made available under
the Open Database License 1.0: https://opendatacommons.org/licenses/odbl/1-0/
Files derived from it (basemap, boundary, gazetteer, lakes, roads) are offered under the same
licence. Every other dataset keeps its own licence and credit, listed in data/manifest.yaml.
Fonts in tiles/fonts are Noto Sans, SIL Open Font License 1.1: https://openfontlicense.org/
"""


def main() -> None:
    files = sorted({p for pattern in PATTERNS for p in DATA.glob(pattern) if p.is_file()})
    if not files:
        raise SystemExit("No built data found. Build the maps first; see SETUP.md.")
    OUT.parent.mkdir(exist_ok=True)
    notice = OUT.parent / "DATA-LICENCE.txt"
    notice.write_text(NOTICE, encoding="utf-8", newline="\n")
    with tarfile.open(OUT, "w:gz", compresslevel=6) as tar:
        tar.add(notice, notice.name)
        for path in files:
            tar.add(path, path.relative_to(DATA).as_posix())
    with OUT.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    print(f"{len(files)} files, {OUT.stat().st_size / 1e6:.0f} MB -> {OUT}")
    print(f"sha256 {digest}")


if __name__ == "__main__":
    main()

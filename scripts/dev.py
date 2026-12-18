"""Run the API and the Vite dev server together; Ctrl+C stops both."""

from __future__ import annotations

import shutil
import subprocess
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def _exe(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise SystemExit(f"'{name}' is not on PATH. See README.md.")
    return found


def main() -> int:
    procs = [
        subprocess.Popen(
            [_exe("uv"), "run", "uvicorn", "app.main:app", "--reload", "--port", "8000"],
            cwd=REPO_ROOT / "backend",
        ),
        subprocess.Popen([_exe("pnpm"), "--filter", "frontend", "dev"], cwd=REPO_ROOT),
    ]
    print("API http://localhost:8000/docs   Web http://localhost:5173")
    try:
        while all(p.poll() is None for p in procs):
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
    return max((p.returncode or 0) for p in procs)


if __name__ == "__main__":
    sys.exit(main())

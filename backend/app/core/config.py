from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]


def _resolve_data_dir() -> Path:
    raw = os.getenv("DEJAVIEW_DATA_DIR")
    if not raw:
        return REPO_ROOT / "data"
    path = Path(raw)
    if not path.is_absolute():
        path = (REPO_ROOT / "backend" / path).resolve()
    return path


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=_resolve_data_dir)
    database_url: str = field(
        default_factory=lambda: os.getenv(
            "DATABASE_URL",
            "postgresql+psycopg://dejaview:dejaview@localhost:5433/dejaview",
        )
    )
    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip()
            for o in os.getenv("DEJAVIEW_CORS_ORIGINS", "http://localhost:5173").split(",")
            if o.strip()
        )
    )

    @property
    def tiles_dir(self) -> Path:
        return self.data_dir / "tiles"

    @property
    def processed_dir(self) -> Path:
        return self.data_dir / "processed"


@lru_cache
def get_settings() -> Settings:
    return Settings()

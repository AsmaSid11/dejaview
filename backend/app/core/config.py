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


def _database_url() -> str:
    """Hosts hand out postgres:// or postgresql:// addresses; SQLAlchemy needs the driver named."""
    url = os.getenv(
        "DATABASE_URL", "postgresql+psycopg://dejaview:dejaview@localhost:5433/dejaview"
    )
    scheme, sep, rest = url.strip().partition("://")
    return f"postgresql+psycopg{sep}{rest}" if scheme in ("postgres", "postgresql") else url.strip()


def _web_dir() -> Path | None:
    raw = os.getenv("DEJAVIEW_WEB_DIR")
    return Path(raw) if raw else None


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=_resolve_data_dir)
    database_url: str = field(default_factory=_database_url)
    database_connect_timeout_s: int = field(
        default_factory=lambda: int(os.getenv("DEJAVIEW_DB_TIMEOUT_S", "2"))
    )
    api_concurrency: int = field(
        default_factory=lambda: int(os.getenv("DEJAVIEW_API_CONCURRENCY", "0"))
    )
    """How many API requests run at once; 0 sets no limit."""
    preload_roads: bool = field(
        default_factory=lambda: os.getenv("DEJAVIEW_PRELOAD_ROADS", "0") == "1"
    )
    """Load the road network before answering, instead of at the first drive."""
    web_dir: Path | None = field(default_factory=_web_dir)
    """The built frontend, when one server delivers both it and the API."""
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

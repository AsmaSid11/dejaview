"""Optional PostGIS connection. The API starts and serves YAML routes without it."""

from __future__ import annotations

from functools import lru_cache

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings


@lru_cache
def get_engine() -> Engine:
    return create_engine(
        get_settings().database_url,
        pool_pre_ping=True,
        connect_args={"connect_timeout": 2},
    )


def check_database() -> tuple[bool, str | None]:
    try:
        with get_engine().connect() as conn:
            version = conn.execute(text("SELECT postgis_lib_version()")).scalar_one()
        return True, f"PostGIS {version}"
    except SQLAlchemyError as exc:
        return False, type(exc).__name__ + ": " + str(exc.__cause__ or exc).splitlines()[0]

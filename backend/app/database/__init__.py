"""Optional PostGIS connection. The API starts and serves YAML routes without it."""

from __future__ import annotations

import time
from collections.abc import Iterator
from contextlib import contextmanager
from functools import lru_cache

from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from app.core.config import get_settings

RETRY_AFTER_S = 30.0
"""After a failed connection, how long requests skip the database instead of waiting for
the connection timeout again."""

_down_until = 0.0


class DatabaseDownError(SQLAlchemyError):
    """The last connection attempt failed less than RETRY_AFTER_S ago."""


@lru_cache
def get_engine() -> Engine:
    return create_engine(
        get_settings().database_url,
        pool_pre_ping=True,
        connect_args={"connect_timeout": get_settings().database_connect_timeout_s},
    )


@contextmanager
def connect(*, force: bool = False) -> Iterator[Connection]:
    """A connection for one request. Fails at once while the database is known to be down;
    ``force`` tries anyway. Any success clears the mark."""
    global _down_until
    if not force and time.monotonic() < _down_until:
        raise DatabaseDownError("PostGIS did not answer a moment ago; not retried yet.")
    try:
        conn = get_engine().connect()
    except OperationalError:
        _down_until = time.monotonic() + RETRY_AFTER_S
        raise
    _down_until = 0.0
    with conn:
        yield conn


def check_database() -> tuple[bool, str | None]:
    """Always tries the database, so /api/health notices at once when it comes back."""
    try:
        with connect(force=True) as conn:
            version = conn.execute(text("SELECT postgis_lib_version()")).scalar_one()
        return True, f"PostGIS {version}"
    except SQLAlchemyError as exc:
        return False, type(exc).__name__ + ": " + str(exc.__cause__ or exc).splitlines()[0]

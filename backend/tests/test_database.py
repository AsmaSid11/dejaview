from __future__ import annotations

from contextlib import nullcontext

import pytest
from sqlalchemy import inspect
from sqlalchemy.exc import OperationalError

import app.database as database
from app.database import DatabaseDownError, check_database, connect, get_engine

DB_OK, DB_DETAIL = check_database()


def test_check_database_reports_without_raising() -> None:
    ok, detail = check_database()
    assert isinstance(ok, bool)
    assert detail


class FakeEngine:
    def __init__(self) -> None:
        self.up = False
        self.attempts = 0

    def connect(self):
        self.attempts += 1
        if not self.up:
            raise OperationalError("connect", {}, Exception("timeout expired"))
        return nullcontext()


def test_requests_skip_a_database_that_just_failed(monkeypatch: pytest.MonkeyPatch) -> None:
    engine = FakeEngine()
    now = [1000.0]
    monkeypatch.setattr(database, "get_engine", lambda: engine)
    monkeypatch.setattr(database, "_down_until", 0.0)
    monkeypatch.setattr(database.time, "monotonic", lambda: now[0])

    with pytest.raises(OperationalError), connect():
        pass
    with pytest.raises(DatabaseDownError), connect():
        pass
    assert engine.attempts == 1

    now[0] += database.RETRY_AFTER_S
    with pytest.raises(OperationalError), connect():
        pass
    assert engine.attempts == 2

    # A forced attempt (the health check) that succeeds lets requests through again.
    engine.up = True
    with connect(force=True):
        pass
    with connect():
        pass
    assert engine.attempts == 4


@pytest.mark.db
@pytest.mark.skipif(not DB_OK, reason=f"PostGIS unreachable: {DB_DETAIL}")
def test_migrated_tables_exist() -> None:
    tables = set(inspect(get_engine()).get_table_names())
    assert {"cities", "datasets"} <= tables, "run `just db-migrate`"

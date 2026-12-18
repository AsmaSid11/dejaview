from __future__ import annotations

import pytest
from sqlalchemy import inspect

from app.database import check_database, get_engine

DB_OK, DB_DETAIL = check_database()


def test_check_database_reports_without_raising() -> None:
    ok, detail = check_database()
    assert isinstance(ok, bool)
    assert detail


@pytest.mark.db
@pytest.mark.skipif(not DB_OK, reason=f"PostGIS unreachable: {DB_DETAIL}")
def test_migrated_tables_exist() -> None:
    tables = set(inspect(get_engine()).get_table_names())
    assert {"cities", "datasets"} <= tables, "run `just db-migrate`"

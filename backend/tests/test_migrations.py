"""Alembic: v0.3 migration upgrades, rolls back to v0.2 cleanly, and upgrades again.

Uses a throw-away database (needs a PostgreSQL user allowed to CREATE DATABASE;
skipped otherwise)."""

import os
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import make_url

from app.core.config import get_settings

BACKEND = Path(__file__).resolve().parents[1]
V02_TABLES = {"zones", "riders", "risk_grid", "hazard_reports", "shift_logs", "safety_alerts"}
V03_TABLES = {
    "rider_credentials",
    "safety_sessions",
    "safety_checkins",
    "trusted_contacts",
    "notification_events",
    "detection_events",
    "voice_warning_events",
    "safety_audit_events",
}


@pytest.fixture()
def scratch_db():
    url = make_url(get_settings().database_url)
    name = f"nr_migr_{uuid.uuid4().hex[:8]}"
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as conn:
            conn.execute(text(f'CREATE DATABASE "{name}"'))
    except Exception as exc:  # noqa: BLE001
        pytest.skip(f"cannot create a scratch database: {exc}")
    yield url.set(database=name)
    with admin.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
    admin.dispose()


def alembic(db_url, *args):
    env = {**os.environ, "DATABASE_URL": db_url.render_as_string(hide_password=False)}
    subprocess.run(
        [sys.executable, "-m", "alembic", *args], cwd=BACKEND, env=env, check=True, capture_output=True
    )


def tables(db_url) -> set[str]:
    eng = create_engine(db_url)
    try:
        return set(inspect(eng).get_table_names())
    finally:
        eng.dispose()


def test_upgrade_downgrade_upgrade(scratch_db):
    alembic(scratch_db, "upgrade", "f8a7cc9d30ac")  # v0.2 schema
    eng = create_engine(scratch_db)
    with eng.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO zones (id, name, city, lat, lon, elevation_m, is_hill) "
                "VALUES ('z', 'Z', 'Noida', 28.6, 77.3, 200, false)"
            )
        )
    alembic(scratch_db, "upgrade", "head")
    assert tables(scratch_db) >= V02_TABLES | V03_TABLES
    alembic(scratch_db, "downgrade", "f8a7cc9d30ac")
    after = tables(scratch_db)
    assert after >= V02_TABLES and not (V03_TABLES & after)
    with eng.connect() as conn:  # v0.2 data survives the rollback
        assert conn.execute(text("SELECT count(*) FROM zones")).scalar() == 1
    eng.dispose()
    alembic(scratch_db, "upgrade", "head")
    assert tables(scratch_db) >= V03_TABLES


def test_duplicate_phones_are_resolved_and_restored(scratch_db):
    alembic(scratch_db, "upgrade", "c8f1a2b3d4e5")
    eng = create_engine(scratch_db)
    insert = text(
        "INSERT INTO riders (id, display_name, phone, pin_hash, language, riding_speed_kmh, "
        "created_at, updated_at) "
        "VALUES (:id, :name, :phone, :pin, 'hi', 30, now(), now() - make_interval(days => :age))"
    )
    rows = [  # name, phone, pin, days since the last update
        ("newest", "+919876500001", None, 0),
        ("with-pin", "+919876500001", "scrypt$x$y", 5),
        ("old", "+919876500001", None, 9),
        ("alone", "+919876500002", None, 3),
        ("none-a", None, None, 1),
        ("none-b", None, None, 1),
    ]
    with eng.begin() as conn:
        for name, phone, pin, age in rows:
            conn.execute(insert, {"id": uuid.uuid4(), "name": name, "phone": phone, "pin": pin, "age": age})

    def phones() -> dict:
        with eng.connect() as conn:
            return dict(conn.execute(text("SELECT display_name, phone FROM riders")).all())

    before = phones()
    alembic(scratch_db, "upgrade", "head")
    assert phones() == {**before, "newest": None, "old": None}  # the rider who can sign in keeps it
    alembic(scratch_db, "downgrade", "c8f1a2b3d4e5")
    assert phones() == before
    eng.dispose()


def test_models_match_the_migrations(scratch_db):
    alembic(scratch_db, "upgrade", "head")
    eng = create_engine(scratch_db)
    try:
        with eng.connect() as conn:
            indexes = {i["name"]: i["unique"] for i in inspect(conn).get_indexes("riders")}
            columns = {c["name"] for c in inspect(conn).get_columns("rider_credentials")}
    finally:
        eng.dispose()
    assert indexes["uq_riders_phone"] is True and "last_used_at" in columns

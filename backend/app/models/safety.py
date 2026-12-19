"""Safety sessions, periodic check-ins and the safety audit trail (v0.3)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, DateTime, Float, ForeignKey, Index, String, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin

OPEN_SESSION_STATUSES = ("active", "paused", "on_break", "escalated")
OPEN_CHECKIN_STATUSES = ("scheduled", "prompted", "reminded")


class SafetySession(TimestampMixin, Base):
    """A monitored working period. All scheduling state lives here, so a restart loses nothing."""

    __tablename__ = "safety_sessions"
    __table_args__ = (
        # At most one open session per rider.
        Index(
            "uq_safety_sessions_one_open_per_rider",
            "rider_id",
            unique=True,
            postgresql_where=text("status IN ('active', 'paused', 'on_break', 'escalated')"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    rider_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("riders.id", ondelete="CASCADE"), index=True)
    shift_log_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("shift_logs.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active", index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    paused_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checkin_interval_min: Mapped[float] = mapped_column(Float, nullable=False)
    next_checkin_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Last known location only (no location history is kept).
    last_lat: Mapped[float | None] = mapped_column(Float)
    last_lon: Mapped[float | None] = mapped_column(Float)
    last_accuracy_m: Mapped[float | None] = mapped_column(Float)
    last_location_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    anchor_lat: Mapped[float | None] = mapped_column(Float)
    anchor_lon: Mapped[float | None] = mapped_column(Float)
    last_movement_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Consent given when the session was started.
    consent_location_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consent_notify_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consent_version: Mapped[str] = mapped_column(String(16), nullable=False)


class SafetyCheckin(TimestampMixin, Base):
    """One "are you safe?" confirmation request."""

    __tablename__ = "safety_checkins"
    __table_args__ = (
        UniqueConstraint("session_id", "scheduled_for", name="uq_safety_checkins_session_scheduled"),
        # At most one open (not yet answered or escalated) check-in per session.
        Index(
            "uq_safety_checkins_one_open_per_session",
            "session_id",
            unique=True,
            postgresql_where=text("status IN ('scheduled', 'prompted', 'reminded')"),
        ),
        Index("ix_safety_checkins_status_due", "status", "scheduled_for"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("safety_sessions.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(
        String(16), nullable=False, default="scheduled"
    )  # scheduled | inactivity
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="scheduled")
    scheduled_for: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    prompted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    respond_by: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    response: Mapped[str | None] = mapped_column(String(16))  # confirmed | pause | break | end
    escalated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SafetyAuditEvent(Base):
    """Append-only audit trail for safety events."""

    __tablename__ = "safety_audit_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    rider_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("riders.id", ondelete="CASCADE"), index=True
    )
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("safety_sessions.id", ondelete="CASCADE"), index=True
    )
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    data: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )

"""Background driver for the safety sweep and data-retention cleanup (v0.3).

SAFETY__SCHEDULER=apscheduler  -> an APScheduler job inside this process (local, one instance)
SAFETY__SCHEDULER=external     -> nothing here; EventBridge Scheduler calls POST /internal/safety/sweep
SAFETY__SCHEDULER=off          -> nothing runs (tests)

The sweep reads all state from PostgreSQL, so a restart loses nothing; the job is
only a clock tick.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, update

from app.core.config import Settings
from app.database.connection import get_sessionmaker
from app.integrations.aws.sns import NotificationGateway
from app.models import DetectionEvent, NotificationEvent, SafetyAuditEvent, SafetySession, VoiceWarningEvent
from app.services import checkin_service

logger = logging.getLogger(__name__)


def run_sweep(gateway: NotificationGateway, settings: Settings) -> None:
    try:
        checkin_service.sweep(get_sessionmaker(), gateway, settings)
    except Exception:  # noqa: BLE001 - never kill the scheduler thread
        logger.exception("Safety sweep failed")


def cleanup(settings: Settings, now: datetime | None = None) -> dict[str, int]:
    """Apply the retention policy. Returns rows affected per table."""
    now = now or datetime.now(UTC)
    short = now - timedelta(days=settings.safety.retention_days_events)
    long = now - timedelta(days=settings.safety.retention_days_audit)
    out: dict[str, int] = {}
    with get_sessionmaker()() as db:
        out["detection_events"] = db.execute(
            delete(DetectionEvent).where(DetectionEvent.created_at < short)
        ).rowcount
        out["voice_warning_events"] = db.execute(
            delete(VoiceWarningEvent).where(VoiceWarningEvent.created_at < short)
        ).rowcount
        out["session_locations_cleared"] = db.execute(
            update(SafetySession)
            .where(
                SafetySession.status == "ended",
                SafetySession.ended_at < short,
                SafetySession.last_lat.is_not(None),
            )
            .values(last_lat=None, last_lon=None, anchor_lat=None, anchor_lon=None, last_accuracy_m=None)
        ).rowcount
        out["notification_events"] = db.execute(
            delete(NotificationEvent).where(NotificationEvent.created_at < long)
        ).rowcount
        out["safety_audit_events"] = db.execute(
            delete(SafetyAuditEvent).where(SafetyAuditEvent.created_at < long)
        ).rowcount
        db.commit()
    if any(out.values()):
        logger.info("Retention cleanup: %s", out)
    return out


class SafetyScheduler:
    def __init__(self, gateway: NotificationGateway, settings: Settings) -> None:
        self.gateway = gateway
        self.settings = settings
        self._scheduler = None

    def start(self) -> None:
        if self.settings.safety.scheduler.lower() != "apscheduler":
            logger.info("Safety scheduler: %s (no in-process job)", self.settings.safety.scheduler)
            return
        from apscheduler.schedulers.background import BackgroundScheduler

        sched = BackgroundScheduler(timezone="UTC", job_defaults={"coalesce": True, "max_instances": 1})
        sched.add_job(
            run_sweep,
            "interval",
            seconds=self.settings.safety.sweep_interval_s,
            args=[self.gateway, self.settings],
            id="safety-sweep",
            misfire_grace_time=60,
        )
        sched.add_job(
            cleanup,
            "interval",
            hours=6,
            args=[self.settings],
            id="retention-cleanup",
            misfire_grace_time=3600,
        )
        sched.start()
        self._scheduler = sched
        logger.info("Safety scheduler started: sweep every %d s", self.settings.safety.sweep_interval_s)

    def shutdown(self) -> None:
        if self._scheduler is not None:
            self._scheduler.shutdown(wait=False)
            self._scheduler = None

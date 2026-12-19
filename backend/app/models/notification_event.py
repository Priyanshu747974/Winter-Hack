import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin


class NotificationEvent(TimestampMixin, Base):
    """One notification to one contact, with an honest status.

    queued -> sending -> accepted (provider took it) | retrying -> ... | failed
    `delivered` is only set if the provider confirms delivery (SNS email cannot).
    `dedupe_key` is unique, so the same notification can never be created twice.
    """

    __tablename__ = "notification_events"
    __table_args__ = (Index("ix_notification_events_status_next", "status", "next_attempt_at"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    dedupe_key: Mapped[str] = mapped_column(String(160), nullable=False, unique=True)
    rider_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("riders.id", ondelete="CASCADE"), index=True)
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("safety_sessions.id", ondelete="SET NULL"), index=True
    )
    checkin_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("safety_checkins.id", ondelete="SET NULL")
    )
    contact_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("trusted_contacts.id", ondelete="SET NULL")
    )
    alert_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("safety_alerts.id", ondelete="SET NULL"))
    type: Mapped[str] = mapped_column(
        String(24), nullable=False
    )  # missed_checkin | inactivity | all_clear | ...
    channel: Mapped[str] = mapped_column(String(8), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="queued")
    provider: Mapped[str | None] = mapped_column(String(16))
    provider_message_id: Mapped[str | None] = mapped_column(String(128))
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_error: Mapped[str | None] = mapped_column(String(300))
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

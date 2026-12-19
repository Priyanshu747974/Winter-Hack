import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin


class TrustedContact(TimestampMixin, Base):
    """A person the rider explicitly allowed Night Rider to notify (v0.3, many per rider)."""

    __tablename__ = "trusted_contacts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    rider_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("riders.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    relationship: Mapped[str | None] = mapped_column(String(40))
    channel: Mapped[str] = mapped_column(String(8), nullable=False, default="email")  # email | sms
    destination: Mapped[str] = mapped_column(String(254), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20))
    # unverified | pending_confirmation | verified | failed | expired | not_required
    verification_status: Mapped[str] = mapped_column(String(24), nullable=False, default="unverified")
    sns_subscription_arn: Mapped[str | None] = mapped_column(String(512))
    notify_on: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consent_version: Mapped[str] = mapped_column(String(16), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

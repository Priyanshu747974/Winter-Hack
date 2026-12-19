import uuid
from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class VoiceWarningEvent(Base):
    """A spoken warning given to a rider. Used to avoid repeating it, and for audit."""

    __tablename__ = "voice_warning_events"
    __table_args__ = (
        Index("ix_voice_warning_events_rider_key_time", "rider_id", "warning_key", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    rider_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("riders.id", ondelete="CASCADE"))
    warning_key: Mapped[str] = mapped_column(String(40), nullable=False)
    audio_id: Mapped[str | None] = mapped_column(String(32))
    lat: Mapped[float | None] = mapped_column(Float)
    lon: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

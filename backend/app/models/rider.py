import uuid

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin


class Rider(TimestampMixin, Base):
    """A rider profile. Created anonymously from the app (no login yet)."""

    __tablename__ = "riders"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    display_name: Mapped[str] = mapped_column(String(80), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20))
    pin_hash: Mapped[str | None] = mapped_column(String(255))
    language: Mapped[str] = mapped_column(String(8), nullable=False, default="hi")
    riding_speed_kmh: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    home_zone_id: Mapped[str | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"))

    # Trusted contact for stuck-or-hurt alerts
    trusted_contact_name: Mapped[str | None] = mapped_column(String(80))
    trusted_contact_phone: Mapped[str | None] = mapped_column(String(20))
    trusted_contact_email: Mapped[str | None] = mapped_column(String(254))

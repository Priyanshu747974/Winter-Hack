from datetime import datetime

from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class RiskGrid(Base):
    """One scored hour for one zone. Upserted every time a forecast is scored."""

    __tablename__ = "risk_grid"
    __table_args__ = (UniqueConstraint("zone_id", "valid_hour", name="uq_risk_grid_zone_hour"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    zone_id: Mapped[str] = mapped_column(ForeignKey("zones.id", ondelete="CASCADE"), index=True)
    valid_hour: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)

    # Inputs
    visibility_m: Mapped[float | None] = mapped_column(Float)
    temp_c: Mapped[float | None] = mapped_column(Float)
    wind_kmh: Mapped[float | None] = mapped_column(Float)
    humidity_pct: Mapped[float | None] = mapped_column(Float)
    rain_6h_mm: Mapped[float | None] = mapped_column(Float)
    snowfall_cm: Mapped[float | None] = mapped_column(Float)
    freezing_level_m: Mapped[float | None] = mapped_column(Float)
    pm25: Mapped[float | None] = mapped_column(Float)
    feels_like_riding_c: Mapped[float | None] = mapped_column(Float)

    # Scores
    s_fog: Mapped[int] = mapped_column(Integer, nullable=False)
    s_chill: Mapped[int] = mapped_column(Integer, nullable=False)
    s_ice: Mapped[int] = mapped_column(Integer, nullable=False)
    s_snow: Mapped[int] = mapped_column(Integer, nullable=False)
    s_air: Mapped[int] = mapped_column(Integer, nullable=False)
    ride_risk: Mapped[int] = mapped_column(Integer, nullable=False)
    level: Mapped[str] = mapped_column(String(8), nullable=False)
    dominant: Mapped[str] = mapped_column(String(8), nullable=False)

    computed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

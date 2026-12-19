"""allow shift_logs for any location across India

Revision ID: b7e3f1a2c9d0
Revises: 9c4d1e2f3a4b
Create Date: 2026-12-19 19:26:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b7e3f1a2c9d0"
down_revision: str | None = "9c4d1e2f3a4b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("shift_logs", "zone_id", existing_type=sa.String(), nullable=True)
    op.add_column("shift_logs", sa.Column("lat", sa.Float(), nullable=True))
    op.add_column("shift_logs", sa.Column("lon", sa.Float(), nullable=True))
    op.add_column("shift_logs", sa.Column("location_name", sa.String(length=120), nullable=True))


def downgrade() -> None:
    op.drop_column("shift_logs", "location_name")
    op.drop_column("shift_logs", "lon")
    op.drop_column("shift_logs", "lat")
    op.alter_column("shift_logs", "zone_id", existing_type=sa.String(), nullable=False)

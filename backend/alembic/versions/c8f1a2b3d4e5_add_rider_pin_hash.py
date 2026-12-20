"""add pin_hash to riders for cross-device sign-in

Revision ID: c8f1a2b3d4e5
Revises: b7e3f1a2c9d0
Create Date: 2026-12-20 12:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c8f1a2b3d4e5"
down_revision: str | None = "b7e3f1a2c9d0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("riders", sa.Column("pin_hash", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("riders", "pin_hash")

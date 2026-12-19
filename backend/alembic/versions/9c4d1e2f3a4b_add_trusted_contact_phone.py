"""add phone column to trusted_contacts

Revision ID: 9c4d1e2f3a4b
Revises: cb2e9c358eca
Create Date: 2026-12-19 18:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "9c4d1e2f3a4b"
down_revision: str | None = "cb2e9c358eca"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("trusted_contacts", sa.Column("phone", sa.String(length=20), nullable=True))
    # Backfill SMS rows whose destination already holds a phone number.
    op.execute("UPDATE trusted_contacts SET phone = destination WHERE channel = 'sms' AND phone IS NULL")


def downgrade() -> None:
    op.drop_column("trusted_contacts", "phone")

"""one rider per phone number; remember when a token was last used

Where several riders share a phone number, one keeps it: riders with a PIN first (only
they can sign in with the number), then the most recently updated. The others keep their
account and data but lose the number. It is saved in `rider_phone_conflicts`, so the
downgrade can put every number back.

Revision ID: d2a4b6c8e0f1
Revises: c8f1a2b3d4e5
Create Date: 2026-12-20 17:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d2a4b6c8e0f1"
down_revision: str | None = "c8f1a2b3d4e5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("rider_credentials", sa.Column("last_used_at", sa.DateTime(timezone=True)))

    op.create_table(
        "rider_phone_conflicts",
        sa.Column("rider_id", sa.Uuid(), sa.ForeignKey("riders.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("phone", sa.String(length=20), nullable=False),
    )
    op.execute(
        """
        INSERT INTO rider_phone_conflicts (rider_id, phone)
        SELECT id, phone FROM (
            SELECT id, phone, row_number() OVER (
                PARTITION BY phone
                ORDER BY (pin_hash IS NOT NULL) DESC, updated_at DESC, created_at DESC, id
            ) AS position
            FROM riders WHERE phone IS NOT NULL
        ) ranked
        WHERE position > 1
        """
    )
    op.execute("UPDATE riders SET phone = NULL WHERE id IN (SELECT rider_id FROM rider_phone_conflicts)")
    op.create_index("uq_riders_phone", "riders", ["phone"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_riders_phone", table_name="riders")
    # A rider who entered a new number since then keeps the new one.
    op.execute(
        "UPDATE riders SET phone = c.phone FROM rider_phone_conflicts c "
        "WHERE riders.id = c.rider_id AND riders.phone IS NULL"
    )
    op.drop_table("rider_phone_conflicts")
    op.drop_column("rider_credentials", "last_used_at")

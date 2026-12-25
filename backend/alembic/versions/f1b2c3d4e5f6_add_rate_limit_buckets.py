"""add_rate_limit_buckets

Revision ID: f1b2c3d4e5f6
Revises: e5a83c9d4b21
Create Date: 2026-11-16 11:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "f1b2c3d4e5f6"
down_revision: Union[str, Sequence[str], None] = "e5a83c9d4b21"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create shared rate_limit_buckets table for multi-worker SQL rate limiting."""
    op.create_table(
        "rate_limit_buckets",
        sa.Column("bucket_key", sa.String(length=255), nullable=False),
        sa.Column("request_count", sa.Integer(), nullable=False),
        sa.Column("window_reset_ms", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("bucket_key"),
    )
    with op.batch_alter_table("rate_limit_buckets", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_rate_limit_buckets_window_reset_ms"),
            ["window_reset_ms"],
            unique=False,
        )


def downgrade() -> None:
    """Drop shared rate_limit_buckets table."""
    with op.batch_alter_table("rate_limit_buckets", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_rate_limit_buckets_window_reset_ms"))
    op.drop_table("rate_limit_buckets")

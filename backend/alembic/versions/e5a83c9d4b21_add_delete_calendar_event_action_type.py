"""add delete_calendar_event action type

Revision ID: e5a83c9d4b21
Revises: d8e41b6a9f12
Create Date: 2026-11-15 16:45:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "e5a83c9d4b21"
down_revision: Union[str, Sequence[str], None] = "d8e41b6a9f12"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Widen ai_action_confirmations.action_type check constraint for calendar deletion."""
    with op.batch_alter_table("ai_action_confirmations", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_ai_action_confirmations_action_type",
            type_="check",
        )
        batch_op.create_check_constraint(
            "ck_ai_action_confirmations_action_type",
            "action_type IN ('create_task', 'complete_task', 'create_calendar_event', 'update_calendar_event', 'delete_calendar_event')",
        )


def downgrade() -> None:
    """Restore previous check constraint only if no delete_calendar_event rows exist."""
    bind = op.get_bind()
    existing_count = int(
        bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM ai_action_confirmations "
                "WHERE action_type = 'delete_calendar_event'"
            )
        ).scalar()
        or 0
    )
    if existing_count > 0:
        raise RuntimeError(
            f"Refusing destructive downgrade of revision {revision}: "
            f"{existing_count} 'delete_calendar_event' record(s) exist in "
            "ai_action_confirmations."
        )

    with op.batch_alter_table("ai_action_confirmations", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_ai_action_confirmations_action_type",
            type_="check",
        )
        batch_op.create_check_constraint(
            "ck_ai_action_confirmations_action_type",
            "action_type IN ('create_task', 'complete_task', 'create_calendar_event', 'update_calendar_event')",
        )

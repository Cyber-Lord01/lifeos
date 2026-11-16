"""add_calendar_write_and_action_type

Revision ID: c4f92a7b1e03
Revises: 834bfae02191
Create Date: 2026-11-15 09:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "c4f92a7b1e03"
down_revision: Union[str, Sequence[str], None] = "834bfae02191"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add allow_calendar_write and allow create_calendar_event confirmations."""
    with op.batch_alter_table("user_ai_permissions", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "allow_calendar_write",
                sa.Boolean(),
                server_default=sa.false(),
                nullable=False,
            )
        )

    with op.batch_alter_table("ai_action_confirmations", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_ai_action_confirmations_action_type",
            type_="check",
        )
        batch_op.create_check_constraint(
            "ck_ai_action_confirmations_action_type",
            "action_type IN ('create_task', 'complete_task', 'create_calendar_event')",
        )


def downgrade() -> None:
    """Safely revert allow_calendar_write and create_calendar_event action type."""
    conn = op.get_bind()
    calendar_create_count = conn.execute(
        sa.text(
            "SELECT COUNT(*) FROM ai_action_confirmations WHERE action_type = 'create_calendar_event'"
        )
    ).scalar_one()
    if int(calendar_create_count or 0) > 0:
        raise RuntimeError(
            f"Cannot downgrade revision c4f92a7b1e03 while {int(calendar_create_count)} "
            "'create_calendar_event' confirmation record(s) exist in ai_action_confirmations. "
            "Handle those records through an explicitly authorized data-retention "
            "procedure before downgrading."
        )

    with op.batch_alter_table("ai_action_confirmations", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_ai_action_confirmations_action_type",
            type_="check",
        )
        batch_op.create_check_constraint(
            "ck_ai_action_confirmations_action_type",
            "action_type IN ('create_task', 'complete_task')",
        )

    with op.batch_alter_table("user_ai_permissions", schema=None) as batch_op:
        batch_op.drop_column("allow_calendar_write")

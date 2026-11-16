"""add_complete_task_action_type

Revision ID: 834bfae02191
Revises: 63bba4f8e4c3
Create Date: 2026-11-15 07:16:05.771528

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '834bfae02191'
down_revision: Union[str, Sequence[str], None] = '63bba4f8e4c3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Allow complete_task action_type in ai_action_confirmations."""
    with op.batch_alter_table("ai_action_confirmations", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_ai_action_confirmations_action_type",
            type_="check",
        )
        batch_op.create_check_constraint(
            "ck_ai_action_confirmations_action_type",
            "action_type IN ('create_task', 'complete_task')",
        )


def downgrade() -> None:
    """Restrict ai_action_confirmations action_type back to create_task safely."""
    conn = op.get_bind()
    complete_task_count = conn.execute(
        sa.text(
            "SELECT COUNT(*) FROM ai_action_confirmations WHERE action_type = 'complete_task'"
        )
    ).scalar_one()
    if int(complete_task_count or 0) > 0:
        raise RuntimeError(
            f"Cannot downgrade revision 834bfae02191 while {int(complete_task_count)} "
            "'complete_task' confirmation record(s) exist in ai_action_confirmations. "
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
            "action_type IN ('create_task')",
        )

"""expand ai_action_confirmations action_type check constraint for copilot actions

Revision ID: a7c9e2f1b4d8
Revises: f1b2c3d4e5f6
Create Date: 2027-01-02 00:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "a7c9e2f1b4d8"
down_revision: Union[str, Sequence[str], None] = "f1b2c3d4e5f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_NEW_ACTION_TYPES_SQL = (
    "'update_task', 'draft_message', "
    "'create_finance_transaction', 'create_finance_bill', 'create_finance_subscription'"
)

_PREVIOUS_CONSTRAINT_SQL = (
    "action_type IN ("
    "'create_task', 'complete_task', "
    "'create_calendar_event', 'update_calendar_event', 'delete_calendar_event'"
    ")"
)

_EXPANDED_CONSTRAINT_SQL = (
    "action_type IN ("
    "'create_task', 'update_task', 'complete_task', "
    "'create_calendar_event', 'update_calendar_event', 'delete_calendar_event', "
    "'draft_message', "
    "'create_finance_transaction', 'create_finance_bill', 'create_finance_subscription'"
    ")"
)


def upgrade() -> None:
    """Widen ai_action_confirmations.action_type check constraint for Copilot actions."""
    with op.batch_alter_table("ai_action_confirmations", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_ai_action_confirmations_action_type",
            type_="check",
        )
        batch_op.create_check_constraint(
            "ck_ai_action_confirmations_action_type",
            _EXPANDED_CONSTRAINT_SQL,
        )


def downgrade() -> None:
    """Restore previous check constraint only if no rows use the newly added action types."""
    bind = op.get_bind()
    existing_count = int(
        bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM ai_action_confirmations "
                f"WHERE action_type IN ({_NEW_ACTION_TYPES_SQL})"
            )
        ).scalar()
        or 0
    )
    if existing_count > 0:
        raise RuntimeError(
            f"Refusing destructive downgrade of revision {revision}: "
            f"{existing_count} record(s) with new Copilot action types exist in "
            "ai_action_confirmations."
        )

    with op.batch_alter_table("ai_action_confirmations", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_ai_action_confirmations_action_type",
            type_="check",
        )
        batch_op.create_check_constraint(
            "ck_ai_action_confirmations_action_type",
            _PREVIOUS_CONSTRAINT_SQL,
        )

"""extend_tasks_for_sync

Revision ID: d77b1008718a
Revises: 0970766a007e
Create Date: 2026-11-12 21:04:33.955698

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd77b1008718a'
down_revision: Union[str, Sequence[str], None] = '0970766a007e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Step 1: Add extended task columns (client_id initially nullable for legacy backfill)
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.add_column(sa.Column('client_id', sa.String(length=100), nullable=True))
        batch_op.add_column(sa.Column('domain', sa.String(length=50), nullable=False, server_default='work'))
        batch_op.add_column(sa.Column('project_tag', sa.String(length=100), nullable=True, server_default='General'))
        batch_op.add_column(sa.Column('ritual_time', sa.String(length=20), nullable=False, server_default='anytime'))
        batch_op.add_column(sa.Column('schedule_bucket', sa.String(length=20), nullable=False, server_default='today'))
        batch_op.add_column(sa.Column('show_on_today_view', sa.Boolean(), nullable=False, server_default=sa.true()))
        batch_op.add_column(sa.Column('is_daily_goal', sa.Boolean(), nullable=False, server_default=sa.false()))
        batch_op.add_column(sa.Column('is_routine', sa.Boolean(), nullable=False, server_default=sa.false()))
        batch_op.add_column(sa.Column('is_priority', sa.Boolean(), nullable=False, server_default=sa.false()))
        batch_op.add_column(sa.Column('time_slot', sa.String(length=50), nullable=True))
        batch_op.add_column(sa.Column('completed_at', sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column('checklist', sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column('updated_at', sa.DateTime(), nullable=False, server_default=sa.func.now()))

    # Step 2: Backfill stable unique client IDs for any existing task records
    conn = op.get_bind()
    task_ids = [
        row[0]
        for row in conn.execute(
            sa.text("SELECT id FROM tasks WHERE client_id IS NULL OR client_id = ''")
        ).fetchall()
    ]
    for task_id in task_ids:
        conn.execute(
            sa.text("UPDATE tasks SET client_id = :client_id WHERE id = :task_id"),
            {"client_id": f"legacy-{task_id}", "task_id": task_id},
        )

    # Step 3: Enforce NOT NULL and composite uniqueness on (user_id, client_id)
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.alter_column('client_id', existing_type=sa.String(length=100), nullable=False)
        batch_op.create_index(batch_op.f('ix_tasks_client_id'), ['client_id'], unique=False)
        batch_op.create_unique_constraint('uq_tasks_user_client_id', ['user_id', 'client_id'])


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.drop_constraint('uq_tasks_user_client_id', type_='unique')
        batch_op.drop_index(batch_op.f('ix_tasks_client_id'))
        batch_op.drop_column('updated_at')
        batch_op.drop_column('checklist')
        batch_op.drop_column('completed_at')
        batch_op.drop_column('time_slot')
        batch_op.drop_column('is_priority')
        batch_op.drop_column('is_routine')
        batch_op.drop_column('is_daily_goal')
        batch_op.drop_column('show_on_today_view')
        batch_op.drop_column('schedule_bucket')
        batch_op.drop_column('ritual_time')
        batch_op.drop_column('project_tag')
        batch_op.drop_column('domain')
        batch_op.drop_column('client_id')

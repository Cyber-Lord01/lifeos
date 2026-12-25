"""add_users_and_task_ownership

Revision ID: 8accd92a05ae
Revises: 6a6563a357cb
Create Date: 2026-11-11 09:23:31.000000

"""
from datetime import datetime, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '8accd92a05ae'
down_revision: Union[str, Sequence[str], None] = '6a6563a357cb'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create users table
    op.create_table(
        'users',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('full_name', sa.String(length=120), nullable=False),
        sa.Column('email', sa.String(length=255), nullable=False),
        sa.Column('hashed_password', sa.String(length=255), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('is_verified', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_users_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_users_email'), ['email'], unique=True)

    # 2. Create refresh_tokens table
    op.create_table(
        'refresh_tokens',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('token', sa.String(length=500), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.Column('revoked', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_at', sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('refresh_tokens', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_refresh_tokens_id'), ['id'], unique=False)
        batch_op.create_index(batch_op.f('ix_refresh_tokens_token'), ['token'], unique=True)
        batch_op.create_index(batch_op.f('ix_refresh_tokens_user_id'), ['user_id'], unique=False)

    # 3. Explicit Safe Migration Strategy for Existing Tasks:
    # Check if pre-auth tasks exist in the database
    conn = op.get_bind()
    existing_tasks = conn.execute(sa.text("SELECT count(*) FROM tasks")).scalar() or 0
    legacy_user_id = 1
    if existing_tasks > 0:
        # Create a dedicated, locked Legacy Container Account so existing tasks are not deleted or assigned to an arbitrary user
        now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
        users_table = sa.table(
            "users",
            sa.column("full_name", sa.String(length=120)),
            sa.column("email", sa.String(length=255)),
            sa.column("hashed_password", sa.String(length=255)),
            sa.column("is_active", sa.Boolean()),
            sa.column("is_verified", sa.Boolean()),
            sa.column("created_at", sa.DateTime()),
            sa.column("updated_at", sa.DateTime()),
        )
        conn.execute(
            users_table.insert().values(
                full_name="Legacy Pre-Auth User",
                email="legacy@lifeos.internal",
                hashed_password="$argon2id$v=19$m=65536,t=3,p=4$migration_locked_legacy_account",
                is_active=False,
                is_verified=False,
                created_at=now_utc,
                updated_at=now_utc,
            )
        )
        res = conn.execute(
            sa.text("SELECT id FROM users WHERE email = :email"),
            {"email": "legacy@lifeos.internal"},
        ).scalar()
        if res:
            legacy_user_id = int(res)

    # 4. Add user_id column to tasks table using batch_alter_table (SQLite & PostgreSQL compatible)
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                'user_id',
                sa.Integer(),
                nullable=False,
                server_default=sa.text(str(int(legacy_user_id))),
            )
        )
        batch_op.create_foreign_key('fk_tasks_user_id', 'users', ['user_id'], ['id'], ondelete='CASCADE')
        batch_op.create_index(batch_op.f('ix_tasks_user_id'), ['user_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_tasks_user_id'))
        batch_op.drop_constraint('fk_tasks_user_id', type_='foreignkey')
        batch_op.drop_column('user_id')

    op.drop_table('refresh_tokens')
    op.drop_table('users')

"""Persist immutable shopping contract versions and evaluation history."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def identity():
    return (
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )


def upgrade():
    op.create_table(
        "shopping_contracts",
        *identity(),
        sa.Column(
            "mission_id",
            sa.Uuid(),
            sa.ForeignKey("shopping_missions.id"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("rules", JSONB(), nullable=False),
        sa.Column("mode", sa.String(20), nullable=False),
        sa.Column("spending_limit", sa.Numeric(14, 2), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("state", sa.String(12), nullable=False, server_default="draft"),
        sa.Column("authorized_version", sa.Integer()),
        sa.Column(
            "address_id",
            sa.Uuid(),
            sa.ForeignKey("user_addresses.id", ondelete="SET NULL"),
        ),
        sa.Column("authorized_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("mission_id", "version"),
        sa.CheckConstraint(
            "state IN ('draft','active','revoked','expired','executed')",
            name=op.f("ck_shopping_contracts_state"),
        ),
        sa.CheckConstraint(
            "mode IN ('notify','simulate_purchase')",
            name=op.f("ck_shopping_contracts_mode"),
        ),
        sa.CheckConstraint(
            "spending_limit >= 0 AND spending_limit <> 'NaN'::numeric",
            name=op.f("ck_shopping_contracts_limit"),
        ),
    )
    op.create_index(
        "ix_shopping_contracts_mission_id", "shopping_contracts", ["mission_id"]
    )
    op.create_table(
        "contract_evaluations",
        *identity(),
        sa.Column(
            "contract_id",
            sa.Uuid(),
            sa.ForeignKey("shopping_contracts.id"),
            nullable=False,
        ),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("evidence", JSONB(), nullable=False),
        sa.Column("checkout_id", sa.Uuid(), sa.ForeignKey("checkouts.id"), unique=True),
        sa.UniqueConstraint("contract_id", "fingerprint"),
    )
    op.create_index(
        "ix_contract_evaluations_contract_id", "contract_evaluations", ["contract_id"]
    )


def downgrade():
    op.drop_table("contract_evaluations")
    op.drop_table("shopping_contracts")

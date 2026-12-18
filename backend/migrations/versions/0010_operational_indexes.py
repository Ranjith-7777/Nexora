"""Add indexes for seller discovery and mission event processing."""

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

INDEXES = (
    ("ix_sourcing_requests_state_expiry", "sourcing_requests", ["state", "expires_at"]),
    ("ix_sourcing_bids_seller_request", "sourcing_bids", ["seller_id", "request_id"]),
    ("ix_twin_jobs_mission_status", "twin_jobs", ["mission_id", "status"]),
    ("ix_shopping_missions_state", "shopping_missions", ["state"]),
)


def upgrade():
    for name, table, columns in INDEXES:
        op.create_index(name, table, columns)


def downgrade():
    for name, table, _ in reversed(INDEXES):
        op.drop_index(name, table_name=table)

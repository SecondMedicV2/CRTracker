"""Replace doctors with CRM agents and remove doctor-specific workflow tables/columns.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-03
"""
import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    def cols(table: str) -> set[str]:
        return {c["name"] for c in insp.get_columns(table)} if table in tables else set()

    def idxs(table: str) -> set[str]:
        return {i["name"] for i in insp.get_indexes(table)} if table in tables else set()

    if "users" in tables and "myoperator_user_id" not in cols("users"):
        with op.batch_alter_table("users") as batch_op:
            batch_op.add_column(sa.Column("myoperator_user_id", sa.String(length=64), nullable=False, server_default=""))

    if "crm_agents" not in tables:
        op.create_table(
            "crm_agents",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("name", sa.String(length=120), nullable=False),
            sa.Column("team", sa.String(length=120), nullable=False, server_default=""),
            sa.Column("languages", sa.JSON(), nullable=False),
            sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("priority_order", sa.Integer(), nullable=False, server_default="100"),
            sa.Column("phone", sa.String(length=30), nullable=False, server_default=""),
            sa.Column("in_pilot", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("created_by", sa.Integer(), nullable=True),
        )

    if "followups" in tables:
        f_cols = cols("followups")
        f_idxs = idxs("followups")
        with op.batch_alter_table("followups") as batch_op:
            if "ix_followups_assigned_doctor_id" in f_idxs:
                batch_op.drop_index("ix_followups_assigned_doctor_id")
            if "assigned_doctor_id" in f_cols:
                batch_op.drop_column("assigned_doctor_id")
            if "tried_doctor_ids" in f_cols:
                batch_op.drop_column("tried_doctor_ids")
            if "assigned_agent_id" not in f_cols:
                batch_op.add_column(sa.Column("assigned_agent_id", sa.Integer(), sa.ForeignKey("crm_agents.id", name="fk_followups_assigned_agent_id"), nullable=True))
                batch_op.create_index("ix_followups_assigned_agent_id", ["assigned_agent_id"])
            if "tried_agent_ids" not in f_cols:
                batch_op.add_column(sa.Column("tried_agent_ids", sa.JSON(), nullable=False, server_default="[]"))

        op.execute("UPDATE followups SET stage = 'COMPLETED' WHERE stage = 'DOCTOR_DONE'")
        if "retest_status" in f_cols:
            op.execute("UPDATE followups SET retest_status = 'SCHEDULE_PENDING' WHERE retest_status = 'DOCTOR_TO_SET'")
            op.execute("UPDATE followups SET retest_status = 'MANUAL_SET' WHERE retest_status = 'DOCTOR_SET'")

    if "call_logs" in tables:
        op.execute("UPDATE call_logs SET outcome = 'COMPLETED' WHERE outcome = 'DOCTOR_DONE'")

    if "plan_enrollments" in tables:
        pe_cols = cols("plan_enrollments")
        with op.batch_alter_table("plan_enrollments") as batch_op:
            if "assessed_by_doctor_id" in pe_cols:
                batch_op.drop_column("assessed_by_doctor_id")
            if "assessed_by_user_id" not in pe_cols:
                batch_op.add_column(sa.Column("assessed_by_user_id", sa.Integer(), sa.ForeignKey("users.id", name="fk_plan_enrollments_assessed_by_user_id"), nullable=True))
                batch_op.create_index("ix_plan_enrollments_assessed_by_user_id", ["assessed_by_user_id"])

    if "clinical_tasks" in tables:
        ct_cols = cols("clinical_tasks")
        with op.batch_alter_table("clinical_tasks") as batch_op:
            if "assigned_doctor_id" in ct_cols:
                batch_op.drop_column("assigned_doctor_id")
            if "assigned_user_id" not in ct_cols:
                batch_op.add_column(sa.Column("assigned_user_id", sa.Integer(), nullable=True))

    if "call_cards" in tables:
        cc_cols = cols("call_cards")
        with op.batch_alter_table("call_cards") as batch_op:
            if "doctor_approved_by" in cc_cols:
                batch_op.drop_column("doctor_approved_by")
            if "doctor_approved_at" in cc_cols:
                batch_op.drop_column("doctor_approved_at")

    if "appointments" in tables:
        op.drop_table("appointments")
    if "doctors" in tables:
        op.drop_table("doctors")

    # Remove existing DOCTOR accounts safely (reassign audit/signoff FKs if needed before deleting)
    if "rule_sets" in tables:
        op.execute(
            "UPDATE rule_sets SET signed_off_by = NULL "
            "WHERE signed_off_by IN (SELECT id FROM users WHERE role = 'DOCTOR')"
        )
    if "report_insights" in tables:
        op.execute(
            "UPDATE report_insights SET approved_by = NULL "
            "WHERE approved_by IN (SELECT id FROM users WHERE role = 'DOCTOR')"
        )
    if "critical_rules" in tables:
        op.execute(
            "UPDATE critical_rules SET approved_by = COALESCE("
            "(SELECT id FROM users WHERE role = 'ADMIN' ORDER BY id LIMIT 1), approved_by) "
            "WHERE approved_by IN (SELECT id FROM users WHERE role = 'DOCTOR')"
        )
    if "notifications" in tables:
        op.execute(
            "DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE role = 'DOCTOR')"
        )
    if "critical_rules" in tables:
        op.execute(
            "DELETE FROM users WHERE role = 'DOCTOR' "
            "AND id NOT IN (SELECT approved_by FROM critical_rules)"
        )
    else:
        op.execute("DELETE FROM users WHERE role = 'DOCTOR'")
    op.execute("UPDATE users SET role = 'CALLER', active = false WHERE role = 'DOCTOR'")


def downgrade() -> None:
    raise NotImplementedError("Downgrade from 0020 (doctors removed) is not supported")

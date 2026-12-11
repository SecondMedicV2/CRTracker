"""CRM agent assignment, cascade and in-app notifications."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from .models import CrmAgent, Followup, Notification, Patient, User
from .security import audit
from .settings_store import get_setting

DONE = ("COMPLETED", "RETEST_RECOMMENDED", "RETEST_ORDERED", "DECLINED", "WRONG_NUMBER")


def notify(db: Session, user_ids, text: str, link: str = "", urgent: bool = False) -> None:
    for uid in set(user_ids):
        db.add(Notification(user_id=uid, text=text[:200], link=link, urgent=urgent))


def admin_users(db: Session) -> list[int]:
    """Active ADMIN user IDs for clinical/admin alerts."""
    return [u for (u,) in db.execute(select(User.id).where(User.role == "ADMIN", User.active))]


def agent_users(db: Session, agent_id: int | None = None) -> list[int]:
    """Who to notify: the assigned CRM agent, else active CALLER users, else admins."""
    q = select(CrmAgent.user_id).where(CrmAgent.active, CrmAgent.user_id.is_not(None))
    ids = [u for (u,) in db.execute(q.where(CrmAgent.id == agent_id) if agent_id else q)]
    if ids:
        return ids
    callers = [u for (u,) in db.execute(select(User.id).where(User.role == "CALLER", User.active))]
    return callers or admin_users(db)


def eligible(db: Session) -> list[CrmAgent]:
    q = select(CrmAgent).where(CrmAgent.active)
    if get_setting(db, "pilot_mode"):  # pilot: only selected CRM agents receive cases
        q = q.where(CrmAgent.in_pilot)
    return list(db.scalars(q.order_by(CrmAgent.priority_order, CrmAgent.id)))


def _loads(db: Session) -> dict[int, int]:
    """Open cases per CRM agent in one query."""
    return dict(db.execute(select(Followup.assigned_agent_id, func.count()).where(
        Followup.assigned_agent_id.is_not(None), Followup.suppressed_reason == "", Followup.stage.notin_(DONE))
        .group_by(Followup.assigned_agent_id)).all())


def pick(db: Session, lang: str, exclude=()) -> CrmAgent | None:
    lang = lang or "en"
    agents = [a for a in eligible(db) if a.id not in exclude]
    loads = _loads(db)
    # language match first, then the admin's priority order, then the lightest load
    agents.sort(key=lambda a: (lang not in (a.languages or []), a.priority_order, loads.get(a.id, 0), a.id))
    return agents[0] if agents else None


def assign(db: Session, fu: Followup) -> CrmAgent | None:
    if fu.assigned_agent_id:
        return None
    lang = db.get(Patient, fu.patient_id).language or get_setting(db, "default_language")
    a = pick(db, lang)
    if a:
        fu.assigned_agent_id, fu.assigned_at, fu.tried_agent_ids = a.id, datetime.now(timezone.utc), []
        notify(db, agent_users(db, a.id), "New follow-up assigned to you", f"/caller-card/view?id={fu.id}",
               urgent=fu.priority == "ESCALATION" or fu.protocol_tier == "URGENT")
    return a


def needs_agent(fu: Followup) -> bool:
    if fu.suppressed_reason or fu.stage in DONE:
        return False
    parked = fu.priority == "ROUTINE" and fu.retest_tier == "LOW" and fu.protocol_tier != "URGENT"
    return not parked or fu.retest_status == "SCHEDULE_PENDING"


def reassign(db: Session, fu: Followup, now: datetime) -> bool:
    old = fu.assigned_agent_id
    tried = set(fu.tried_agent_ids or []) | {old}
    lang = db.get(Patient, fu.patient_id).language or get_setting(db, "default_language")
    nxt = pick(db, lang, exclude=tried)
    if not nxt:  # everyone has had a go: start another round (never back to the same agent)
        tried = {old}
        nxt = pick(db, lang, exclude=tried)
    if not nxt:
        return False  # only one eligible CRM agent
    fu.tried_agent_ids, fu.assigned_agent_id, fu.assigned_at, fu.accepted_at = sorted(tried), nxt.id, now, None
    notify(db, agent_users(db, nxt.id), "A follow-up was reassigned to you", f"/caller-card/view?id={fu.id}",
           urgent=fu.priority == "ESCALATION" or fu.protocol_tier == "URGENT")
    audit(db, None, None, "reassign", "followup", f"{fu.id}:{old}->{nxt.id}")
    return True


def cascade_tick(db: Session, now: datetime | None = None) -> int:
    """Escalations time out after 4h, routine cases after 24h (settings); accepted cases are left alone."""
    now = now or datetime.now(timezone.utc)
    esc, routine = get_setting(db, "timeout_escalation_hours"), get_setting(db, "timeout_routine_hours")
    timed_out = or_(and_(Followup.priority == "ESCALATION", Followup.assigned_at <= now - timedelta(hours=esc)),
                    and_(Followup.priority != "ESCALATION", Followup.assigned_at <= now - timedelta(hours=routine)))
    live = db.scalars(select(Followup).where(Followup.suppressed_reason == "", Followup.stage.notin_(DONE),
                                             Followup.assigned_agent_id.is_not(None), Followup.accepted_at.is_(None),
                                             timed_out)).all()
    n = 0
    for fu in live:
        if needs_agent(fu):
            n += reassign(db, fu, now)
    db.commit()
    return n

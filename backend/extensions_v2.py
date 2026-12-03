"""
V2 additive features (Pista upgrade).

Everything here is NEW and lives under /api/v2/...  No existing endpoint, table or column is
changed. Data is kept in the existing fallback store (`transactions` rows with a typed prefix,
see server.save_fallback_record), so no database migration is needed to ship this.

What it adds
  - Financial activity feed + receipts (reads existing tables only)
  - Support tickets (raise, list, reply; admin can answer)
  - Consent history + notification preferences
  - Expense approvals, extra stages around the EXISTING supervisor -> employer flow:
      * approver inbox (direct + delegated), possible-duplicate flags
      * decide (approve / reject / ask for clarification / return for correction) with
        self-approval blocked and delegation honoured
      * claimant reply to a clarification
      * claim timeline
      * pre-spend approval requests
      * temporary approval delegation
    Approve / reject here applies exactly the same status change as the existing
    PUT /api/supervisor/expenses/{id}/approve, so the employer stage and wallet credit work unchanged.

Mounted from server.py with:  api_router.include_router(build_v2_router(sys.modules[__name__]))
"""
from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

T_TICKETS = "support_tickets"
T_APPROVAL_LOG = "approval_log"
T_PRESPEND = "prespend_requests"
T_DELEGATIONS = "approval_delegations"
T_NOTIF_PREFS = "notification_prefs"
T_APP_CONSENTS = "app_consents"

MAX_DELEGATION_DAYS = 90
MAX_PRESPEND_AMOUNT = 1_000_000
DUPLICATE_DAY_WINDOW = 3

DEFAULT_NOTIF_PREFS: Dict[str, Any] = {
    "channels": {"push": True, "email": True, "sms": False},
    "topics": {
        "salary": True,
        "expenses": True,
        "approvals": True,
        "bills": True,
        "insurance": True,
        "documents": True,
        "offers": False,
    },
}

APP_CONSENT_KEYS = {
    "marketing": "Offers and product updates",
    "analytics": "Anonymous usage analytics to improve the app",
    "document_reuse": "Reuse my Document Locker files in other modules when I ask",
}

# ---------------------------------------------------------------------------------------------
# Pure helpers (unit-tested in backend/tests/test_extensions_v2.py)
# ---------------------------------------------------------------------------------------------

def parse_day(value: Any) -> Optional[date]:
    text = str(value or "").strip()
    if not text:
        return None
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).date()
    except ValueError:
        try:
            return date.fromisoformat(text[:10])
        except ValueError:
            return None


def actor_keys(user: Dict[str, Any]) -> Set[str]:
    """Every id an approver can be referenced by (users.supervisor_id may hold either)."""
    return {str(v) for v in (user.get("employee_id"), user.get("sub")) if v}


def is_delegation_active(delegation: Dict[str, Any], today: date) -> bool:
    if delegation.get("revoked_at"):
        return False
    starts = parse_day(delegation.get("starts_on"))
    ends = parse_day(delegation.get("ends_on"))
    if not starts or not ends:
        return False
    return starts <= today <= ends


def delegation_from_keys(delegation: Dict[str, Any]) -> Set[str]:
    return {str(v) for v in (delegation.get("from_keys") or []) if v} | (
        {str(delegation["employee_id"])} if delegation.get("employee_id") else set()
    )


def can_decide(
    claimant_employee_id: str,
    supervisor_key: str,
    keys: Set[str],
    delegations: Iterable[Dict[str, Any]],
    today: date,
) -> Tuple[bool, str]:
    """(allowed, how). how = 'self' | 'direct' | 'delegated:<id>' | 'not_assigned'."""
    if claimant_employee_id and str(claimant_employee_id) in keys:
        return False, "self"
    if supervisor_key and str(supervisor_key) in keys:
        return True, "direct"
    for d in delegations:
        if not is_delegation_active(d, today):
            continue
        if str(d.get("to_employee_id") or "") not in keys:
            continue
        if supervisor_key and str(supervisor_key) in delegation_from_keys(d):
            return True, f"delegated:{d.get('id', '')}"
    return False, "not_assigned"


def _expense_day(expense: Dict[str, Any]) -> Optional[date]:
    return parse_day(expense.get("expense_date")) or parse_day(expense.get("submitted_at"))


def find_possible_duplicates(expense: Dict[str, Any], others: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Same claimant, same category, amount within Rs 0.50 and dates within 3 days, not rejected."""
    day = _expense_day(expense)
    try:
        amount = float(expense.get("amount") or 0)
    except (TypeError, ValueError):
        return []
    matches = []
    for other in others:
        if other.get("id") == expense.get("id"):
            continue
        if other.get("employee_id") != expense.get("employee_id"):
            continue
        if (other.get("category") or "") != (expense.get("category") or ""):
            continue
        if other.get("status") == "rejected":
            continue
        try:
            if abs(float(other.get("amount") or 0) - amount) >= 0.5:
                continue
        except (TypeError, ValueError):
            continue
        other_day = _expense_day(other)
        if day and other_day and abs((day - other_day).days) > DUPLICATE_DAY_WINDOW:
            continue
        matches.append({"id": other.get("id"), "claim_number": other.get("claim_number", ""), "status": other.get("status", "")})
    return matches


def build_expense_timeline(expense: Dict[str, Any], events: Iterable[Dict[str, Any]] = ()) -> Dict[str, Any]:
    details = expense.get("details") or {}
    status = expense.get("status") or ""
    sup_status = details.get("supervisor_status") or ""
    steps: List[Dict[str, Any]] = [{
        "key": "submitted", "title": "Claim submitted", "status": "done",
        "at": expense.get("submitted_at", ""), "by": details.get("employee_name", ""), "note": "",
    }]

    if sup_status == "not_required":
        steps.append({"key": "supervisor", "title": "Manager review", "status": "skipped", "at": "", "by": "", "note": "Not required for your role"})
    else:
        if sup_status == "approved":
            s = "done"
        elif sup_status == "rejected" or (status == "rejected" and not sup_status):
            s = "failed"
        elif status in ("pending_supervisor", ""):
            s = "current"
        else:
            s = "done"
        steps.append({
            "key": "supervisor", "title": "Manager review", "status": s,
            "at": details.get("supervisor_reviewed_at", ""),
            "by": details.get("supervisor_acted_by_name") or details.get("supervisor_name", ""),
            "note": details.get("supervisor_remarks", ""),
        })

    supervisor_failed = steps[-1]["status"] == "failed"
    if supervisor_failed:
        emp_state = "pending"
    elif status in ("pending_employer", "pending"):
        emp_state = "current"
    elif status == "approved":
        emp_state = "done"
    elif status == "rejected":
        emp_state = "failed"
    else:
        emp_state = "pending"
    steps.append({
        "key": "employer", "title": "Employer / finance approval", "status": emp_state,
        "at": expense.get("reviewed_at", "") if emp_state in ("done", "failed") else "",
        "by": "", "note": expense.get("approver_remarks", "") if emp_state in ("done", "failed") else "",
    })

    payout = expense.get("payout_status") or ""
    if payout == "credited":
        pay_state = "done"
    elif status == "approved":
        pay_state = "current"
    else:
        pay_state = "pending"
    steps.append({
        "key": "payout", "title": "Credited to wallet", "status": pay_state,
        "at": expense.get("credited_to_wallet_at", ""), "by": "", "note": "",
    })

    ordered_events = sorted(list(events), key=lambda e: e.get("at") or "")
    open_request = None
    for e in ordered_events:
        if e.get("action") in ("clarify", "return"):
            open_request = e
        elif e.get("action") == "respond":
            open_request = None
    final = status in ("approved", "rejected")
    return {
        "expense_id": expense.get("id"),
        "claim_number": expense.get("claim_number", ""),
        "status": status,
        "steps": steps,
        "events": ordered_events,
        "waiting_on_claimant": bool(open_request) and not final,
        "open_request": open_request if not final else None,
    }


ACTIVITY_SOURCES = {
    # kind: (table, title, direction)
    "early_salary": ("early_salary_requests", "Early salary advance", "in"),
    "expense": ("expenses", "Expense reimbursement", "in"),
    "withdrawal": ("withdrawals", "Withdrawal to bank", "out"),
    "topup": ("wallet_topups", "Wallet top-up", "in"),
    "bill": ("bbps_payments", "Bill payment", "out"),
    "card_payment": ("credit_card_payments", "Credit card payment", "out"),
}

_DATE_KEYS = ("completed_at", "paid_at", "disbursed_at", "credited_to_wallet_at", "reviewed_at", "submitted_at", "requested_at", "created_at", "updated_at", "date")
_AMOUNT_KEYS = ("advance_amount", "amount", "total_amount", "requested_amount", "payment_amount")


def _first(row: Dict[str, Any], keys: Iterable[str]) -> Any:
    for k in keys:
        v = row.get(k)
        if v not in (None, "", 0):
            return v
    return None


def mask_ref(value: Any) -> str:
    text = str(value or "")
    return text if len(text) <= 6 else f"{'•' * 4}{text[-4:]}"


def activity_row(kind: str, row: Dict[str, Any]) -> Dict[str, Any]:
    _, title, direction = ACTIVITY_SOURCES[kind]
    try:
        amount = float(_first(row, _AMOUNT_KEYS) or 0)
    except (TypeError, ValueError):
        amount = 0.0
    if kind == "expense":
        cat = str(row.get("category") or "").replace("_", " ").title()
        title = f"Expense · {cat}" if cat else title
    elif kind == "bill" and row.get("biller_name"):
        title = str(row["biller_name"])
    elif kind == "card_payment" and row.get("bank_name"):
        title = f"Card payment · {row['bank_name']}"
    ref = row.get("claim_number") or row.get("provider_ref_id") or row.get("reference") or row.get("utr") or row.get("id") or ""
    return {
        "id": row.get("id", ""),
        "kind": kind,
        "title": title,
        "amount": round(amount, 2),
        "direction": direction,
        "status": str(row.get("status") or ""),
        "date": str(_first(row, _DATE_KEYS) or ""),
        "reference": str(ref),
    }


def receipt_fields(kind: str, row: Dict[str, Any]) -> List[Dict[str, str]]:
    base = activity_row(kind, row)
    fields = [
        {"label": "Amount", "value": f"₹{base['amount']:,.2f}"},
        {"label": "Status", "value": base["status"].replace("_", " ").title() or "—"},
        {"label": "Date", "value": base["date"][:19].replace("T", " ") or "—"},
        {"label": "Reference", "value": base["reference"] or "—"},
    ]
    extra_keys = {
        "early_salary": [("Repayment amount", "repayment_total_amount"), ("Repayment months", "repayment_months"), ("Processing fee", "processing_fee"), ("Bank", "bank_name")],
        "expense": [("Category", "category"), ("Description", "description"), ("Expense date", "expense_date"), ("Payout", "payout_status")],
        "withdrawal": [("Bank", "bank_name"), ("Account", "bank_account")],
        "topup": [("Method", "payment_method")],
        "bill": [("Biller", "biller_name"), ("Category", "category"), ("Convenience fee", "convenience_fee"), ("Bill number", "bill_number"), ("Provider reference", "provider_ref_id")],
        "card_payment": [("Bank", "bank_name"), ("Card", "card_last4")],
    }.get(kind, [])
    for label, key in extra_keys:
        value = row.get(key)
        if value in (None, ""):
            continue
        if key in ("bank_account",):
            value = mask_ref(value)
        fields.append({"label": label, "value": str(value).replace("_", " ")})
    return fields


# ---------------------------------------------------------------------------------------------
# Demo account (brief section 10). Demo fixtures and simulated providers are allowed ONLY for the
# designated test numbers (env DEMO_MOBILES, comma separated; default: none, every account is real). OTP, KYC and
# authorisation are never bypassed for them; only provider simulations and sample data are.
# ---------------------------------------------------------------------------------------------
import os as _os


def demo_mobiles() -> Set[str]:
    raw = _os.environ.get("DEMO_MOBILES", "")
    return {"".join(ch for ch in x if ch.isdigit())[-10:] for x in raw.split(",") if x.strip()}


def is_demo_mobile(mobile: Any) -> bool:
    digits = "".join(ch for ch in str(mobile or "") if ch.isdigit())[-10:]
    return bool(digits) and digits in demo_mobiles()


def user_mobile(srv: Any, user: Dict[str, Any]) -> str:
    try:
        rows = srv.supabase.table("users").select("mobile").eq("id", user.get("sub", "")).limit(1).execute().data or []
        return str(rows[0].get("mobile") or "") if rows else ""
    except Exception:
        return ""


def is_demo_user(srv: Any, user: Dict[str, Any]) -> bool:
    return is_demo_mobile(user_mobile(srv, user))


def provider_live(srv: Any, name: str) -> bool:
    if name == "bbps":
        return type(getattr(srv, "bbps_adapter", None)).__name__ != "MockBbpsAdapter"
    return False


def assert_live_or_demo(srv: Any, user: Dict[str, Any], provider: str, label: str) -> None:
    """Simulated providers may only serve the demo account. Everyone else gets an honest 'coming soon'."""
    if provider_live(srv, provider) or is_demo_user(srv, user):
        return
    raise HTTPException(status_code=503, detail=f"{label} are coming soon. We will let you know when they are live.")


# ---------------------------------------------------------------------------------------------
# Admin feature controls + banners (new Claude features are switchable per employer / employee).
# Stored in the existing fallback store; enforced on the server for every v2 endpoint below.
# ---------------------------------------------------------------------------------------------
T_FEATURES = "feature_config"
T_BANNERS = "home_banners"
FEATURES: Dict[str, str] = {
    "approvals_plus": "Approvals: clarify, return, delegation, pre-spend",
    "support_tickets": "Support tickets",
    "pixel": "HDFC Bank PIXEL card journey",
    "vehicle_locker": "Vehicle module (RC, insurance, PUC)",
    "activity_receipts": "Financial activity and receipts",
    "calculators": "EMI and SIP calculators",
    "home_banners": "Home scrolling banner",
}
DEFAULT_BANNERS = [
    {"id": "bn_locker", "title": "Your documents. Always with you.", "subtitle": "Store PAN, Aadhaar and more in your secure locker.", "cta": "Open Locker", "route": "/document-locker", "tone": "royal", "glyph": "folder", "order": 1},
    {"id": "bn_goals", "title": "Dream it. Achieve it.", "subtitle": "Turn your goals into milestones.", "cta": "Create Goal", "route": "/goal-tracker", "tone": "violet", "glyph": "target", "order": 2},
    {"id": "bn_insurance", "title": "Protection, organised.", "subtitle": "All your policies and renewals in one place.", "cta": "View Policies", "route": "/my-insurance", "tone": "sapphire", "glyph": "shield", "order": 3},
    {"id": "bn_card", "title": "Track your credit cards", "subtitle": "Due dates and payments, without the stress.", "cta": "Add card", "route": "/credit-card", "tone": "purple", "glyph": "card", "order": 4},
    {"id": "bn_refer", "title": "Bring your colleagues", "subtitle": "Share Advance Money with your team.", "cta": "Invite", "route": "/refer", "tone": "gold", "glyph": "gift", "order": 5},
]


def feature_config(srv: Any) -> Dict[str, Any]:
    saved = srv.get_fallback_record(T_FEATURES, "feature_config") or {}
    cfg = {}
    for key in FEATURES:
        c = dict((saved.get("features") or {}).get(key) or {})
        cfg[key] = {
            "enabled": bool(c.get("enabled", True)),
            "scope": c.get("scope", "all") if c.get("scope") in ("all", "employers", "employees") else "all",
            "employer_ids": [str(x) for x in (c.get("employer_ids") or [])],
            "employee_ids": [str(x) for x in (c.get("employee_ids") or [])],
        }
    return cfg


def feature_on_for(cfg: Dict[str, Any], key: str, user: Dict[str, Any]) -> bool:
    c = cfg.get(key)
    if not c:
        return True
    if not c["enabled"]:
        return False
    if user.get("role") == "admin" or c["scope"] == "all":
        return True
    if c["scope"] == "employers":
        return str(user.get("employer_id") or user.get("sub") or "") in set(c["employer_ids"])
    return str(user.get("employee_id") or "") in set(c["employee_ids"])


def assert_feature(srv: Any, user: Dict[str, Any], key: str) -> None:
    if not feature_on_for(feature_config(srv), key, user):
        raise HTTPException(status_code=403, detail="This feature is not available for your account.")


# ---------------------------------------------------------------------------------------------
# Support inbox: every new ticket is emailed to SUPPORT_TICKET_EMAIL (default: the owner's inbox)
# using the server's existing SMTP settings. Sent in the background; never blocks or fails a ticket.
# ---------------------------------------------------------------------------------------------
def support_inbox() -> str:
    return (_os.environ.get("SUPPORT_TICKET_EMAIL") or "jsheth875@gmail.com").strip()


def email_ticket_to_support(srv: Any, ticket: Dict[str, Any], user: Dict[str, Any]) -> None:
    to = support_inbox()
    if not to:
        return

    def _send() -> None:
        try:
            import smtplib
            from email.message import EmailMessage
            cfg = srv.smtp_config()
            msg = EmailMessage()
            msg["Subject"] = f"[Advance Money support] {ticket.get('number')} - {ticket.get('subject')}"
            msg["From"] = f"Advance Money <{cfg['from_email']}>"
            msg["To"] = to
            if user.get("email"):
                msg["Reply-To"] = user.get("email")
            mobile = str(user.get("mobile") or "")
            first = (ticket.get("messages") or [{}])[0].get("text", "")
            msg.set_content(
                f"New support ticket {ticket.get('number')}\n\n"
                f"Customer: {user.get('name') or '-'} (employee {ticket.get('employee_id') or '-'})\n"
                f"Mobile: {('XXXXXX' + mobile[-4:]) if mobile else '-'}\n"
                f"Email: {user.get('email') or '-'}\n"
                f"Category: {ticket.get('category')}\n"
                f"Related: {ticket.get('related_ref') or '-'}\n"
                f"Created: {ticket.get('created_at')}\n\n"
                f"{first}\n\n"
                "Reply from Admin > Support tickets in the Advance Money admin panel."
            )
            with smtplib.SMTP(cfg["host"], cfg["port"], timeout=20) as smtp:
                if cfg["use_tls"]:
                    smtp.starttls()
                if cfg["username"] and cfg["password"]:
                    smtp.login(cfg["username"], cfg["password"])
                smtp.send_message(msg)
        except Exception as exc:  # best effort: the ticket is already saved
            try:
                srv.logger.warning("Support ticket email not sent for %s: %s", ticket.get("number"), exc)
            except Exception:
                pass

    import threading
    threading.Thread(target=_send, daemon=True).start()


# ---------------------------------------------------------------------------------------------
# Request bodies
# ---------------------------------------------------------------------------------------------

class TicketCreate(BaseModel):
    subject: str
    category: str = "general"
    description: str
    related_ref: str = ""


class TicketMessage(BaseModel):
    text: str


class PrefsUpdate(BaseModel):
    channels: Dict[str, bool] = Field(default_factory=dict)
    topics: Dict[str, bool] = Field(default_factory=dict)


class ConsentUpdate(BaseModel):
    key: str
    value: bool


class DecideRequest(BaseModel):
    action: str
    remarks: str = ""


class RespondRequest(BaseModel):
    message: str


class PrespendCreate(BaseModel):
    category: str
    amount: float
    purpose: str
    expected_date: str = ""


T_PIXEL = "pixel_referrals"
PIXEL_PRODUCTS = {"play": "PIXEL Play", "go": "PIXEL Go"}
PIXEL_CONSENTS = {"share_details", "contact", "terms"}
PIXEL_STATUSES = ["initiated", "submitted", "verification", "review", "info", "approved", "declined", "dispatched", "delivered"]
PIXEL_OFFICIAL_URL = "https://v.hdfc.bank.in/pixel-credit-card/index.html"


class PixelReferral(BaseModel):
    product: str
    network: str = "RuPay"
    consents: Dict[str, bool] = Field(default_factory=dict)
    eligibility: Dict[str, Any] = Field(default_factory=dict)
    force: bool = False


class PixelStatus(BaseModel):
    status: str


class FeatureUpdate(BaseModel):
    enabled: bool = True
    scope: str = "all"
    employer_ids: List[str] = Field(default_factory=list)
    employee_ids: List[str] = Field(default_factory=list)


class BannerBody(BaseModel):
    title: str
    subtitle: str = ""
    cta: str = "Open"
    route: str = "/dashboard"
    tone: str = "royal"
    glyph: str = "sparkle"
    order: int = 10
    active: bool = True
    starts_on: str = ""
    ends_on: str = ""


class DelegationCreate(BaseModel):
    to_employee_id: str
    starts_on: str
    ends_on: str
    note: str = ""


# ---------------------------------------------------------------------------------------------
# Router
# ---------------------------------------------------------------------------------------------

# ---------------------------------------------------------------------------------------------
# Claude modules: per-user planning documents (multiple goals with contributions, itemised net worth,
# reminders). User-owned records only; nothing here moves money. Ownership enforced by the server.
# ---------------------------------------------------------------------------------------------
T_USERDOCS = "claude_user_docs"
DOC_MODULES = {"goals", "networth", "reminders", "insurance_meta", "documents_meta", "tax"}
DOC_MAX_BYTES = 64 * 1024


class UserDocBody(BaseModel):
    data: Dict[str, Any]


def build_v2_router(srv: Any) -> APIRouter:  # srv = the server module
    router = APIRouter(prefix="/v2")
    require_user = srv.require_user
    require_admin = srv.require_admin
    supabase = srv.supabase
    logger = srv.logger
    now_iso = srv.now_iso

    def owner_id(user: Dict[str, Any]) -> str:
        return str(user.get("employee_id") or user.get("sub") or "")

    def today() -> date:
        return datetime.now(timezone.utc).date()

    def safe_rows(fn) -> List[Dict[str, Any]]:
        try:
            return fn() or []
        except Exception as exc:  # table may not exist in every deployment
            logger.info("v2 read skipped: %s", exc)
            return []

    def notify(employee_id: str, title: str, body: str, deep_link: str, category: str = "approvals") -> None:
        if not employee_id:
            return
        try:
            srv.notify_employee_safe(employee_id, title=title, body=body, category=category, deep_link=deep_link)
        except Exception as exc:
            logger.info("v2 notify skipped: %s", exc)

    # ------------------------------------------------------------------ admin: feature controls + banners
    def safe_route(r: str) -> str:
        r = (r or "").strip()
        if not r.startswith("/") or r.startswith("//") or len(r) > 80:
            raise HTTPException(status_code=400, detail="Route must be an in-app path like /goal-tracker")
        return r

    @router.get("/me/features")
    def my_features(user: Dict[str, Any] = Depends(require_user)):
        cfg = feature_config(srv)
        return {"success": True, "features": {k: feature_on_for(cfg, k, user) for k in FEATURES}}

    @router.get("/admin/features")
    def admin_features(user: Dict[str, Any] = Depends(require_admin)):
        cfg = feature_config(srv)
        return {"success": True, "features": [{"key": k, "label": FEATURES[k], **cfg[k]} for k in FEATURES]}

    @router.put("/admin/features/{key}")
    def admin_update_feature(key: str, body: FeatureUpdate, user: Dict[str, Any] = Depends(require_admin)):
        if key not in FEATURES:
            raise HTTPException(status_code=404, detail="Unknown feature")
        if body.scope not in ("all", "employers", "employees"):
            raise HTTPException(status_code=400, detail="Scope must be all, employers or employees")
        saved = srv.get_fallback_record(T_FEATURES, "feature_config") or {"id": "feature_config", "employee_id": "admin_config", "features": {}}
        saved.setdefault("features", {})[key] = {
            "enabled": body.enabled, "scope": body.scope,
            "employer_ids": [x.strip() for x in body.employer_ids if x.strip()][:500],
            "employee_ids": [x.strip() for x in body.employee_ids if x.strip()][:2000],
            "updated_by": owner_id(user), "updated_at": now_iso(),
        }
        saved["updated_at"] = now_iso()
        srv.save_fallback_record(T_FEATURES, saved)
        return admin_features(user)

    def all_banners() -> List[Dict[str, Any]]:
        rows = srv.list_fallback_records_by_type(T_BANNERS)
        if not rows:
            return [dict(b, active=True, starts_on="", ends_on="", seeded=True) for b in DEFAULT_BANNERS]
        return sorted(rows, key=lambda b: (int(b.get("order") or 0), b.get("title", "")))

    @router.get("/banners")
    def banners(user: Dict[str, Any] = Depends(require_user)):
        if not feature_on_for(feature_config(srv), "home_banners", user):
            return {"success": True, "banners": []}
        t = today()
        live = []
        for b in all_banners():
            if not b.get("active", True):
                continue
            st, en = parse_day(b.get("starts_on")), parse_day(b.get("ends_on"))
            if (st and t < st) or (en and t > en):
                continue
            live.append({k: b.get(k) for k in ("id", "title", "subtitle", "cta", "route", "tone", "glyph", "order")})
        return {"success": True, "banners": live}

    @router.get("/admin/banners")
    def admin_banners(user: Dict[str, Any] = Depends(require_admin)):
        return {"success": True, "banners": all_banners()}

    @router.post("/admin/banners")
    def admin_create_banner(body: BannerBody, user: Dict[str, Any] = Depends(require_admin)):
        if not srv.list_fallback_records_by_type(T_BANNERS):   # first edit: materialise the defaults so they stay editable
            for b in DEFAULT_BANNERS:
                srv.save_fallback_record(T_BANNERS, dict(b, employee_id="admin_config", active=True, starts_on="", ends_on="", created_at=now_iso(), updated_at=now_iso()))
        row = {"id": f"bn_{uuid.uuid4().hex[:10]}", "employee_id": "admin_config", **body.dict(), "route": safe_route(body.route),
               "title": body.title.strip()[:60], "subtitle": body.subtitle.strip()[:120], "cta": body.cta.strip()[:20] or "Open",
               "created_at": now_iso(), "updated_at": now_iso()}
        srv.save_fallback_record(T_BANNERS, row)
        return {"success": True, "banner": row}

    @router.put("/admin/banners/{banner_id}")
    def admin_update_banner(banner_id: str, body: BannerBody, user: Dict[str, Any] = Depends(require_admin)):
        row = srv.get_fallback_record(T_BANNERS, banner_id)
        if not row:
            seeded = next((b for b in DEFAULT_BANNERS if b["id"] == banner_id), None)
            if not seeded:
                raise HTTPException(status_code=404, detail="Banner not found")
            for b in DEFAULT_BANNERS:
                if not srv.get_fallback_record(T_BANNERS, b["id"]):
                    srv.save_fallback_record(T_BANNERS, dict(b, employee_id="admin_config", active=True, starts_on="", ends_on="", created_at=now_iso()))
            row = srv.get_fallback_record(T_BANNERS, banner_id) or dict(seeded)
        row.update({**body.dict(), "route": safe_route(body.route), "title": body.title.strip()[:60], "subtitle": body.subtitle.strip()[:120], "updated_at": now_iso()})
        srv.save_fallback_record(T_BANNERS, row)
        return {"success": True, "banner": row}

    # ------------------------------------------------------------------ app mode (demo vs live)
    @router.get("/me/mode")
    def me_mode(user: Dict[str, Any] = Depends(require_user)):
        demo = is_demo_user(srv, user)
        cfg = feature_config(srv)
        return {
            "success": True,
            "demo": demo,
            # Lending partner shown on Early Salary disclosures and the Key Facts Statement (env LENDER_NAME / LENDER_TYPE).
            "lender": {"name": _os.environ.get("LENDER_NAME", "").strip(), "type": _os.environ.get("LENDER_TYPE", "RBI-registered NBFC").strip()},
            "enabled": {k: feature_on_for(cfg, k, user) for k in FEATURES},
            "features": {
                "bill_payments": provider_live(srv, "bbps") or demo,
                "bill_payments_live": provider_live(srv, "bbps"),
                "pixel_referral": False,      # needs the HDFC Bank referral agreement
                "document_ocr": False,        # needs an approved OCR provider
                "digilocker_import": False,   # KYC DigiLocker exists; locker import needs partner access
                "account_aggregator": False,
            },
        }

    # ------------------------------------------------------------------ activity + receipts
    @router.get("/activity/{employee_id}")
    def activity(employee_id: str, limit: int = Query(200, ge=1, le=500), user: Dict[str, Any] = Depends(require_user)):
        assert_feature(srv, user, "activity_receipts")
        srv.assert_employee_access(employee_id, user)
        items: List[Dict[str, Any]] = []
        for kind, (table, _, _) in ACTIVITY_SOURCES.items():
            if kind == "bill":
                rows = safe_rows(lambda: supabase.table(table).select("*").eq("employee_id", employee_id).limit(limit).execute().data)
                rows += [p for p in getattr(srv, "BBPS_MEMORY_PAYMENTS", {}).values() if p.get("employee_id") == employee_id]
            else:
                rows = safe_rows(lambda t=table: supabase.table(t).select("*").eq("employee_id", employee_id).limit(limit).execute().data)
            for row in rows:
                if kind == "expense":
                    row = srv.normalize_expense(dict(row))
                items.append(activity_row(kind, row))
        seen: Set[Tuple[str, str]] = set()
        unique = []
        for item in items:
            key = (item["kind"], item["id"])
            if key in seen:
                continue
            seen.add(key)
            unique.append(item)
        unique.sort(key=lambda r: r.get("date") or "", reverse=True)
        return {"success": True, "items": unique[:limit]}

    @router.get("/receipt/{kind}/{record_id}")
    def receipt(kind: str, record_id: str, user: Dict[str, Any] = Depends(require_user)):
        if kind not in ACTIVITY_SOURCES:
            raise HTTPException(status_code=404, detail="Unknown receipt type")
        table = ACTIVITY_SOURCES[kind][0]
        if kind == "bill":
            row = srv.fetch_from_table_or_memory(table, record_id, getattr(srv, "BBPS_MEMORY_PAYMENTS", {}))
        else:
            rows = safe_rows(lambda: supabase.table(table).select("*").eq("id", record_id).limit(1).execute().data)
            row = rows[0] if rows else None
        if not row:
            raise HTTPException(status_code=404, detail="Record not found")
        srv.assert_employee_access(str(row.get("employee_id") or ""), user)
        if kind == "expense":
            row = srv.normalize_expense(dict(row))
        summary = activity_row(kind, row)
        return {"success": True, "receipt": {**summary, "fields": receipt_fields(kind, row), "generated_at": now_iso()}}

    # ------------------------------------------------------------------ support tickets
    def load_ticket(ticket_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
        ticket = srv.get_fallback_record(T_TICKETS, ticket_id)
        if not ticket:
            raise HTTPException(status_code=404, detail="Ticket not found")
        if user.get("role") != "admin" and ticket.get("employee_id") != owner_id(user):
            raise HTTPException(status_code=404, detail="Ticket not found")
        return ticket

    @router.post("/support/tickets")
    def create_ticket(body: TicketCreate, user: Dict[str, Any] = Depends(require_user)):
        assert_feature(srv, user, "support_tickets")
        subject, description = body.subject.strip(), body.description.strip()
        if len(subject) < 4 or len(description) < 10:
            raise HTTPException(status_code=400, detail="Please add a subject (4+ characters) and describe the issue (10+ characters).")
        ticket_id = f"tkt_{uuid.uuid4().hex[:12]}"
        ticket = {
            "id": ticket_id,
            "employee_id": owner_id(user),
            "number": f"TKT-{datetime.utcnow().strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}",
            "subject": subject[:120],
            "category": body.category[:40],
            "related_ref": body.related_ref[:80],
            "status": "open",
            "messages": [{"from": "you", "text": description[:4000], "at": now_iso()}],
            "created_at": now_iso(),
            "updated_at": now_iso(),
        }
        srv.save_fallback_record(T_TICKETS, ticket)
        email_ticket_to_support(srv, ticket, user)
        return {"success": True, "ticket": ticket}

    @router.get("/support/tickets")
    def my_tickets(user: Dict[str, Any] = Depends(require_user)):
        assert_feature(srv, user, "support_tickets")
        return {"success": True, "tickets": srv.list_fallback_records(T_TICKETS, owner_id(user))}

    @router.get("/support/tickets/{ticket_id}")
    def get_ticket(ticket_id: str, user: Dict[str, Any] = Depends(require_user)):
        return {"success": True, "ticket": load_ticket(ticket_id, user)}

    @router.post("/support/tickets/{ticket_id}/messages")
    def add_ticket_message(ticket_id: str, body: TicketMessage, user: Dict[str, Any] = Depends(require_user)):
        ticket = load_ticket(ticket_id, user)
        text = body.text.strip()
        if not text:
            raise HTTPException(status_code=400, detail="Message is empty")
        sender = "support" if user.get("role") == "admin" else "you"
        ticket.setdefault("messages", []).append({"from": sender, "text": text[:4000], "at": now_iso()})
        if sender == "support":
            ticket["status"] = "in_progress" if ticket.get("status") == "open" else ticket.get("status")
            notify(ticket.get("employee_id", ""), "Support replied", ticket.get("subject", ""), f"/support-ticket?id={ticket_id}", "support")
        elif ticket.get("status") == "resolved":
            ticket["status"] = "open"
        ticket["updated_at"] = now_iso()
        srv.save_fallback_record(T_TICKETS, ticket)
        return {"success": True, "ticket": ticket}

    @router.post("/support/tickets/{ticket_id}/status")
    def set_ticket_status(ticket_id: str, status: str = Query(...), user: Dict[str, Any] = Depends(require_user)):
        ticket = load_ticket(ticket_id, user)
        if status not in ("open", "in_progress", "resolved"):
            raise HTTPException(status_code=400, detail="Unknown status")
        if user.get("role") != "admin" and status == "in_progress":
            raise HTTPException(status_code=403, detail="Only support can set this status")
        ticket["status"] = status
        ticket["updated_at"] = now_iso()
        srv.save_fallback_record(T_TICKETS, ticket)
        return {"success": True, "ticket": ticket}

    @router.get("/admin/support/tickets")
    def admin_tickets(user: Dict[str, Any] = Depends(require_admin)):
        return {"success": True, "tickets": srv.list_fallback_records_by_type(T_TICKETS)}

    # ------------------------------------------------------------------ preferences + consents
    @router.get("/notification-preferences")
    def get_prefs(user: Dict[str, Any] = Depends(require_user)):
        saved = srv.get_fallback_record(T_NOTIF_PREFS, f"notif_prefs_{owner_id(user)}") or {}
        prefs = json.loads(json.dumps(DEFAULT_NOTIF_PREFS))
        prefs["channels"].update({k: bool(v) for k, v in (saved.get("channels") or {}).items() if k in prefs["channels"]})
        prefs["topics"].update({k: bool(v) for k, v in (saved.get("topics") or {}).items() if k in prefs["topics"]})
        return {"success": True, "preferences": prefs, "updated_at": saved.get("updated_at", "")}

    @router.put("/notification-preferences")
    def put_prefs(body: PrefsUpdate, user: Dict[str, Any] = Depends(require_user)):
        current = get_prefs(user)["preferences"]
        current["channels"].update({k: bool(v) for k, v in body.channels.items() if k in current["channels"]})
        current["topics"].update({k: bool(v) for k, v in body.topics.items() if k in current["topics"]})
        row = {"id": f"notif_prefs_{owner_id(user)}", "employee_id": owner_id(user), **current, "updated_at": now_iso()}
        srv.save_fallback_record(T_NOTIF_PREFS, row)
        return {"success": True, "preferences": current, "updated_at": row["updated_at"]}

    @router.get("/consents")
    def consents(user: Dict[str, Any] = Depends(require_user)):
        oid = owner_id(user)
        items: List[Dict[str, Any]] = []
        try:
            rec = srv.get_credit_record(oid) if user.get("employee_id") else {}
        except Exception:
            rec = {}
        if rec.get("consent_at"):
            items.append({
                "key": "credit_check", "title": "Credit bureau check (CRIF)",
                "text": rec.get("consent_text", ""), "given_at": rec.get("consent_at", ""),
                "active": True, "can_withdraw": False,
                "note": "Given each time you run an eligibility check. It is used only for that check.",
            })
        for app in srv.list_fallback_records(T_PIXEL, oid):
            items.append({
                "key": f"pixel_{app.get('reference')}", "title": f"HDFC Bank {app.get('product_name', 'PIXEL')} referral ({app.get('reference')})",
                "text": "Share my name, mobile number, email, employment type and income range with HDFC Bank for this card. HDFC Bank may contact me. I read the card's terms.",
                "given_at": (app.get("consent") or {}).get("at", app.get("created_at", "")), "active": True, "can_withdraw": False,
                "note": "Used once to refer you to HDFC Bank for this application.",
            })
        saved = srv.get_fallback_record(T_APP_CONSENTS, f"consents_{oid}") or {}
        values = saved.get("values") or {}
        for key, title in APP_CONSENT_KEYS.items():
            entry = values.get(key) or {}
            items.append({
                "key": key, "title": title, "text": title,
                "given_at": entry.get("at", ""), "active": bool(entry.get("value", False)),
                "can_withdraw": True, "note": "",
            })
        return {"success": True, "consents": items, "history": saved.get("history", [])[-50:]}

    @router.put("/consents")
    def update_consent(body: ConsentUpdate, user: Dict[str, Any] = Depends(require_user)):
        if body.key not in APP_CONSENT_KEYS:
            raise HTTPException(status_code=400, detail="This consent cannot be changed here")
        oid = owner_id(user)
        saved = srv.get_fallback_record(T_APP_CONSENTS, f"consents_{oid}") or {"id": f"consents_{oid}", "employee_id": oid, "values": {}, "history": []}
        saved.setdefault("values", {})[body.key] = {"value": body.value, "at": now_iso()}
        saved.setdefault("history", []).append({"key": body.key, "value": body.value, "at": now_iso()})
        saved["updated_at"] = now_iso()
        srv.save_fallback_record(T_APP_CONSENTS, saved)
        return consents(user)

    # ------------------------------------------------------------------ approvals: shared lookups
    def my_received_delegations(keys: Set[str]) -> List[Dict[str, Any]]:
        return [d for d in srv.list_fallback_records_by_type(T_DELEGATIONS) if str(d.get("to_employee_id") or "") in keys]

    def employees_reporting_to(keys: Set[str]) -> List[Dict[str, Any]]:
        if not keys:
            return []
        return safe_rows(lambda: supabase.table("users").select("id,employee_id,name,supervisor_id,employer_id").eq("role", "employee").in_("supervisor_id", list(keys)).execute().data)

    def pending_supervisor_expenses(keys: Set[str]) -> List[Dict[str, Any]]:
        reports = employees_reporting_to(keys)
        names = {r.get("employee_id"): r.get("name", "") for r in reports}
        ids = [r.get("employee_id") for r in reports if r.get("employee_id")]
        rows: Dict[str, Dict[str, Any]] = {}
        if ids:
            for row in safe_rows(lambda: supabase.table("expenses").select(srv.EXPENSE_SELECT).eq("status", "pending_supervisor").in_("employee_id", ids).execute().data):
                rows[row["id"]] = row
        for key in keys:
            for row in safe_rows(lambda k=key: supabase.table("expenses").select(srv.EXPENSE_SELECT).eq("status", "pending_supervisor").contains("details", {"supervisor_id": k}).execute().data):
                rows[row["id"]] = row
        out = []
        for row in rows.values():
            exp = srv.normalize_expense(dict(row))
            exp["employee_name"] = names.get(exp.get("employee_id")) or (exp.get("details") or {}).get("employee_name", "")
            out.append(exp)
        return out

    def load_expense(expense_id: str) -> Dict[str, Any]:
        rows = safe_rows(lambda: supabase.table("expenses").select(srv.EXPENSE_SELECT).eq("id", expense_id).limit(1).execute().data)
        if not rows:
            raise HTTPException(status_code=404, detail="Expense not found")
        return srv.normalize_expense(dict(rows[0]))

    def supervisor_key_for(expense: Dict[str, Any]) -> str:
        details = expense.get("details") or {}
        key = details.get("supervisor_id") or ""
        if not key:
            emp = srv.get_employee_for_access(expense.get("employee_id", "")) or {}
            key = emp.get("supervisor_id") or ""
        return str(key)

    def expense_events(expense: Dict[str, Any]) -> List[Dict[str, Any]]:
        return [e for e in srv.list_fallback_records(T_APPROVAL_LOG, expense.get("employee_id", "")) if e.get("subject_id") == expense.get("id")]

    def log_event(claimant: str, subject_type: str, subject_id: str, action: str, user: Dict[str, Any], remarks: str, via: str = "") -> Dict[str, Any]:
        event = {
            "id": f"alog_{uuid.uuid4().hex[:14]}",
            "employee_id": claimant,
            "subject_type": subject_type,
            "subject_id": subject_id,
            "action": action,
            "actor_id": owner_id(user),
            "actor_role": user.get("role", ""),
            "via": via,
            "remarks": remarks[:1000],
            "at": now_iso(),
            "created_at": now_iso(),
        }
        srv.save_fallback_record(T_APPROVAL_LOG, event)
        return event

    def assert_can_view_expense(expense: Dict[str, Any], user: Dict[str, Any]) -> None:
        try:
            srv.assert_employee_access(expense.get("employee_id", ""), user)
            return
        except HTTPException:
            pass
        keys = actor_keys(user)
        ok, how = can_decide("", supervisor_key_for(expense), keys, my_received_delegations(keys), today())
        if not ok:
            raise HTTPException(status_code=403, detail="Access denied")

    # ------------------------------------------------------------------ approvals: endpoints
    @router.get("/approvals/inbox")
    def inbox(user: Dict[str, Any] = Depends(require_user)):
        keys = actor_keys(user)
        delegations = [d for d in my_received_delegations(keys) if is_delegation_active(d, today())]
        items: List[Dict[str, Any]] = []
        for exp in pending_supervisor_expenses(keys):
            exp["approval_via"] = "direct"
            items.append(exp)
        for d in delegations:
            for exp in pending_supervisor_expenses(delegation_from_keys(d)):
                exp["approval_via"] = f"delegated:{d.get('id')}"
                exp["delegated_from_name"] = d.get("from_name", "")
                items.append(exp)
        seen: Set[str] = set()
        expenses = []
        history_cache: Dict[str, List[Dict[str, Any]]] = {}
        for exp in items:
            if exp["id"] in seen or str(exp.get("employee_id")) in keys:
                continue
            seen.add(exp["id"])
            claimant = exp.get("employee_id", "")
            if claimant not in history_cache:
                history_cache[claimant] = [srv.normalize_expense(dict(r)) for r in safe_rows(lambda c=claimant: supabase.table("expenses").select(srv.EXPENSE_SELECT).eq("employee_id", c).limit(300).execute().data)]
            exp["possible_duplicates"] = find_possible_duplicates(exp, history_cache[claimant])
            timeline = build_expense_timeline(exp, expense_events(exp))
            exp["waiting_on_claimant"] = timeline["waiting_on_claimant"]
            expenses.append(exp)
        expenses.sort(key=lambda e: e.get("submitted_at") or "", reverse=True)

        delegated_from = {k for d in delegations for k in delegation_from_keys(d)}
        prespend = []
        for req in srv.list_fallback_records_by_type(T_PRESPEND):
            if req.get("status") != "pending" or str(req.get("employee_id")) in keys:
                continue
            sup = str(req.get("supervisor_id") or "")
            if sup in keys or sup in delegated_from:
                prespend.append(req)
        return {"success": True, "expenses": expenses, "prespend": prespend, "counts": {"expenses": len(expenses), "prespend": len(prespend)}}

    @router.post("/approvals/expense/{expense_id}/decide")
    def decide_expense(expense_id: str, body: DecideRequest, user: Dict[str, Any] = Depends(require_user)):
        action = body.action
        remarks = body.remarks.strip()
        if action not in ("approved", "rejected", "clarify", "return"):
            raise HTTPException(status_code=400, detail="Action must be approved, rejected, clarify or return")
        if action in ("rejected", "clarify", "return") and not remarks:
            raise HTTPException(status_code=400, detail="Please add a note for the employee")
        expense = load_expense(expense_id)
        if expense.get("status") != "pending_supervisor":
            raise HTTPException(status_code=400, detail="This claim is not waiting for manager review")
        keys = actor_keys(user)
        ok, how = can_decide(expense.get("employee_id", ""), supervisor_key_for(expense), keys, my_received_delegations(keys), today())
        if not ok:
            raise HTTPException(status_code=403, detail="You cannot approve your own claim" if how == "self" else "This claim is not assigned to you")
        claimant = expense.get("employee_id", "")
        claim_no = expense.get("claim_number") or "your claim"

        if action in ("clarify", "return"):
            assert_feature(srv, user, "approvals_plus")
            event = log_event(claimant, "expense", expense_id, action, user, remarks, how)
            label = "needs more information" if action == "clarify" else "was returned for correction"
            notify(claimant, f"Claim {label}", f"{claim_no}: {remarks[:120]}", f"/expense-timeline?id={expense_id}", "expenses")
            return {"success": True, "event": event, "timeline": build_expense_timeline(expense, expense_events(expense))}

        details = dict(expense.get("details") or {})
        details.update({
            "supervisor_status": action,
            "supervisor_remarks": remarks,
            "supervisor_reviewed_at": now_iso(),
            "supervisor_acted_by": owner_id(user),
            "supervisor_acted_via": how,
        })
        update = {"status": "pending_employer" if action == "approved" else "rejected", "reviewed_at": now_iso(), "details": json.dumps(details)}
        try:
            res = supabase.table("expenses").update(update).eq("id", expense_id).eq("status", "pending_supervisor").execute()
        except Exception as exc:
            logger.warning("v2 decide full update failed, retrying minimal: %s", exc)
            res = supabase.table("expenses").update({"status": update["status"], "reviewed_at": update["reviewed_at"]}).eq("id", expense_id).eq("status", "pending_supervisor").execute()
        if not res.data:
            raise HTTPException(status_code=409, detail="This claim was already handled")
        updated = srv.normalize_expense(dict(res.data[0]))
        log_event(claimant, "expense", expense_id, action, user, remarks, how)
        notify(claimant, "Claim approved by manager" if action == "approved" else "Claim rejected", f"{claim_no}{': ' + remarks[:120] if remarks else ''}", f"/expense-timeline?id={expense_id}", "expenses")
        return {"success": True, "expense": updated, "timeline": build_expense_timeline(updated, expense_events(updated))}

    @router.post("/expenses/{expense_id}/respond")
    def respond(expense_id: str, body: RespondRequest, user: Dict[str, Any] = Depends(require_user)):
        expense = load_expense(expense_id)
        if user.get("role") != "employee" or user.get("employee_id") != expense.get("employee_id"):
            raise HTTPException(status_code=403, detail="Only the person who raised the claim can reply")
        message = body.message.strip()
        if not message:
            raise HTTPException(status_code=400, detail="Message is empty")
        event = log_event(expense["employee_id"], "expense", expense_id, "respond", user, message)
        notify(supervisor_key_for(expense), "Employee replied on a claim", f"{expense.get('claim_number', '')}: {message[:120]}", f"/approval-detail?id={expense_id}")
        return {"success": True, "event": event, "timeline": build_expense_timeline(expense, expense_events(expense))}

    @router.get("/expenses/{expense_id}/timeline")
    def timeline(expense_id: str, user: Dict[str, Any] = Depends(require_user)):
        expense = load_expense(expense_id)
        assert_can_view_expense(expense, user)
        claimant = expense.get("employee_id", "")
        history = [srv.normalize_expense(dict(r)) for r in safe_rows(lambda: supabase.table("expenses").select(srv.EXPENSE_SELECT).eq("employee_id", claimant).limit(300).execute().data)]
        keys = actor_keys(user)
        can_act = False
        if expense.get("status") == "pending_supervisor":
            can_act = can_decide(claimant, supervisor_key_for(expense), keys, my_received_delegations(keys), today())[0]
        return {
            "success": True,
            "expense": expense,
            "timeline": build_expense_timeline(expense, expense_events(expense)),
            "possible_duplicates": find_possible_duplicates(expense, history),
            "can_act": can_act,
            "is_claimant": user.get("employee_id") == claimant,
        }

    # pre-spend
    @router.post("/prespend")
    def create_prespend(body: PrespendCreate, user: Dict[str, Any] = Depends(require_user)):
        assert_feature(srv, user, "approvals_plus")
        if user.get("role") != "employee":
            raise HTTPException(status_code=403, detail="Only employees can raise pre-spend requests")
        if body.amount <= 0 or body.amount > MAX_PRESPEND_AMOUNT:
            raise HTTPException(status_code=400, detail=f"Amount must be between ₹1 and ₹{MAX_PRESPEND_AMOUNT:,}")
        if len(body.purpose.strip()) < 5:
            raise HTTPException(status_code=400, detail="Please describe the purpose (5+ characters)")
        employee = srv.get_employee_for_access(user.get("employee_id", "")) or {}
        sup = str(employee.get("supervisor_id") or "")
        if not sup:
            raise HTTPException(status_code=400, detail="Your manager mapping is not configured. Please ask HR to map your department or team.")
        row = {
            "id": f"pre_{uuid.uuid4().hex[:12]}",
            "employee_id": user["employee_id"],
            "employee_name": employee.get("name", ""),
            "employer_id": employee.get("employer_id", ""),
            "number": f"PRE-{datetime.utcnow().strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}",
            "category": body.category[:40],
            "amount": round(float(body.amount), 2),
            "purpose": body.purpose.strip()[:500],
            "expected_date": body.expected_date[:10],
            "supervisor_id": sup,
            "supervisor_name": employee.get("supervisor_name", ""),
            "status": "pending",
            "decision_remarks": "",
            "decided_at": "",
            "decided_by": "",
            "created_at": now_iso(),
            "updated_at": now_iso(),
        }
        srv.save_fallback_record(T_PRESPEND, row)
        notify(sup, "Pre-spend approval needed", f"{row['employee_name']} · ₹{row['amount']:,.0f} · {row['category']}", "/my-approvals")
        return {"success": True, "request": row}

    @router.get("/prespend/mine")
    def my_prespend(user: Dict[str, Any] = Depends(require_user)):
        return {"success": True, "requests": srv.list_fallback_records(T_PRESPEND, owner_id(user))}

    @router.post("/prespend/{request_id}/decide")
    def decide_prespend(request_id: str, body: DecideRequest, user: Dict[str, Any] = Depends(require_user)):
        if body.action not in ("approved", "rejected"):
            raise HTTPException(status_code=400, detail="Action must be approved or rejected")
        req = srv.get_fallback_record(T_PRESPEND, request_id)
        if not req:
            raise HTTPException(status_code=404, detail="Request not found")
        if req.get("status") != "pending":
            raise HTTPException(status_code=409, detail="This request was already handled")
        if body.action == "rejected" and not body.remarks.strip():
            raise HTTPException(status_code=400, detail="Please add a note for the employee")
        keys = actor_keys(user)
        ok, how = can_decide(req.get("employee_id", ""), str(req.get("supervisor_id") or ""), keys, my_received_delegations(keys), today())
        if not ok:
            raise HTTPException(status_code=403, detail="You cannot approve your own request" if how == "self" else "This request is not assigned to you")
        req.update({"status": body.action, "decision_remarks": body.remarks.strip()[:500], "decided_at": now_iso(), "decided_by": owner_id(user), "decided_via": how, "updated_at": now_iso()})
        srv.save_fallback_record(T_PRESPEND, req)
        log_event(req["employee_id"], "prespend", request_id, body.action, user, body.remarks.strip(), how)
        notify(req["employee_id"], f"Pre-spend request {body.action}", f"{req.get('number')} · ₹{req.get('amount', 0):,.0f}", "/my-requests", "expenses")
        return {"success": True, "request": req}

    # delegation
    @router.get("/approvals/colleagues")
    def colleagues(user: Dict[str, Any] = Depends(require_user)):
        employer_id = user.get("employer_id") or ""
        rows = srv.get_employer_employee_rows(employer_id, "employee_id,name,designation,department") if employer_id else []
        me = user.get("employee_id")
        return {"success": True, "colleagues": [
            {"employee_id": r.get("employee_id"), "name": r.get("name", ""), "designation": r.get("designation", ""), "department": r.get("department", "")}
            for r in rows if r.get("employee_id") and r.get("employee_id") != me
        ]}

    @router.get("/approvals/delegations")
    def list_delegations(user: Dict[str, Any] = Depends(require_user)):
        keys = actor_keys(user)
        given = srv.list_fallback_records(T_DELEGATIONS, owner_id(user))
        received = my_received_delegations(keys)
        t = today()
        for d in given + received:
            d["active"] = is_delegation_active(d, t)
        return {"success": True, "given": given, "received": received}

    @router.post("/approvals/delegations")
    def create_delegation(body: DelegationCreate, user: Dict[str, Any] = Depends(require_user)):
        assert_feature(srv, user, "approvals_plus")
        if user.get("role") != "employee":
            raise HTTPException(status_code=403, detail="Only managers in the employee app can delegate")
        starts, ends = parse_day(body.starts_on), parse_day(body.ends_on)
        if not starts or not ends or ends < starts:
            raise HTTPException(status_code=400, detail="Choose a valid start and end date")
        if ends < today():
            raise HTTPException(status_code=400, detail="The end date is in the past")
        if (ends - starts).days > MAX_DELEGATION_DAYS:
            raise HTTPException(status_code=400, detail=f"Delegation can last at most {MAX_DELEGATION_DAYS} days")
        if body.to_employee_id in actor_keys(user):
            raise HTTPException(status_code=400, detail="You cannot delegate to yourself")
        target = srv.get_employee_for_access(body.to_employee_id) or {}
        if not target or (target.get("employer_id") or "") != (user.get("employer_id") or ""):
            raise HTTPException(status_code=400, detail="Choose a colleague from your company")
        me = srv.get_employee_for_access(user.get("employee_id", "")) or {}
        row = {
            "id": f"dlg_{uuid.uuid4().hex[:12]}",
            "employee_id": user["employee_id"],
            "from_keys": sorted(actor_keys(user)),
            "from_name": me.get("name", ""),
            "to_employee_id": body.to_employee_id,
            "to_name": target.get("name", ""),
            "starts_on": starts.isoformat(),
            "ends_on": ends.isoformat(),
            "note": body.note.strip()[:300],
            "revoked_at": "",
            "created_at": now_iso(),
            "updated_at": now_iso(),
        }
        srv.save_fallback_record(T_DELEGATIONS, row)
        notify(body.to_employee_id, "You can now approve on someone's behalf", f"{row['from_name']} delegated approvals to you until {row['ends_on']}", "/my-approvals")
        return {"success": True, "delegation": row}

    @router.delete("/approvals/delegations/{delegation_id}")
    def revoke_delegation(delegation_id: str, user: Dict[str, Any] = Depends(require_user)):
        row = srv.get_fallback_record(T_DELEGATIONS, delegation_id)
        if not row or row.get("employee_id") != owner_id(user):
            raise HTTPException(status_code=404, detail="Delegation not found")
        row["revoked_at"] = now_iso()
        row["updated_at"] = now_iso()
        srv.save_fallback_record(T_DELEGATIONS, row)
        return {"success": True, "delegation": row}

    # ------------------------------------------------------------------ HDFC Bank PIXEL referral (My Card)
    @router.get("/pixel/applications")
    def pixel_list(user: Dict[str, Any] = Depends(require_user)):
        return {"success": True, "applications": srv.list_fallback_records(T_PIXEL, owner_id(user))}

    @router.post("/pixel/referral")
    def pixel_referral(body: PixelReferral, user: Dict[str, Any] = Depends(require_user)):
        assert_feature(srv, user, "pixel")
        if body.product not in PIXEL_PRODUCTS:
            raise HTTPException(status_code=400, detail="Choose PIXEL Play or PIXEL Go")
        if body.network not in ("RuPay", "Visa"):
            raise HTTPException(status_code=400, detail="Choose RuPay or Visa")
        missing = [k for k in PIXEL_CONSENTS if not body.consents.get(k)]
        if missing:
            raise HTTPException(status_code=400, detail="Please give all three consents to continue to HDFC Bank")
        oid = owner_id(user)
        mine = srv.list_fallback_records(T_PIXEL, oid)
        recent = [a for a in mine if a.get("product") == body.product and a.get("status") not in ("declined", "delivered")
                  and (parse_day(a.get("created_at")) or date.min) >= today() - timedelta(days=30)]
        if recent and not body.force:
            raise HTTPException(status_code=409, detail=f"You already started a {PIXEL_PRODUCTS[body.product]} referral ({recent[0].get('reference')}) in the last 30 days.")
        ref = "ARH-PX-" + uuid.uuid4().hex[:8].upper()
        row = {
            "id": f"px_{uuid.uuid4().hex[:12]}",
            "employee_id": oid,
            "reference": ref,
            "product": body.product,
            "product_name": PIXEL_PRODUCTS[body.product],
            "network": body.network,
            "model": "referral",
            "issuer": "HDFC Bank Limited",
            "status": "initiated",
            "eligibility": {k: v for k, v in (body.eligibility or {}).items() if k in ("age", "employment", "income", "result")},
            "consent": {"items": sorted(PIXEL_CONSENTS), "text_version": "pixel-referral-1", "at": now_iso()},
            "events": [{"s": "initiated", "at": now_iso(), "src": "This app"}],
            "created_at": now_iso(),
            "updated_at": now_iso(),
        }
        srv.save_fallback_record(T_PIXEL, row)
        return {"success": True, "application": row, "official_url": PIXEL_OFFICIAL_URL}

    @router.post("/pixel/applications/{app_id}/status")
    def pixel_status(app_id: str, body: PixelStatus, user: Dict[str, Any] = Depends(require_user)):
        row = srv.get_fallback_record(T_PIXEL, app_id)
        if not row or row.get("employee_id") != owner_id(user):
            raise HTTPException(status_code=404, detail="Application not found")
        if body.status not in PIXEL_STATUSES:
            raise HTTPException(status_code=400, detail="Unknown status")
        row["status"] = body.status
        row.setdefault("events", []).append({"s": body.status, "at": now_iso(), "src": "You (self-reported)"})
        row["updated_at"] = now_iso()
        srv.save_fallback_record(T_PIXEL, row)
        return {"success": True, "application": row}

    # ----------------------------------------------------------------------------- user documents
    def _doc_key(module: str, key: str) -> str:
        if module not in DOC_MODULES:
            raise HTTPException(status_code=404, detail="Unknown module")
        k = "".join(ch for ch in str(key) if ch.isalnum() or ch in "-_")[:64]
        if not k:
            raise HTTPException(status_code=400, detail="Invalid key")
        return k

    def _docs(module: str, user: Dict[str, Any]) -> List[Dict[str, Any]]:
        owner = owner_id(user)
        rows = srv.list_fallback_records(T_USERDOCS, owner) or []
        return [r for r in rows if r.get("module") == module and r.get("employee_id") == owner and not r.get("deleted")]

    def _legacy_goal(user: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        eid = owner_id(user)
        try:
            res = srv.supabase.table("wallet_goals").select("*").eq("employee_id", eid).order("updated_at", desc=True).limit(1).execute()
            return (res.data or [None])[0]
        except Exception:
            try:
                rows = srv.list_fallback_records("wallet_goals", eid) or []
                return rows[0] if rows else None
            except Exception:
                return None

    @router.get("/docs/{module}")
    def list_docs(module: str, user: Dict[str, Any] = Depends(require_user)):
        _doc_key(module, "x")
        items = _docs(module, user)
        imported = False
        if module == "goals" and not items:
            g = _legacy_goal(user)
            if g and float(g.get("target_amount") or 0) > 0:
                saved = float(g.get("saved_amount") or 0)
                data = {
                    "id": "legacy", "cat": "custom", "name": g.get("title") or "My goal", "target": float(g.get("target_amount") or 0),
                    "existing": 0, "start": str(g.get("created_at") or "")[:10], "date": str(g.get("target_date") or "")[:10], "freq": "monthly",
                    "status": "active", "contribs": ([{"id": "legacy-saved", "amt": saved, "date": str(g.get("updated_at") or "")[:10], "src": "Imported", "note": "Saved before"}] if saved > 0 else []),
                    "celebrated": [], "created": str(g.get("created_at") or "")[:10],
                }
                rec = {"id": f"goals:{owner_id(user)}:legacy", "employee_id": owner_id(user), "module": "goals", "key": "legacy", "data": data, "updated_at": now_iso()}
                srv.save_fallback_record(T_USERDOCS, rec)
                items = [rec]
                imported = True
        return {"success": True, "items": [dict(r.get("data") or {}, _key=r.get("key")) for r in items], "imported": imported}

    @router.put("/docs/{module}/{key}")
    def put_doc(module: str, key: str, body: UserDocBody, user: Dict[str, Any] = Depends(require_user)):
        k = _doc_key(module, key)
        if len(json.dumps(body.data, default=str)) > DOC_MAX_BYTES:
            raise HTTPException(status_code=413, detail="This item is too large")
        rec = {"id": f"{module}:{owner_id(user)}:{k}", "employee_id": owner_id(user), "module": module, "key": k, "data": body.data, "updated_at": now_iso()}
        srv.save_fallback_record(T_USERDOCS, rec)
        return {"success": True, "item": dict(body.data, _key=k)}

    @router.delete("/docs/{module}/{key}")
    def delete_doc(module: str, key: str, user: Dict[str, Any] = Depends(require_user)):
        k = _doc_key(module, key)
        rec_id = f"{module}:{owner_id(user)}:{k}"
        existing = srv.get_fallback_record(T_USERDOCS, rec_id)
        if not existing or existing.get("employee_id") != owner_id(user):
            raise HTTPException(status_code=404, detail="Not found")
        srv.save_fallback_record(T_USERDOCS, dict(existing, deleted=True, updated_at=now_iso()))
        return {"success": True}

    return router


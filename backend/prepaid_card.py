"""Advance Money prepaid card ("My Card").

Every employee gets one Advance Money prepaid card, opened automatically the first time they look at it.

Money rules (all enforced here, on the server):
  * The card is a ledger. Its balance is ALWAYS the sum of its own entries (never a stored number that two
    requests could overwrite). Each entry is a separate record with its own id.
  * Recharge moves money from the person's Advance Money balance (the wallet: approved reimbursements and
    completed top-ups) to the card. The wallet side is written as a completed "withdrawals" row named
    "Advance Money Card", so the wallet balance (both the database function and the older calculation)
    goes down by exactly the same amount. If the card entry cannot be saved, that row is set to "rejected",
    which gives the money straight back to the wallet.
  * Moving money back (card -> wallet) writes a completed wallet top-up marked "Advance Money Card".
  * Minimum recharge, maximum card balance and the KYC requirement are set by the admin.
  * Repeated taps (same idempotency key) never charge twice.

Spending:
  * Card payments at shops come from the card network partner (the company that issues the physical /
    virtual card). The partner asks this server to approve each payment at
    POST /api/v2/card/network/authorize (signed with CARD_NETWORK_SECRET). The server approves only if the
    card is active, the balance covers it and the limits set by Advance Money (category, monthly, single payment) allow it.
    The category comes from the shop's MCC code.
  * Until a partner is connected (CARD_NETWORK_SECRET not set) payments are not possible and the app says
    so. Nothing is ever charged without a real payment behind it.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
import uuid
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel

T_CARD = "prepaid_cards"
T_TXN = "prepaid_card_txns"
T_CFG = "prepaid_card_config"
CFG_ID = "prepaid_card_config"

# Spending categories for daily expenses. "limit" is the default monthly limit (0 = no limit, only the balance).
# MCC = the merchant category code the card network sends with every payment.
CATEGORIES: List[Dict[str, Any]] = [
    {"key": "food", "label": "Food & meals", "emoji": "🍽️", "limit": 8000, "mcc": ["5811", "5812", "5813", "5814", "5411", "5422", "5441", "5451", "5462", "5499"]},
    {"key": "fuel", "label": "Fuel", "emoji": "⛽", "limit": 6000, "mcc": ["5541", "5542", "5983", "5172"]},
    {"key": "travel", "label": "Travel", "emoji": "✈️", "limit": 9000, "mcc": ["4111", "4112", "4511", "4582", "4722", "3000-3299"]},
    {"key": "hotel", "label": "Hotel", "emoji": "🏨", "limit": 7000, "mcc": ["7011", "3501-3999"]},
    {"key": "taxi", "label": "Taxi", "emoji": "🚕", "limit": 3000, "mcc": ["4121", "4131", "4789", "7512", "7523"]},
    {"key": "mobile", "label": "Mobile & internet", "emoji": "📱", "limit": 2000, "mcc": ["4812", "4814", "4816", "4899"]},
    {"key": "office", "label": "Office expenses", "emoji": "🗂️", "limit": 4000, "mcc": ["5111", "5943", "5044", "5045", "5734", "5732", "7338"]},
    {"key": "ent", "label": "Business entertainment", "emoji": "🎟️", "limit": 3000, "mcc": ["7832", "7922", "7929", "7996", "7999"]},
    {"key": "medical", "label": "Medical reimbursement", "emoji": "💊", "limit": 1500, "mcc": ["5122", "5912", "8011", "8021", "8031", "8041", "8042", "8043", "8049", "8050", "8062", "8071", "8099"]},
    {"key": "benefit", "label": "Employee benefits", "emoji": "🎁", "limit": 1000, "mcc": []},
    {"key": "other", "label": "Other expenses", "emoji": "💳", "limit": 500, "mcc": []},
]
CAT_KEYS = [c["key"] for c in CATEGORIES]
CREDIT_TYPES = {"recharge", "refund", "reversal"}
DEBIT_TYPES = {"spend", "unload"}

DEFAULT_CONFIG = {
    "enabled": True,
    "min_recharge": 500,        # smallest recharge, in rupees
    "max_balance": 50000,       # most the card may hold, in rupees
    "require_kyc": True,        # KYC must be complete before the first recharge
    "monthly_limit": 50000,     # default monthly card spending limit for new cards, in rupees
    "per_txn_limit": 15000,     # default largest single payment, in rupees
    "budget": 45000,            # default monthly employer budget shown in Expense Management, in rupees
    "limits": {},               # default category limits (rupees) for new cards; missing = the built-in default
}
BLOCKED = ("blocked", "lost")
REQUEST_KINDS = {"physical": "Physical card", "replacement": "Replacement card"}

_locks: Dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _lock(eid: str) -> threading.Lock:
    with _locks_guard:
        if eid not in _locks:
            _locks[eid] = threading.Lock()
        return _locks[eid]


def _paise(v: Any) -> int:
    try:
        return int((Decimal(str(v or 0)) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except Exception:
        return 0


def _rs(p: int) -> float:
    return round(p / 100.0, 2)


def mcc_category(mcc: str) -> str:
    code = "".join(ch for ch in str(mcc or "") if ch.isdigit())[:4]
    if not code:
        return "other"
    n = int(code)
    for c in CATEGORIES:
        for m in c["mcc"]:
            if "-" in m:
                a, b = m.split("-")
                if int(a) <= n <= int(b):
                    return c["key"]
            elif m == code:
                return c["key"]
    return "other"


class RechargeBody(BaseModel):
    amount: float
    key: str = ""


class LimitsBody(BaseModel):
    limits: Optional[Dict[str, float]] = None
    monthly_limit: Optional[float] = None
    per_txn_limit: Optional[float] = None
    budget: Optional[float] = None


class ReqStatusBody(BaseModel):
    status: str
    note: str = ""


class RequestBody(BaseModel):
    kind: str
    note: str = ""


class FreezeBody(BaseModel):
    frozen: bool


class PayBody(BaseModel):
    category: str
    merchant: str
    amount: float
    key: str = ""


class AdminStatusBody(BaseModel):
    status: str
    reason: str = ""


class AdminConfigBody(BaseModel):
    enabled: Optional[bool] = None
    min_recharge: Optional[float] = None
    max_balance: Optional[float] = None
    require_kyc: Optional[bool] = None
    monthly_limit: Optional[float] = None
    per_txn_limit: Optional[float] = None
    budget: Optional[float] = None
    limits: Optional[Dict[str, float]] = None


def build_card_router(srv: Any) -> APIRouter:
    router = APIRouter(prefix="/v2")
    require_user = srv.require_user
    require_admin = srv.require_admin
    supabase = srv.supabase
    logger = srv.logger
    now_iso = srv.now_iso

    # ------------------------------------------------------------------ helpers
    def network_secret() -> str:
        return os.environ.get("CARD_NETWORK_SECRET", "").strip()

    def network_info() -> Dict[str, Any]:
        connected = bool(network_secret())
        return {
            "connected": connected,
            "partner": os.environ.get("CARD_NETWORK_PARTNER", "").strip() or ("Card network partner" if connected else ""),
            "message": "" if connected else "Shop payments with this card start once our card network partner is connected. You can already activate it, recharge it and move money back.",
        }

    def config() -> Dict[str, Any]:
        saved = srv.get_fallback_record(T_CFG, CFG_ID) or {}
        out = dict(DEFAULT_CONFIG)
        out["limits"] = {}
        for k in DEFAULT_CONFIG:
            if k in saved and saved[k] is not None:
                out[k] = saved[k]
        return out

    def owner(user: Dict[str, Any]) -> str:
        eid = str(user.get("employee_id") or "")
        if user.get("role") not in ("employee", "customer") or not eid:
            raise HTTPException(status_code=403, detail="My Card is for employee accounts.")
        return eid

    def employee_row(eid: str) -> Dict[str, Any]:
        try:
            return srv.get_employee_for_access(eid) or {}
        except Exception:
            return {}

    def card_number_id() -> str:
        return "AM " + " ".join("".join(str(secrets.randbelow(10)) for _ in range(4)) for _ in range(3))

    def default_limits() -> Dict[str, float]:
        saved = config().get("limits") or {}
        return {c["key"]: float(saved.get(c["key"], c["limit"])) for c in CATEGORIES}

    def card_limit(card: Dict[str, Any], key: str) -> float:
        lim = card.get("limits") or {}
        if key in lim:
            return float(lim[key] or 0)
        return float(default_limits().get(key, 0))

    def card_num(card: Dict[str, Any], key: str) -> float:
        v = card.get(key)
        return float(config()[key] if v is None else v)

    def get_card(eid: str, create: bool = True) -> Optional[Dict[str, Any]]:
        card = srv.get_fallback_record(T_CARD, f"card_{eid}")
        if card or not create:
            return card
        emp = employee_row(eid)
        cfg = config()
        card = {
            "id": f"card_{eid}", "employee_id": eid,
            "holder": str(emp.get("name") or "").upper()[:40],
            "employer_id": emp.get("employer_id") or "", "employer_name": emp.get("employer_name") or emp.get("company_name") or "",
            "card_ref": card_number_id(), "status": "inactive", "status_reason": "",
            "limits": default_limits(),
            "monthly_limit": cfg["monthly_limit"], "per_txn_limit": cfg["per_txn_limit"], "budget": cfg["budget"],
            "requests": [],
            "network": {"last4": "", "expiry": "", "partner_ref": ""},
            "balance": 0, "total_recharged": 0, "total_spent": 0, "month_spent": 0, "last_txn_at": "",
            "created_at": now_iso(), "updated_at": now_iso(),
        }
        srv.save_fallback_record(T_CARD, card)
        return card

    def txns(eid: str) -> List[Dict[str, Any]]:
        rows = srv.list_fallback_records(T_TXN, eid) or []
        rows = [r for r in rows if r.get("employee_id") == eid]
        rows.sort(key=lambda r: r.get("created_at") or "", reverse=True)
        return rows

    def balance_p(rows: List[Dict[str, Any]]) -> int:
        total = 0
        for r in rows:
            if r.get("status") != "done":
                continue
            p = int(r.get("amount_p") or 0)
            if r.get("type") in CREDIT_TYPES:
                total += p
            elif r.get("type") in DEBIT_TYPES:
                total -= p
        return total

    def month_key() -> str:
        return datetime.now(timezone.utc).strftime("%Y-%m")

    def month_spent_p(rows: List[Dict[str, Any]]) -> Dict[str, int]:
        mk = month_key()
        out = {k: 0 for k in CAT_KEYS}
        for r in rows:
            if r.get("status") != "done" or not str(r.get("created_at") or "").startswith(mk):
                continue
            cat = r.get("category") if r.get("category") in out else "other"
            if r.get("type") == "spend":
                out[cat] += int(r.get("amount_p") or 0)
            elif r.get("type") in ("refund", "reversal") and r.get("category"):
                out[cat] = max(0, out[cat] - int(r.get("amount_p") or 0))
        return out

    def public_txn(r: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": r.get("id"), "type": r.get("type"), "status": r.get("status"), "amount": _rs(int(r.get("amount_p") or 0)),
            "category": r.get("category") or "", "merchant": r.get("merchant") or "", "note": r.get("note") or "",
            "created_at": r.get("created_at"), "decline_reason": r.get("decline_reason") or "",
        }

    def snapshot(card: Dict[str, Any], rows: List[Dict[str, Any]]) -> Dict[str, Any]:
        done = [r for r in rows if r.get("status") == "done"]
        card["balance"] = _rs(balance_p(rows))
        card["total_recharged"] = _rs(sum(int(r.get("amount_p") or 0) for r in done if r.get("type") == "recharge"))
        card["total_spent"] = _rs(sum(int(r.get("amount_p") or 0) for r in done if r.get("type") == "spend"))
        card["month_spent"] = _rs(sum(month_spent_p(rows).values()))
        card["last_txn_at"] = rows[0].get("created_at") if rows else card.get("last_txn_at", "")
        card["updated_at"] = now_iso()
        try:
            srv.save_fallback_record(T_CARD, card)
        except Exception as exc:  # the ledger is the truth; the summary is only for the admin list
            logger.warning("Card summary not saved: %s", exc)
        return card

    def wallet_available_p(eid: str) -> int:
        try:
            return _paise(srv.get_wallet_summary(eid, label_prefix="card").get("available_balance"))
        except Exception as exc:
            logger.warning("Card: wallet balance unavailable: %s", exc)
            raise HTTPException(status_code=503, detail="Your Advance Money balance could not be read right now. Please try again.")

    def kyc_ok(eid: str) -> bool:
        try:
            return bool(srv.kyc_status_for(eid).get("complete"))
        except Exception:
            return False

    def card_view(eid: str, card: Dict[str, Any], rows: List[Dict[str, Any]], with_wallet: bool = True) -> Dict[str, Any]:
        cfg = config()
        spent = month_spent_p(rows)
        bal = balance_p(rows)
        cats = []
        for c in CATEGORIES:
            lim = _paise(card_limit(card, c["key"]))
            cats.append({"key": c["key"], "label": c["label"], "emoji": c["emoji"], "limit": _rs(lim),
                         "spent": _rs(spent[c["key"]]),
                         "available": _rs(max(0, min(bal, lim - spent[c["key"]])) if lim > 0 else max(0, bal))})
        view = {
            "card": {"holder": card.get("holder") or "", "card_ref": card.get("card_ref") or "", "status": card.get("status") or "active",
                     "status_reason": card.get("status_reason") or "", "last4": (card.get("network") or {}).get("last4") or "",
                     "expiry": (card.get("network") or {}).get("expiry") or "", "created_at": card.get("created_at"),
                     "employer_name": card.get("employer_name") or "",
                     "monthly_limit": card_num(card, "monthly_limit"), "per_txn_limit": card_num(card, "per_txn_limit"), "budget": card_num(card, "budget"),
                     "requests": (card.get("requests") or [])[-5:]},
            "balance": _rs(bal), "month_spent": _rs(sum(spent.values())),
            "categories": cats,
            "txns": [public_txn(r) for r in rows[:40]],
            "rules": {"min_recharge": cfg["min_recharge"], "max_balance": cfg["max_balance"], "require_kyc": cfg["require_kyc"], "enabled": cfg["enabled"]},
            "kyc_complete": kyc_ok(eid),
            "network": network_info(),
        }
        if with_wallet:
            try:
                view["wallet_available"] = _rs(wallet_available_p(eid))
            except HTTPException:
                view["wallet_available"] = None
        return view

    def find_txn(eid: str, tid: str) -> Optional[Dict[str, Any]]:
        rec = srv.get_fallback_record(T_TXN, tid)
        return rec if rec and rec.get("employee_id") == eid else None

    def clean_key(k: str) -> str:
        return "".join(ch for ch in str(k or "") if ch.isalnum() or ch in "-_")[:48]

    # ------------------------------------------------------------------ employee
    @router.get("/card")
    def my_card(user: Dict[str, Any] = Depends(require_user)):
        eid = owner(user)
        card = get_card(eid)
        rows = txns(eid)
        return {"success": True, **card_view(eid, card, rows)}

    @router.post("/card/recharge")
    def recharge(body: RechargeBody, user: Dict[str, Any] = Depends(require_user)):
        eid = owner(user)
        cfg = config()
        if not cfg["enabled"]:
            raise HTTPException(status_code=503, detail="My Card is switched off by Advance Money for now.")
        amt = _paise(body.amount)
        if amt <= 0:
            raise HTTPException(status_code=400, detail="Enter an amount.")
        if amt < _paise(cfg["min_recharge"]):
            raise HTTPException(status_code=400, detail=f"The smallest recharge is Rs. {int(cfg['min_recharge']):,}.")
        key = clean_key(body.key) or uuid.uuid4().hex[:16]
        tid = f"ctx_{eid}_r_{key}"
        with _lock(eid):
            prior = find_txn(eid, tid)
            if prior:
                rows = txns(eid)
                return {"success": True, "repeat": True, "txn": public_txn(prior), **card_view(eid, get_card(eid), rows)}
            card = get_card(eid)
            if card.get("status") in BLOCKED:
                raise HTTPException(status_code=403, detail="This card is blocked. Please contact support.")
            if cfg["require_kyc"] and not kyc_ok(eid):
                raise HTTPException(status_code=400, detail="Please complete your KYC (PAN, Aadhaar and selfie) before your first recharge.")
            rows = txns(eid)
            bal = balance_p(rows)
            if bal + amt > _paise(cfg["max_balance"]):
                room = max(0, _paise(cfg["max_balance"]) - bal)
                raise HTTPException(status_code=400, detail=f"Your card can hold up to Rs. {int(cfg['max_balance']):,}. You can add up to Rs. {_rs(room):,.0f} now.")
            avail = wallet_available_p(eid)
            if amt > avail:
                raise HTTPException(status_code=400, detail=f"Your Advance Money balance is Rs. {_rs(avail):,.2f}. Recharge a smaller amount, or add money to your balance first.")
            emp = employee_row(eid)
            wid = str(uuid.uuid4())
            ref = str(card.get("card_ref") or "")[-4:]
            try:
                supabase.table("withdrawals").insert({
                    "id": wid, "employee_id": eid, "employee_name": emp.get("name") or card.get("holder") or "",
                    "amount": _rs(amt), "bank_account": f"Card {ref}", "bank_name": "Advance Money Card", "ifsc_code": "",
                    "status": "completed", "request_date": now_iso(), "processed_date": now_iso(),
                    "remarks": "Moved to your Advance Money prepaid card",
                }).execute()
            except Exception as exc:
                logger.error("Card recharge: wallet debit failed: %s", exc)
                raise HTTPException(status_code=502, detail="The recharge could not be completed. Nothing was taken from your balance.")
            txn = {"id": tid, "employee_id": eid, "type": "recharge", "status": "done", "amount_p": amt, "amount": _rs(amt),
                   "source": "wallet", "wallet_ref": wid, "category": "", "merchant": "From Advance Money balance",
                   "created_at": now_iso(), "updated_at": now_iso()}
            try:
                srv.save_fallback_record(T_TXN, txn)
            except Exception as exc:
                logger.error("Card recharge: ledger save failed, returning money to wallet: %s", exc)
                try:
                    supabase.table("withdrawals").update({"status": "rejected", "remarks": "Card recharge failed, money returned to your balance"}).eq("id", wid).execute()
                except Exception as exc2:
                    logger.critical("Card recharge: could not return wallet money for %s (withdrawal %s): %s", eid, wid, exc2)
                raise HTTPException(status_code=502, detail="The recharge could not be completed. Your balance was not changed.")
            rows = [txn] + rows
            snapshot(card, rows)
        try:
            srv.notify_employee_safe(eid, title="Card recharged", body=f"Rs. {_rs(amt):,.2f} added to your Advance Money card.", category="wallet", deep_link="/my-card")
        except Exception:
            pass
        return {"success": True, "txn": public_txn(txn), **card_view(eid, card, rows)}

    @router.post("/card/unload")
    def unload(body: RechargeBody, user: Dict[str, Any] = Depends(require_user)):
        """Move money from the card back to the Advance Money balance."""
        eid = owner(user)
        amt = _paise(body.amount)
        if amt <= 0:
            raise HTTPException(status_code=400, detail="Enter an amount.")
        key = clean_key(body.key) or uuid.uuid4().hex[:16]
        tid = f"ctx_{eid}_u_{key}"
        with _lock(eid):
            prior = find_txn(eid, tid)
            card = get_card(eid)
            if prior:
                return {"success": True, "repeat": True, "txn": public_txn(prior), **card_view(eid, card, txns(eid))}
            rows = txns(eid)
            bal = balance_p(rows)
            if amt > bal:
                raise HTTPException(status_code=400, detail=f"Your card balance is Rs. {_rs(bal):,.2f}.")
            txn = {"id": tid, "employee_id": eid, "type": "unload", "status": "done", "amount_p": amt, "amount": _rs(amt),
                   "category": "", "merchant": "To Advance Money balance", "created_at": now_iso(), "updated_at": now_iso()}
            srv.save_fallback_record(T_TXN, txn)
            emp = employee_row(eid)
            try:
                supabase.table("wallet_topups").insert({
                    "id": str(uuid.uuid4()), "employee_id": eid, "employee_name": emp.get("name") or card.get("holder") or "",
                    "amount": _rs(amt), "payment_method": "advance_money_card", "status": "completed",
                    "note": "Moved back from your Advance Money card", "created_at": now_iso(),
                }).execute()
            except Exception as exc:
                logger.error("Card unload: wallet credit failed, undoing: %s", exc)
                txn["status"] = "failed"
                txn["decline_reason"] = "Could not move the money. Your card balance was not changed."
                txn["updated_at"] = now_iso()
                srv.save_fallback_record(T_TXN, txn)
                raise HTTPException(status_code=502, detail="The money could not be moved. Your card balance was not changed.")
            rows = [txn] + rows
            snapshot(card, rows)
        return {"success": True, "txn": public_txn(txn), **card_view(eid, card, rows)}

    # Limits are set by Advance Money (admin), not by the card holder: see PUT /admin/cards/{id}/limits.

    @router.post("/card/activate")
    def activate(user: Dict[str, Any] = Depends(require_user)):
        eid = owner(user)
        with _lock(eid):
            card = get_card(eid)
            if card.get("status") in BLOCKED:
                raise HTTPException(status_code=403, detail="This card is blocked. Request a replacement.")
            if card.get("status") == "inactive":
                card["status"] = "active"
                card["status_reason"] = ""
                card["activated_at"] = now_iso()
                card["updated_at"] = now_iso()
                srv.save_fallback_record(T_CARD, card)
        return {"success": True, **card_view(eid, card, txns(eid), with_wallet=False)}

    @router.post("/card/report-lost")
    def report_lost(user: Dict[str, Any] = Depends(require_user)):
        eid = owner(user)
        with _lock(eid):
            card = get_card(eid)
            card["status"] = "lost"
            card["status_reason"] = "Reported lost by you"
            card["updated_at"] = now_iso()
            srv.save_fallback_record(T_CARD, card)
        try:
            srv.notify_employee_safe(eid, title="Card blocked", body="Your Advance Money card was reported lost and is blocked. Your balance is safe; request a replacement in My Card.", category="wallet", deep_link="/my-card")
        except Exception:
            pass
        return {"success": True, **card_view(eid, card, txns(eid), with_wallet=False)}

    @router.post("/card/request")
    def card_request(body: RequestBody, user: Dict[str, Any] = Depends(require_user)):
        """Ask for a physical card or a replacement. Advance Money (admin) sees it in the Prepaid Cards tab."""
        eid = owner(user)
        if body.kind not in REQUEST_KINDS:
            raise HTTPException(status_code=400, detail="Choose a physical card or a replacement.")
        with _lock(eid):
            card = get_card(eid)
            reqs = list(card.get("requests") or [])
            if any(r.get("kind") == body.kind and r.get("status") == "requested" for r in reqs):
                raise HTTPException(status_code=400, detail="You have already asked for this. Advance Money will update you.")
            if body.kind == "replacement" and card.get("status") not in BLOCKED + ("frozen",):
                raise HTTPException(status_code=400, detail="A replacement is for a lost, blocked or damaged card. Freeze or report the card first.")
            reqs.append({"id": uuid.uuid4().hex[:10], "kind": body.kind, "label": REQUEST_KINDS[body.kind], "status": "requested",
                         "note": (body.note or "").strip()[:200], "at": now_iso()})
            card["requests"] = reqs[-20:]
            card["updated_at"] = now_iso()
            srv.save_fallback_record(T_CARD, card)
        return {"success": True, **card_view(eid, card, txns(eid), with_wallet=False)}

    @router.post("/card/freeze")
    def freeze(body: FreezeBody, user: Dict[str, Any] = Depends(require_user)):
        eid = owner(user)
        with _lock(eid):
            card = get_card(eid)
            if card.get("status") in BLOCKED:
                raise HTTPException(status_code=403, detail="This card is blocked. Please contact support.")
            if card.get("status") == "inactive":
                raise HTTPException(status_code=400, detail="Activate your card first.")
            card["status"] = "frozen" if body.frozen else "active"
            card["status_reason"] = "Frozen by you" if body.frozen else ""
            card["updated_at"] = now_iso()
            srv.save_fallback_record(T_CARD, card)
        return {"success": True, **card_view(eid, card, txns(eid), with_wallet=False)}

    def check_spend(eid: str, card: Dict[str, Any], rows: List[Dict[str, Any]], cat: str, amt: int) -> Optional[str]:
        st = card.get("status")
        if st == "inactive":
            return "Your card is not activated yet. Activate it in My Card."
        if st == "frozen":
            return "Your card is frozen. Unfreeze it in My Card to pay."
        if st in BLOCKED:
            return "This card is blocked."
        bal = balance_p(rows)
        if amt > bal:
            return f"Not enough balance. Your card has Rs. {_rs(bal):,.2f}."
        per = _paise(card_num(card, "per_txn_limit"))
        if per > 0 and amt > per:
            return f"A single payment can be up to Rs. {_rs(per):,.0f}."
        spent = month_spent_p(rows)
        mon = _paise(card_num(card, "monthly_limit"))
        if mon > 0 and sum(spent.values()) + amt > mon:
            return f"This is more than your monthly card limit (Rs. {_rs(max(0, mon - sum(spent.values()))):,.2f} left)."
        lim = _paise(card_limit(card, cat))
        if lim > 0:
            used = spent.get(cat, 0)
            if used + amt > lim:
                label = next((c["label"] for c in CATEGORIES if c["key"] == cat), cat)
                return f"This is more than your {label} limit for this month (Rs. {_rs(max(0, lim - used)):,.2f} left)."
        return None

    @router.post("/card/pay")
    def pay(body: PayBody, user: Dict[str, Any] = Depends(require_user)):
        """In-app payment from the card. Checks every rule first; the payment itself needs the card network partner."""
        eid = owner(user)
        cat = body.category if body.category in CAT_KEYS else "other"
        amt = _paise(body.amount)
        if amt <= 0 or not str(body.merchant or "").strip():
            raise HTTPException(status_code=400, detail="Enter where you are paying and the amount.")
        card = get_card(eid)
        rows = txns(eid)
        problem = check_spend(eid, card, rows, cat, amt)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        if not network_info()["connected"]:
            raise HTTPException(status_code=503, detail="Card payments start once our card network partner is connected. Nothing was charged and your balance is unchanged.")
        raise HTTPException(status_code=501, detail="Pay with your card at the shop's card machine or online checkout. The payment shows here as soon as it is approved.")

    # ------------------------------------------------------------------ card network partner (server to server)
    @router.post("/card/network/authorize")
    async def network_authorize(request: Request, x_card_signature: str = Header(default="")):
        """Called by the card network partner for each card payment, refund or reversal.
        Body: {"network_txn_id", "card_ref" or "employee_id", "amount", "mcc", "merchant", "kind": "debit"|"refund"|"reversal"}
        Header X-Card-Signature: hex HMAC-SHA256 of the raw body with CARD_NETWORK_SECRET."""
        secret = network_secret()
        if not secret:
            raise HTTPException(status_code=503, detail="Card network is not connected")
        raw = await request.body()
        expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, (x_card_signature or "").strip().lower()):
            raise HTTPException(status_code=401, detail="Bad signature")
        try:
            body = json.loads(raw or b"{}")
        except Exception:
            raise HTTPException(status_code=400, detail="Bad body")
        ntid = clean_key(body.get("network_txn_id"))
        eid = str(body.get("employee_id") or "")
        if not eid and body.get("card_ref"):
            ref = str(body.get("card_ref"))
            eid = next((c.get("employee_id") for c in srv.list_fallback_records_by_type(T_CARD) if c.get("card_ref") == ref or (c.get("network") or {}).get("partner_ref") == ref), "")
        if not ntid or not eid:
            return {"approved": False, "reason": "unknown_card"}
        kind = str(body.get("kind") or "debit")
        amt = _paise(body.get("amount"))
        if amt <= 0:
            return {"approved": False, "reason": "bad_amount"}
        cat = mcc_category(body.get("mcc"))
        tid = f"ctx_{eid}_n_{ntid}" + ("" if kind == "debit" else "_" + kind)
        with _lock(eid):
            prior = find_txn(eid, tid)
            if prior:
                return {"approved": prior.get("status") == "done", "reason": prior.get("decline_reason") or "", "id": tid}
            card = get_card(eid, create=False)
            if not card:
                return {"approved": False, "reason": "unknown_card"}
            rows = txns(eid)
            if kind in ("refund", "reversal"):
                txn = {"id": tid, "employee_id": eid, "type": kind, "status": "done", "amount_p": amt, "amount": _rs(amt), "category": cat,
                       "merchant": str(body.get("merchant") or "")[:80], "network_txn_id": ntid, "created_at": now_iso(), "updated_at": now_iso()}
                srv.save_fallback_record(T_TXN, txn)
                snapshot(card, [txn] + rows)
                return {"approved": True, "id": tid}
            problem = check_spend(eid, card, rows, cat, amt)
            txn = {"id": tid, "employee_id": eid, "type": "spend", "status": "declined" if problem else "done", "amount_p": amt, "amount": _rs(amt),
                   "category": cat, "mcc": str(body.get("mcc") or "")[:6], "merchant": str(body.get("merchant") or "")[:80],
                   "network_txn_id": ntid, "decline_reason": problem or "", "created_at": now_iso(), "updated_at": now_iso()}
            srv.save_fallback_record(T_TXN, txn)
            snapshot(card, [txn] + rows)
        try:
            if problem:
                srv.notify_employee_safe(eid, title="Card payment declined", body=problem, category="wallet", deep_link="/my-card")
            else:
                srv.notify_employee_safe(eid, title="Card payment", body=f"Rs. {_rs(amt):,.2f} at {txn['merchant'] or 'a shop'}.", category="wallet", deep_link="/my-card")
        except Exception:
            pass
        return {"approved": not problem, "reason": problem or "", "id": tid}

    # ------------------------------------------------------------------ admin
    @router.get("/admin/cards")
    def admin_cards(user: Dict[str, Any] = Depends(require_admin)):
        cards = srv.list_fallback_records_by_type(T_CARD) or []
        out = []
        for c in cards:
            out.append({k: c.get(k) for k in ("employee_id", "holder", "employer_id", "employer_name", "card_ref", "status", "status_reason",
                                               "balance", "total_recharged", "total_spent", "month_spent", "last_txn_at", "created_at")})
            out[-1]["open_requests"] = sum(1 for r in (c.get("requests") or []) if r.get("status") == "requested")
        out.sort(key=lambda c: c.get("last_txn_at") or c.get("created_at") or "", reverse=True)
        totals = {"cards": len(out), "active": sum(1 for c in out if c.get("status") == "active"),
                  "frozen": sum(1 for c in out if c.get("status") == "frozen"), "blocked": sum(1 for c in out if c.get("status") in BLOCKED),
                  "inactive": sum(1 for c in out if c.get("status") == "inactive"),
                  "requests": sum(int(c.get("open_requests") or 0) for c in out),
                  "balance": round(sum(float(c.get("balance") or 0) for c in out), 2),
                  "month_spent": round(sum(float(c.get("month_spent") or 0) for c in out), 2)}
        return {"success": True, "cards": out, "totals": totals, "config": config(), "network": network_info()}

    @router.get("/admin/cards/{employee_id}")
    def admin_card(employee_id: str, user: Dict[str, Any] = Depends(require_admin)):
        card = get_card(employee_id, create=False)
        if not card:
            raise HTTPException(status_code=404, detail="This employee has not opened My Card yet.")
        rows = txns(employee_id)
        card = snapshot(card, rows)
        view = card_view(employee_id, card, rows)
        view["txns"] = [public_txn(r) for r in rows[:200]]
        view["card"]["requests"] = card.get("requests") or []
        emp = employee_row(employee_id)
        view["employee"] = {"employee_id": employee_id, "name": emp.get("name") or card.get("holder"), "email": emp.get("email") or "",
                            "mobile": emp.get("mobile") or "", "employer_name": emp.get("employer_name") or card.get("employer_name") or ""}
        return {"success": True, **view}

    @router.post("/admin/cards/{employee_id}/status")
    def admin_card_status(employee_id: str, body: AdminStatusBody, user: Dict[str, Any] = Depends(require_admin)):
        if body.status not in ("active", "frozen", "blocked", "inactive"):
            raise HTTPException(status_code=400, detail="Status must be active, frozen, blocked or inactive")
        with _lock(employee_id):
            card = get_card(employee_id, create=False)
            if not card:
                raise HTTPException(status_code=404, detail="Card not found")
            card["status"] = body.status
            card["status_reason"] = (body.reason or "").strip()[:200] or ("Set by Advance Money" if body.status != "active" else "")
            card["updated_at"] = now_iso()
            srv.save_fallback_record(T_CARD, card)
        try:
            srv.notify_employee_safe(employee_id, title="My Card updated", body={"active": "Your card is active again.", "inactive": "Your card needs to be activated again in My Card.", "frozen": "Your card was frozen by Advance Money.", "blocked": "Your card was blocked. Please contact support."}[body.status], category="wallet", deep_link="/my-card")
        except Exception:
            pass
        return {"success": True, "status": card["status"]}

    def check_amount(v: Optional[float], label: str, hi: float = 500000) -> Optional[float]:
        if v is None:
            return None
        v = float(v)
        if v < 0 or v > hi:
            raise HTTPException(status_code=400, detail=f"{label} must be between Rs. 0 and Rs. {hi:,.0f}")
        return round(v, 2)

    def check_limits(d: Optional[Dict[str, float]]) -> Dict[str, float]:
        out = {}
        for k, v in (d or {}).items():
            if k in CAT_KEYS:
                out[k] = check_amount(v, "A category limit", 200000)
        return out

    @router.put("/admin/cards/{employee_id}/limits")
    def admin_card_limits(employee_id: str, body: LimitsBody, user: Dict[str, Any] = Depends(require_admin)):
        """Advance Money sets each card's limits: category limits, monthly card limit, largest single payment, employer budget."""
        with _lock(employee_id):
            card = get_card(employee_id, create=False)
            if not card:
                raise HTTPException(status_code=404, detail="Card not found")
            lim = dict(card.get("limits") or default_limits())
            lim.update(check_limits(body.limits))
            card["limits"] = lim
            for k, label in (("monthly_limit", "The monthly card limit"), ("per_txn_limit", "The single payment limit"), ("budget", "The monthly budget")):
                v = check_amount(getattr(body, k), label)
                if v is not None:
                    card[k] = v
            card["updated_at"] = now_iso()
            card["limits_by"] = str(user.get("sub") or "")
            srv.save_fallback_record(T_CARD, card)
        try:
            srv.notify_employee_safe(employee_id, title="Card limits updated", body="Advance Money updated your card's spending limits.", category="wallet", deep_link="/my-card")
        except Exception:
            pass
        return {"success": True, **card_view(employee_id, card, txns(employee_id), with_wallet=False)}

    @router.post("/admin/cards/{employee_id}/requests/{request_id}")
    def admin_card_request(employee_id: str, request_id: str, body: ReqStatusBody, user: Dict[str, Any] = Depends(require_admin)):
        if body.status not in ("approved", "dispatched", "declined"):
            raise HTTPException(status_code=400, detail="Status must be approved, dispatched or declined")
        with _lock(employee_id):
            card = get_card(employee_id, create=False)
            if not card:
                raise HTTPException(status_code=404, detail="Card not found")
            reqs = list(card.get("requests") or [])
            hit = next((r for r in reqs if r.get("id") == request_id), None)
            if not hit:
                raise HTTPException(status_code=404, detail="Request not found")
            hit["status"] = body.status
            hit["admin_note"] = (body.note or "").strip()[:200]
            hit["updated_at"] = now_iso()
            card["requests"] = reqs
            card["updated_at"] = now_iso()
            srv.save_fallback_record(T_CARD, card)
        try:
            srv.notify_employee_safe(employee_id, title=f"{hit.get('label') or 'Card request'}: {body.status}", body=hit["admin_note"] or "Advance Money updated your card request.", category="wallet", deep_link="/my-card")
        except Exception:
            pass
        return {"success": True, "request": hit}

    @router.get("/admin/card-config")
    def admin_card_config(user: Dict[str, Any] = Depends(require_admin)):
        return {"success": True, "config": config(), "network": network_info(), "categories": [{**{k: c[k] for k in ("key", "label", "emoji")}, "limit": default_limits()[c["key"]]} for c in CATEGORIES]}

    @router.put("/admin/card-config")
    def admin_set_card_config(body: AdminConfigBody, user: Dict[str, Any] = Depends(require_admin)):
        cfg = config()
        if body.min_recharge is not None:
            if not 1 <= body.min_recharge <= 100000:
                raise HTTPException(status_code=400, detail="Minimum recharge must be between Rs. 1 and Rs. 1,00,000")
            cfg["min_recharge"] = round(body.min_recharge, 2)
        if body.max_balance is not None:
            if not 100 <= body.max_balance <= 200000:
                raise HTTPException(status_code=400, detail="Maximum card balance must be between Rs. 100 and Rs. 2,00,000")
            cfg["max_balance"] = round(body.max_balance, 2)
        for k, label in (("monthly_limit", "The monthly card limit"), ("per_txn_limit", "The single payment limit"), ("budget", "The monthly budget")):
            v = check_amount(getattr(body, k), label)
            if v is not None:
                cfg[k] = v
        if body.limits is not None:
            cfg["limits"] = {**(cfg.get("limits") or {}), **check_limits(body.limits)}
        if cfg["min_recharge"] > cfg["max_balance"]:
            raise HTTPException(status_code=400, detail="Minimum recharge cannot be more than the maximum balance")
        if body.enabled is not None:
            cfg["enabled"] = bool(body.enabled)
        if body.require_kyc is not None:
            cfg["require_kyc"] = bool(body.require_kyc)
        srv.save_fallback_record(T_CFG, {"id": CFG_ID, "employee_id": "admin_config", **cfg, "updated_at": now_iso(), "updated_by": str(user.get("sub") or "")})
        return {"success": True, "config": cfg}

    return router

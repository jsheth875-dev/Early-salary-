from __future__ import annotations

from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File, Depends, Header, Request, Query
from fastapi.responses import Response, StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from supabase import create_client, Client
import os
import logging
import hashlib
import hmac
import secrets
import string
import base64
import json
import calendar
import zipfile
import jwt
import binascii
import html
import smtplib
import time
from decimal import Decimal, InvalidOperation
from pathlib import Path
from pydantic import BaseModel, Field
from email.message import EmailMessage
from typing import Any, Dict, List, Optional, Tuple
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from io import BytesIO
from urllib.parse import quote
from notification_engine import build_notification_router, send_employee_notification
# reportlab (PDF letters) is imported inside employer_letter_pdf only, so it doesn't slow every cold start.

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

SUPABASE_URL = os.environ['SUPABASE_URL']
SUPABASE_ANON_KEY = os.environ.get('SUPABASE_KEY', '')
SUPABASE_SERVICE_KEY = (
    os.environ.get('SUPABASE_SERVICE_ROLE_KEY')
    or os.environ.get('SUPABASE_SERVICE_KEY')
    or os.environ.get('SUPABASE_SERVICE_ROLE')
    or SUPABASE_ANON_KEY
)
supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)
SUPABASE_KEY_ROLE = "unknown"
SUPABASE_KEY_KIND = "legacy_jwt"
try:
    if SUPABASE_SERVICE_KEY.startswith("sb_publishable_"):
        SUPABASE_KEY_KIND = "publishable"
    elif SUPABASE_SERVICE_KEY.startswith("sb_secret_"):
        SUPABASE_KEY_KIND = "secret"
    else:
        key_payload = SUPABASE_SERVICE_KEY.split(".")[1]
        key_payload += "=" * (-len(key_payload) % 4)
        SUPABASE_KEY_ROLE = json.loads(base64.urlsafe_b64decode(key_payload.encode()).decode()).get("role", "unknown")
except (IndexError, ValueError, binascii.Error, json.JSONDecodeError):
    SUPABASE_KEY_ROLE = "unknown"
SUPABASE_HAS_SERVICE_ROLE = SUPABASE_KEY_ROLE == "service_role" or SUPABASE_KEY_KIND == "secret"

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)
if not SUPABASE_HAS_SERVICE_ROLE:
    logger.warning(
        "Supabase backend client is not using a service-role key; protected table reads may be blocked by RLS."
    )
else:
    logger.info("Supabase backend client is using the service-role key for server-side database access.")

# ===================== HELPERS =====================

PERF_LOGS_ENABLED = os.environ.get("PERF_LOGS", "").lower() == "true" or os.environ.get("ENV", "").lower() in {"dev", "development"}
DEFAULT_PAGE_SIZE = 50
MAX_PAGE_SIZE = 100
EXPENSE_SELECT = "id,employee_id,claim_number,category,amount,description,details,receipt,expense_date,status,submitted_at,reviewed_at,approver_remarks,payout_status,credited_to_wallet_at"
EARLY_SALARY_SELECT = "id,employee_id,advance_amount,platform_fee,fee_type,platform_fee_percentage,processing_fee,processing_fee_type,processing_fee_amount,processing_fee_percentage,annual_roi_percentage,monthly_roi_percentage,interest_amount,total_repayment_amount,disbursed_amount,repayment_months,repayment_total_amount,installment_amount,repayment_status,repayment_start_date,repayment_end_date,status,transfer_status,request_date,repayment_date,repaid"
VOUCHER_SELECT = "id,employee_id,employee_name,name,category,icon,balance,total,expiry,color,transactions,upi_id,status,issued_at"
WITHDRAWAL_SELECT = "id,employee_id,employee_name,amount,bank_account,bank_name,ifsc_code,status,request_date,processed_date,remarks"
CREDIT_CARD_SELECT = "id,employee_id,cardholder_name,bank_name,brand,last4,expiry,due_date,nickname,reminder_enabled,reminder_days_before,amount_due,created_at"
CREDIT_CARD_PAYMENT_SELECT = "id,employee_id,card_id,amount,paid_at,status,note,created_at"
LOCKER_DOCUMENT_LIST_SELECT = "id,employee_id,category,title,document_number,expiry_date,document_name,document_type,created_at,updated_at"
INSURANCE_POLICY_LIST_SELECT = "id,employee_id,category,provider_name,policy_number,coverage_amount,premium_amount,payment_frequency,premium_paying_term,renewal_date,expiry_date,maturity_date,document_name,document_type,created_at,updated_at"
WALLET_TOPUP_SELECT = "id,employee_id,employee_name,amount,payment_method,status,note,created_at"
USER_PROFILE_SELECT = "id,name,email,mobile,role,employee_id,employer_id,employer_name,monthly_salary,designation,department,department_id,team_id,branch_location,supervisor_id,supervisor_name,joining_date,bank_account,bank_name,ifsc_code,address,company_name,company_document_name,company_document_type,company_document_base64,company_logo_name,company_logo_type,company_logo_base64,upi_id,is_blocked,blocked_at,blocked_by,block_reason,cibil_score,created_at"
# Employee screens never use the company verification document, so don't ship that file (base64) with every profile call.
EMPLOYEE_PROFILE_SELECT = USER_PROFILE_SELECT.replace("company_document_base64,", "")
WALLET_WITHDRAWAL_DEBIT_STATUSES = ['pending', 'approved', 'processing', 'completed']
WALLET_COMPARE_ENABLED = os.environ.get("WALLET_COMPARE", "").lower() == "true"

def perf_ms(start: float) -> int:
    return max(0, int((time.perf_counter() - start) * 1000))

def perf_log(label: str, start: float, detail: str = "") -> None:
    if PERF_LOGS_ENABLED:
        logger.info("[PERF] %s: %s ms%s", label, perf_ms(start), f" {detail}" if detail else "")

def timed_query(label: str, fn):
    start = time.perf_counter()
    try:
        return fn()
    finally:
        perf_log(f"DB query {label}", start)

def timed_query_counted(stats: Dict[str, Any], label: str, fn):
    stats["db_queries"] = int(stats.get("db_queries", 0)) + 1
    return timed_query(label, fn)

def admin_employers_perf_log(marker: str, start: float, stats: Dict[str, Any], detail: str = "") -> None:
    if PERF_LOGS_ENABLED:
        logger.info(
            "[PERF] %s: %s ms DB/SUPABASE_REQUEST_COUNT=%s%s",
            marker,
            perf_ms(start),
            int(stats.get("db_queries", 0)),
            f" {detail}" if detail else "",
        )

def pagination_meta(page: int, limit: int, returned: int) -> Dict[str, Any]:
    return {
        "page": page,
        "limit": limit,
        "returned": returned,
        "has_more": returned == limit,
    }

def apply_pagination(query, page: int, limit: int):
    start = (page - 1) * limit
    return query.range(start, start + limit - 1)

def paginate_rows(rows: List[Dict[str, Any]], page: int, limit: int) -> List[Dict[str, Any]]:
    start = (page - 1) * limit
    return rows[start:start + limit]

def money_decimal(value: Any) -> Decimal:
    if value in [None, ""]:
        return Decimal("0")
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return Decimal("0")

def money_output(value: Decimal) -> float:
    return float(value)

def wallet_summary_from_components(
    approved_expenses: Decimal,
    completed_topups: Decimal,
    withdrawals: Decimal,
    approved_expenses_count: int,
    topups_count: int,
    withdrawals_count: int,
    rows_fetched: int = 0,
) -> Dict[str, Any]:
    available = approved_expenses + completed_topups - withdrawals
    if available < 0:
        available = Decimal("0")
    return {
        "total_approved": money_output(approved_expenses),
        "total_added": money_output(completed_topups),
        "total_withdrawn": money_output(withdrawals),
        "available_balance": money_output(available),
        "approved_expenses_count": int(approved_expenses_count or 0),
        "topups_count": int(topups_count or 0),
        "withdrawals_count": int(withdrawals_count or 0),
        "_rows_fetched": int(rows_fetched or 0),
    }

def wallet_summary_public(summary: Dict[str, Any]) -> Dict[str, Any]:
    return {key: value for key, value in summary.items() if not key.startswith("_")}

def wallet_summary_decimal_tuple(summary: Dict[str, Any]) -> Tuple[Decimal, Decimal, Decimal, Decimal, int, int, int]:
    return (
        money_decimal(summary.get("total_approved")),
        money_decimal(summary.get("total_added")),
        money_decimal(summary.get("total_withdrawn")),
        money_decimal(summary.get("available_balance")),
        int(summary.get("approved_expenses_count") or 0),
        int(summary.get("topups_count") or 0),
        int(summary.get("withdrawals_count") or 0),
    )

def sanitize_perf_path(path: str) -> str:
    segments = [segment for segment in path.split("/") if segment]
    sanitized = []
    for segment in segments:
        if len(segment) > 24 or any(char.isdigit() for char in segment) and len(segment) > 3:
            sanitized.append(":id")
        else:
            sanitized.append(segment)
    return "/" + "/".join(sanitized)

@app.middleware("http")
async def performance_logging_middleware(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    if PERF_LOGS_ENABLED and request.url.path.startswith("/api"):
        logger.info("[PERF] API request: %s ms %s %s", perf_ms(start), request.method, sanitize_perf_path(request.url.path))
    return response

# Passwords: salted PBKDF2-SHA256 (built into Python, no extra package).
# Old accounts still have plain SHA-256 hashes; they keep working and are
# upgraded automatically the next time that user logs in.
PASSWORD_HASH_PREFIX = "pbkdf2_sha256"
PASSWORD_HASH_ITERATIONS = 260000

def new_password_hashes_enabled() -> bool:
    """
    Turn on (NEW_PASSWORD_HASHES=true) only AFTER this version is live in production.
    While the old site still runs on the same database it can only read the old
    format, so new/changed passwords keep using it until this is switched on.
    Login always accepts BOTH formats.
    """
    return os.environ.get("NEW_PASSWORD_HASHES", "").strip().lower() in {"1", "true", "yes"}

def hash_password(password: str) -> str:
    if not new_password_hashes_enabled():
        return hashlib.sha256(password.encode()).hexdigest()
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), PASSWORD_HASH_ITERATIONS).hex()
    return f"{PASSWORD_HASH_PREFIX}${PASSWORD_HASH_ITERATIONS}${salt}${digest}"

def is_legacy_password_hash(hashed: str) -> bool:
    return not str(hashed or "").startswith(PASSWORD_HASH_PREFIX + "$")

def verify_password(password: str, hashed: str) -> bool:
    if not hashed:
        return False
    if is_legacy_password_hash(hashed):
        legacy = hashlib.sha256(password.encode()).hexdigest()
        return hmac.compare_digest(legacy, hashed)
    try:
        _, iterations, salt, digest = hashed.split("$", 3)
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(iterations)).hex()
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(candidate, digest)

def escape_like(value: str) -> str:
    """Make user input safe for ilike(): % _ * become literal characters, so it's an exact (case-insensitive) match."""
    return (
        value.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
        .replace("*", "\\*")
    )

def now_iso() -> str:
    return datetime.utcnow().isoformat()

JWT_SECRET = os.environ.get("JWT_SECRET") or hashlib.sha256((SUPABASE_ANON_KEY or SUPABASE_SERVICE_KEY).encode()).hexdigest()
if not os.environ.get("JWT_SECRET"):
    logger.warning(
        "JWT_SECRET is not configured; changing Supabase keys will invalidate user sessions. "
        "Set JWT_SECRET in Vercel to a stable random value."
    )
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 8
PUBLIC_API_PATHS = {
    "/api/",
    "/api/login",
    "/api/signup",
    "/api/forgot-password",
    "/api/reset-password",
    "/api/refresh-session",
    "/api/downloads/employee-upload-template.xlsx",
    # OTP login / sign-up happen before the person is logged in, so they can't need a login token
    "/api/otp/status",
    "/api/otp/send",
    "/api/otp/verify-login",
    "/api/otp/verify-signup",
}

def create_access_token(user: Dict[str, Any]) -> str:
    payload = {
        "sub": user.get("id", ""),
        "role": user.get("role", ""),
        "email": user.get("email", ""),
        "employee_id": user.get("employee_id", ""),
        "employer_id": user.get("employer_id", ""),
        "exp": datetime.utcnow() + timedelta(hours=JWT_EXPIRE_HOURS),
        "iat": datetime.utcnow(),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

# ---- "Remember this phone" token (used by mPIN / fingerprint quick login) ----
# The normal session token expires after JWT_EXPIRE_HOURS. The phone app also gets a
# refresh token (stored in the phone's secure storage) that lasts REFRESH_EXPIRE_DAYS.
# After the user unlocks with mPIN or fingerprint, the app swaps it for a fresh session.
# It stops working automatically when the password changes, the account is blocked or
# deleted, or the user logs out (the app deletes it).
REFRESH_EXPIRE_DAYS = int(os.environ.get("REFRESH_EXPIRE_DAYS", "90"))  # renewed on every app open, so active users stay logged in

def password_fingerprint(password_hash: Optional[str]) -> str:
    return hashlib.sha256(f"{JWT_SECRET}:{password_hash or ''}".encode()).hexdigest()[:24]

def create_refresh_token(user: Dict[str, Any], password_hash: Optional[str]) -> str:
    payload = {
        "sub": user.get("id", ""),
        "typ": "refresh",
        "pwf": password_fingerprint(password_hash),
        "jti": secrets.token_hex(8),
        "exp": datetime.utcnow() + timedelta(days=REFRESH_EXPIRE_DAYS),
        "iat": datetime.utcnow(),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def require_user(authorization: str = Header(default="")) -> Dict[str, Any]:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = authorization[7:].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session expired")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid session")
    if not payload.get("sub") or not payload.get("role") or payload.get("typ") == "refresh":
        raise HTTPException(status_code=401, detail="Invalid session")
    return assert_jwt_user_is_current(payload)

def is_transient_supabase_error(exc: Exception) -> bool:
    message = str(exc).lower()
    return any(
        marker in message
        for marker in [
            "server disconnected",
            "connection reset",
            "connection aborted",
            "connection refused",
            "timeout",
            "timed out",
            "temporarily unavailable",
            "network is unreachable",
            "remote protocol error",
            "readerror",
            "connecterror",
        ]
    )

def fetch_current_user_account(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    last_exc: Optional[Exception] = None
    for attempt in range(3):
        try:
            return supabase.table('users').select('id,email,role,employee_id,employer_id,is_blocked').eq('id', payload["sub"]).limit(1).execute().data or []
        except Exception as exc:
            last_exc = exc
            if is_missing_column_error(exc, "is_blocked"):
                logger.warning("users.is_blocked is missing; retrying session verification without block status")
                return supabase.table('users').select('id,email,role,employee_id,employer_id').eq('id', payload["sub"]).limit(1).execute().data or []
            if is_transient_supabase_error(exc) and attempt < 2:
                logger.warning("Transient Supabase session verification failure for %s, retry %s/3: %s", payload.get("sub"), attempt + 2, exc)
                time.sleep(0.2 * (attempt + 1))
                continue
            raise
    if last_exc:
        raise last_exc
    return []

# Short-lived cache so one API call doesn't look up the same user twice
# (middleware + require_user) and quick page switches don't re-query.
# A blocked/changed account takes effect within USER_CHECK_CACHE_SECONDS.
USER_CHECK_CACHE_SECONDS = 15
_user_check_cache: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}

def fetch_current_user_account_cached(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    key = str(payload.get("sub") or "")
    now = time.monotonic()
    cached = _user_check_cache.get(key)
    if key and cached and now - cached[0] < USER_CHECK_CACHE_SECONDS:
        return [dict(row) for row in cached[1]]
    rows = fetch_current_user_account(payload)
    # the "blocked" fallback flag is read once here and cached with the account (block / unblock clear this cache),
    # instead of two extra database reads on every API request
    for row in rows:
        row.setdefault("is_blocked", False)
        apply_employee_block_fallback(row)
    if key and rows:
        if len(_user_check_cache) > 5000:
            _user_check_cache.clear()
        _user_check_cache[key] = (now, [dict(row) for row in rows])
    return rows

def assert_jwt_user_is_current(payload: Dict[str, Any]) -> Dict[str, Any]:
    require_database_service_role()
    try:
        rows = fetch_current_user_account_cached(payload)
    except Exception as exc:
        logger.warning("Unable to verify authenticated user %s: %s", payload.get("sub"), exc)
        detail = (
            "Temporary database connection issue. Please retry in a moment."
            if is_transient_supabase_error(exc)
            else f"Unable to verify session against Supabase. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel. Supabase error: {exc}"
        )
        raise HTTPException(status_code=503, detail=detail)
    if not rows:
        raise HTTPException(status_code=401, detail="User account no longer exists")
    account = rows[0]
    if account.get("role") != payload.get("role"):
        raise HTTPException(status_code=401, detail="Session role is no longer valid")
    if (account.get("employee_id") or "") != (payload.get("employee_id") or ""):
        raise HTTPException(status_code=401, detail="Session employee profile is no longer valid")
    if (account.get("employer_id") or "") != (payload.get("employer_id") or ""):
        raise HTTPException(status_code=401, detail="Session employer profile is no longer valid")
    if account.get("is_blocked"):
        raise HTTPException(status_code=403, detail="Account is blocked")
    return {**payload, "email": account.get("email", payload.get("email", ""))}

def require_admin(user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user

def require_employer_or_admin(user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    if user.get("role") not in {"employer", "admin"}:
        raise HTTPException(status_code=403, detail="Employer access required")
    return user

def require_database_service_role() -> None:
    if not SUPABASE_HAS_SERVICE_ROLE:
        raise HTTPException(
            status_code=503,
            detail=(
                "Production database access is not configured. Set SUPABASE_SERVICE_ROLE_KEY "
                "in Vercel so backend APIs can read RLS-protected Supabase tables."
            ),
        )

def is_missing_column_error(exc: Exception, column: str) -> bool:
    message = str(exc)
    return (
        "42703" in message
        or f"'{column}' column" in message
        or f'"{column}" column' in message
        or f"column users.{column} does not exist" in message
    )

def assert_employee_access(employee_id: str, user: Dict[str, Any]) -> None:
    if user.get("role") == "admin":
        return
    if user.get("role") == "employee" and user.get("employee_id") == employee_id:
        return
    if user.get("role") == "employer":
        rows = get_employer_employee_rows(user.get("sub", ""), "employee_id")
        if employee_id in {row.get("employee_id") for row in rows}:
            return
    raise HTTPException(status_code=403, detail="Access denied")

def assert_employer_access(employer_id: str, user: Dict[str, Any]) -> None:
    if user.get("role") == "admin":
        return
    if user.get("role") == "employer" and user.get("sub") == employer_id:
        return
    raise HTTPException(status_code=403, detail="Access denied")

def resolve_employer_id_for_user(user: Dict[str, Any], employer_id: str = "", *, allow_admin_all: bool = False) -> str:
    if user.get("role") == "employer":
        return user.get("sub", "")
    if user.get("role") == "admin":
        if employer_id or allow_admin_all:
            return employer_id
        raise HTTPException(status_code=400, detail="Employer ID is required")
    raise HTTPException(status_code=403, detail="Employer access required")

def assert_employee_record_access(employee: Dict[str, Any], user: Dict[str, Any]) -> None:
    if user.get("role") == "admin":
        return
    if user.get("role") == "employee" and employee.get("employee_id") == user.get("employee_id"):
        return
    if user.get("role") == "employer" and employee.get("employer_id") == user.get("sub"):
        return
    raise HTTPException(status_code=403, detail="Access denied")

def jwt_employee_identifiers(user: Dict[str, Any]) -> set:
    return {str(value) for value in [user.get("employee_id"), user.get("sub")] if value}

def assert_supervisor_expense_access(expense: Dict[str, Any], employee_profile: Dict[str, Any], user: Dict[str, Any]) -> Dict[str, Any]:
    details = dict(expense.get("details") or {})
    if user.get("role") == "admin":
        return details
    if user.get("role") != "employee":
        raise HTTPException(status_code=403, detail="Supervisor access required")
    assigned_supervisor_id = str(details.get("supervisor_id") or employee_profile.get("supervisor_id") or "")
    if assigned_supervisor_id and assigned_supervisor_id in jwt_employee_identifiers(user):
        return details
    raise HTTPException(status_code=403, detail="Expense is not assigned to this supervisor")

def assert_group_health_record_access(record: Dict[str, Any], user: Dict[str, Any], *, employee_allowed: bool = False) -> None:
    employer_id = record.get("employer_id", "")
    if user.get("role") == "admin":
        return
    if user.get("role") == "employer" and user.get("sub") == employer_id:
        return
    if employee_allowed and user.get("role") == "employee" and record.get("employee_id") == user.get("employee_id"):
        return
    raise HTTPException(status_code=403, detail="Access denied")

def assert_same_employee_record(record: Dict[str, Any], employee_id: str, message: str = "Record does not belong to this employee") -> None:
    if record.get("employee_id") != employee_id:
        raise HTTPException(status_code=403, detail=message)

def notify_employee_safe(employee_id: str, *, title: str, body: str, category: str, deep_link: str, priority: str = "normal", icon: str = "bell-outline", data: Optional[Dict[str, Any]] = None, dedupe_key: str = "") -> None:
    try:
        send_employee_notification(
            supabase,
            logger,
            now_iso,
            employee_id,
            title=title,
            body=body,
            category=category,
            deep_link=deep_link,
            priority=priority,
            icon=icon,
            data=data or {},
            dedupe_key=dedupe_key,
        )
    except Exception as exc:
        logger.warning("Employee notification skipped for %s: %s", employee_id, exc)

def assert_conveyance_access(record: Dict[str, Any], user: Dict[str, Any]) -> None:
    if user.get("role") == "admin":
        return
    if user.get("role") == "employee" and record.get("employee_id") == user.get("employee_id"):
        return
    if user.get("role") == "employer" and record.get("employer_id") == user.get("sub"):
        return
    raise HTTPException(status_code=403, detail="Access denied")

def decode_authorization_header(authorization: str) -> Dict[str, Any]:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        return jwt.decode(authorization[7:].strip(), JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session expired")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid session")

@app.middleware("http")
async def enforce_role_prefixes(request: Request, call_next):
    path = request.url.path
    async def no_store_response():
        response = await call_next(request)
        if path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
        return response
    # "/api/otp/send/" or "//api/otp/send" must count the same as "/api/otp/send".
    clean_path = _re.sub(r"/{2,}", "/", path).rstrip("/") or "/"
    is_public = clean_path in PUBLIC_API_PATHS or clean_path + "/" in PUBLIC_API_PATHS or clean_path.startswith("/api/otp/")
    if request.method == "OPTIONS" or not clean_path.startswith("/api") or is_public:
        return await no_store_response()
    try:
        user = assert_jwt_user_is_current(decode_authorization_header(request.headers.get("authorization", "")))
    except HTTPException as exc:
        from fastapi.responses import JSONResponse
        response = JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
        return response
    if path.startswith("/api/admin"):
        if user.get("role") != "admin":
            from fastapi.responses import JSONResponse
            response = JSONResponse(status_code=403, content={"detail": "Admin access required"})
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
            return response
    if path.startswith("/api/employer"):
        if user.get("role") not in {"employer", "admin"}:
            from fastapi.responses import JSONResponse
            response = JSONResponse(status_code=403, content={"detail": "Employer access required"})
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
            return response
        employer_id = request.query_params.get("employer_id")
        if employer_id and user.get("role") == "employer" and user.get("sub") != employer_id:
            from fastapi.responses import JSONResponse
            response = JSONResponse(status_code=403, content={"detail": "Access denied"})
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
            return response
    return await no_store_response()

DEFAULT_STAFF_EMPLOYEE_ID = "staff_001"

def default_admin_user():
    return {
        "id": "default_admin",
        "name": "Admin",
        "email": "admin",
        "mobile": "9999999999",
        "role": "admin",
        "employee_id": "",
        "created_at": now_iso(),
    }

def default_staff_user():
    return {
        "id": "default_staff",
        "name": "Staff User",
        "email": "staff",
        "mobile": "8888888888",
        "role": "employee",
        "employee_id": DEFAULT_STAFF_EMPLOYEE_ID,
        "monthly_salary": 50000,
        "designation": "Staff",
        "department": "Operations",
        "bank_account": "",
        "bank_name": "",
        "ifsc_code": "",
        "joining_date": (datetime.utcnow() - timedelta(days=365)).strftime("%Y-%m-%d"),
        "is_blocked": False,
        "blocked_at": "",
        "blocked_by": "",
        "block_reason": "",
        "cibil_score": 650,
        "created_at": now_iso(),
    }

def default_employee_by_id(employee_id: str):
    if employee_id == DEFAULT_STAFF_EMPLOYEE_ID:
        return default_staff_user()
    return None

OPTIONAL_USER_COLUMNS = [
    "is_blocked",
    "blocked_at",
    "blocked_by",
    "block_reason",
    "cibil_score",
    "department_id",
    "team_id",
]

def employee_block_fallback_id(user_id: str) -> str:
    return f"employee_block_{user_id}"

def get_employee_block_fallback(user_id: str) -> Dict[str, Any]:
    if not user_id:
        return {}
    try:
        return get_fallback_record("employee_blocks", employee_block_fallback_id(user_id)) or {}
    except Exception as exc:
        logger.warning("Employee block fallback read skipped for %s: %s", user_id, exc)
        return {}

def save_employee_block_fallback(employee: Dict[str, Any], update: Dict[str, Any]) -> Dict[str, Any]:
    user_id = employee.get("id", "")
    row = {
        **employee,
        **update,
        "id": employee_block_fallback_id(user_id),
        "user_id": user_id,
        "employee_id": employee.get("employee_id", ""),
        "employer_id": employee.get("employer_id", ""),
        "updated_at": now_iso(),
    }
    save_fallback_record("employee_blocks", row)
    return {**employee, **update}

def apply_employee_block_fallback(employee: Dict[str, Any]) -> Dict[str, Any]:
    fallback = get_employee_block_fallback(employee.get("id", ""))
    if not fallback:
        return employee
    employee["is_blocked"] = bool(fallback.get("is_blocked", employee.get("is_blocked", False)))
    employee["blocked_at"] = fallback.get("blocked_at", employee.get("blocked_at", ""))
    employee["blocked_by"] = fallback.get("blocked_by", employee.get("blocked_by", ""))
    employee["block_reason"] = fallback.get("block_reason", employee.get("block_reason", ""))
    return employee

def get_missing_optional_column(exc: Exception, table: str, optional_columns: List[str]) -> Optional[str]:
    message = str(exc)
    for column in optional_columns:
        if (
            f"'{column}' column" in message
            or f'"{column}" column' in message
            or f"column {table}.{column} does not exist" in message
            or (column in message and "PGRST204" in message)
            or (column in message and "42703" in message)
        ):
            return column
    return None

def insert_user_compatible(user_payload: Dict[str, Any]):
    payload = dict(user_payload)
    for _ in range(len(OPTIONAL_USER_COLUMNS) + 1):
        try:
            return supabase.table('users').insert(payload).execute()
        except Exception as exc:
            missing_column = get_missing_optional_column(exc, "users", OPTIONAL_USER_COLUMNS)
            if missing_column and missing_column in payload:
                logger.warning("Retrying user insert without missing users.%s column", missing_column)
                payload.pop(missing_column, None)
                continue
            raise

def update_user_compatible(user_payload: Dict[str, Any], apply_filters):
    payload = dict(user_payload)
    removed_columns: List[str] = []
    for _ in range(len(OPTIONAL_USER_COLUMNS) + 1):
        try:
            query = supabase.table('users').update(payload)
            query = apply_filters(query)
            response = query.execute()
            if removed_columns:
                logger.warning(
                    "Updated users row without unsupported optional columns: %s",
                    ", ".join(removed_columns),
                )
            return response
        except Exception as exc:
            missing_column = get_missing_optional_column(exc, "users", OPTIONAL_USER_COLUMNS)
            if missing_column and missing_column in payload:
                logger.warning("Retrying user update without missing users.%s column", missing_column)
                removed_columns.append(missing_column)
                payload.pop(missing_column, None)
                if not payload:
                    logger.warning(
                        "Skipped users update because only unsupported optional columns were supplied: %s",
                        ", ".join(removed_columns),
                    )
                    return None
                continue
            raise

DEFAULT_PLATFORM_SETTINGS = {
    "fee_slabs": [
        {"min_amount": 0, "max_amount": 25000, "fee": 499},
        {"min_amount": 25001, "max_amount": 50000, "fee": 699},
        {"min_amount": 50001, "max_amount": 100000, "fee": 999},
    ],
    "platform_fee_type": "amount",
    "platform_fee_percentage": 2.0,
    "annual_roi_percentage": 18.0,
    "processing_fee_type": "amount",
    "processing_fee_amount": 499.0,
    "processing_fee_percentage": 1.0,
    # GST charged on the platform / processing fee (Indian GST on financial service fees). Admin can change it.
    "gst_percentage": 18.0,
    "max_salary_percentage": 50.0,
    "max_withdrawals_per_month": 2,
    "min_early_salary_amount": 1000,
    "max_early_salary_amount": 100000,
    "salary_date": 1,
    "allowed_repayment_months": [1, 2, 3, 4, 6],
    "reimbursement_receipt_required_amount": 1000,
    "enabled_expense_categories": ["office", "food", "client", "other"],
    "reimbursement_enabled": True,
    "early_salary_enabled": True,
    "credit_card_enabled": True,
    "group_health_enabled": True,
}

PRICING_SETTINGS_KEYS = [
    "platform_fee_type",
    "platform_fee_percentage",
    "annual_roi_percentage",
    "processing_fee_type",
    "processing_fee_amount",
    "processing_fee_percentage",
    "gst_percentage",
]

PRODUCT_ACCESS_KEYS = [
    "reimbursement_enabled",
    "early_salary_enabled",
    "credit_card_enabled",
    "group_health_enabled",
]

EMPLOYER_OPERATION_SETTINGS_KEYS = [
    "max_salary_percentage",
    "max_withdrawals_per_month",
    "min_early_salary_amount",
    "max_early_salary_amount",
    "salary_date",
    "allowed_repayment_months",
]

SETTINGS_FALLBACK_KEYS = PRICING_SETTINGS_KEYS + PRODUCT_ACCESS_KEYS + EMPLOYER_OPERATION_SETTINGS_KEYS

SALARY_PRICING_KEYS = [
    "advance_amount",
    "platform_fee",
    "gst_percentage",
    "gst_amount",
    "disbursed_amount",
    "fee_type",
    "platform_fee_percentage",
    "processing_fee",
    "processing_fee_type",
    "processing_fee_amount",
    "processing_fee_percentage",
    "annual_roi_percentage",
    "monthly_roi_percentage",
    "interest_amount",
    "total_repayment_amount",
    "repayment_months",
    "repayment_total_amount",
    "installment_amount",
    "repayment_start_date",
    "repayment_end_date",
    "repayment_date",
]

OPTIONAL_EARLY_SALARY_COLUMNS = [
    "request_date",
    "platform_fee",
    "gst_percentage",
    "gst_amount",
    "disbursed_amount",
    "fee_type",
    "platform_fee_percentage",
    "processing_fee",
    "processing_fee_type",
    "processing_fee_amount",
    "processing_fee_percentage",
    "annual_roi_percentage",
    "monthly_roi_percentage",
    "interest_amount",
    "total_repayment_amount",
    "repayment_months",
    "repayment_total_amount",
    "installment_amount",
    "repayment_status",
    "repayment_start_date",
    "repayment_end_date",
    "transfer_status",
    "disbursed_at",
    "repayment_date",
    "repaid",
]

OPTIONAL_REPAYMENT_SCHEDULE_COLUMNS = [
    "principal_amount",
    "interest_amount",
    "opening_balance",
    "closing_balance",
    "paid_amount",
    "status",
    "paid_date",
    "marked_by",
    "remarks",
]

def insert_early_salary_compatible(request_payload: Dict[str, Any]):
    payload = dict(request_payload)
    removed_columns: List[str] = []
    for _ in range(len(OPTIONAL_EARLY_SALARY_COLUMNS) + 1):
        try:
            result = supabase.table('early_salary_requests').insert(payload).execute()
            return result, removed_columns
        except Exception as exc:
            message = str(exc)
            missing_column = next(
                (
                    column for column in OPTIONAL_EARLY_SALARY_COLUMNS
                    if f"'{column}' column" in message or f'"{column}" column' in message
                ),
                None,
            )
            if missing_column and missing_column in payload:
                logger.warning("Retrying early salary insert without missing early_salary_requests.%s column", missing_column)
                removed_columns.append(missing_column)
                payload.pop(missing_column, None)
                continue
            raise

def update_early_salary_compatible(request_id: str, update_payload: Dict[str, Any]):
    payload = dict(update_payload)
    removed_columns: List[str] = []
    for _ in range(len(OPTIONAL_EARLY_SALARY_COLUMNS) + 1):
        try:
            result = supabase.table('early_salary_requests').update(payload).eq('id', request_id).execute()
            return result, removed_columns
        except Exception as exc:
            message = str(exc)
            missing_column = next(
                (
                    column for column in OPTIONAL_EARLY_SALARY_COLUMNS
                    if f"'{column}' column" in message
                    or f'"{column}" column' in message
                    or f"column early_salary_requests.{column} does not exist" in message
                ),
                None,
            )
            if missing_column and missing_column in payload:
                logger.warning("Retrying early salary update without missing early_salary_requests.%s column", missing_column)
                removed_columns.append(missing_column)
                payload.pop(missing_column, None)
                continue
            raise

def update_repayment_schedule_compatible(installment_id: str, update_payload: Dict[str, Any]):
    payload = dict(update_payload)
    removed_columns: List[str] = []
    for _ in range(len(OPTIONAL_REPAYMENT_SCHEDULE_COLUMNS) + 1):
        try:
            result = supabase.table('early_salary_repayment_schedule').update(payload).eq('id', installment_id).execute()
            return result, removed_columns
        except Exception as exc:
            message = str(exc)
            missing_column = next(
                (
                    column for column in OPTIONAL_REPAYMENT_SCHEDULE_COLUMNS
                    if f"'{column}' column" in message
                    or f'"{column}" column' in message
                    or f"column early_salary_repayment_schedule.{column} does not exist" in message
                ),
                None,
            )
            if missing_column and missing_column in payload:
                logger.warning("Retrying repayment schedule update without missing early_salary_repayment_schedule.%s column", missing_column)
                removed_columns.append(missing_column)
                payload.pop(missing_column, None)
                continue
            raise

BBPS_MEMORY_FETCHES: Dict[str, Dict[str, Any]] = {}
BBPS_MEMORY_PAYMENTS: Dict[str, Dict[str, Any]] = {}
WALLET_TOPUPS_MEMORY: Dict[str, Dict[str, Any]] = {}
WALLET_GOALS_MEMORY: Dict[str, Dict[str, Any]] = {}
NETWORTH_MEMORY: Dict[str, Dict[str, Any]] = {}
CREDIT_CARDS_MEMORY: Dict[str, Dict[str, Any]] = {}
CREDIT_CARD_PAYMENTS_MEMORY: Dict[str, Dict[str, Any]] = {}
INSURANCE_POLICIES_MEMORY: Dict[str, Dict[str, Any]] = {}
LOCKER_DOCUMENTS_MEMORY: Dict[str, Dict[str, Any]] = {}
VOLATILE_MEMORY_TABLES = {"bbps_bill_fetches", "bbps_payments"}
FALLBACK_TYPE_PREFIX = "app_record:"
MAX_DOCUMENT_BASE64_LENGTH = 2_800_000
SUPPORTED_REPAYMENT_MONTHS = [1, 2, 3, 4, 6]

def normalize_allowed_repayment_months(value: Any, *, strict: bool = False) -> List[int]:
    if value is None or value == "":
        if strict:
            raise HTTPException(status_code=400, detail="Select at least one repayment option")
        return list(DEFAULT_PLATFORM_SETTINGS["allowed_repayment_months"])
    raw_items = value if isinstance(value, list) else [value]
    months: List[int] = []
    for item in raw_items:
        try:
            month = int(item)
        except (TypeError, ValueError):
            if strict:
                raise HTTPException(status_code=400, detail="Repayment options must be next salary, 2, 3, 4 or 6 months")
            return list(DEFAULT_PLATFORM_SETTINGS["allowed_repayment_months"])
        if month not in SUPPORTED_REPAYMENT_MONTHS:
            if strict:
                raise HTTPException(status_code=400, detail="Repayment options must be next salary, 2, 3, 4 or 6 months")
            return list(DEFAULT_PLATFORM_SETTINGS["allowed_repayment_months"])
        months.append(month)
    normalized = sorted(set(months), key=SUPPORTED_REPAYMENT_MONTHS.index)
    if not normalized:
        if strict:
            raise HTTPException(status_code=400, detail="Select at least one repayment option")
        return list(DEFAULT_PLATFORM_SETTINGS["allowed_repayment_months"])
    return normalized

def validate_repayment_month_enabled(months: int, settings: Dict[str, Any]) -> int:
    normalized = normalize_repayment_months(months)
    allowed_months = normalize_allowed_repayment_months(settings.get("allowed_repayment_months"))
    if normalized not in allowed_months:
        raise HTTPException(status_code=400, detail="Selected repayment option is not enabled")
    return normalized

def get_platform_settings():
    res = supabase.table('platform_settings').select('*').eq('id', 'platform_settings').execute()
    if res.data:
        settings = res.data[0]
        for key, value in DEFAULT_PLATFORM_SETTINGS.items():
            settings.setdefault(key, value)
        try:
            fallback = get_fallback_record("pricing_settings", "platform_settings") or {}
        except Exception as e:
            logger.warning("Platform pricing fallback read skipped: %s", e)
            fallback = {}
        settings.update({k: fallback[k] for k in SETTINGS_FALLBACK_KEYS if k in fallback})
        settings["allowed_repayment_months"] = normalize_allowed_repayment_months(settings.get("allowed_repayment_months"))
        return settings
    try:
        supabase.table('platform_settings').upsert({"id": "platform_settings", **DEFAULT_PLATFORM_SETTINGS}).execute()
    except Exception as e:
        logger.warning("Default platform settings upsert skipped for compatibility: %s", e)
        legacy_defaults = {k: v for k, v in DEFAULT_PLATFORM_SETTINGS.items() if k not in SETTINGS_FALLBACK_KEYS}
        supabase.table('platform_settings').upsert({"id": "platform_settings", **legacy_defaults}).execute()
    settings = {"id": "platform_settings", **DEFAULT_PLATFORM_SETTINGS}
    try:
        fallback = get_fallback_record("pricing_settings", "platform_settings") or {}
    except Exception as e:
        logger.warning("Platform pricing fallback read skipped: %s", e)
        fallback = {}
    settings.update({k: fallback[k] for k in SETTINGS_FALLBACK_KEYS if k in fallback})
    settings["allowed_repayment_months"] = normalize_allowed_repayment_months(settings.get("allowed_repayment_months"))
    return settings

def get_employer_settings(employer_id: str = None):
    if employer_id:
        platform_defaults = get_platform_settings()
        res = supabase.table('employer_settings').select('*').eq('employer_id', employer_id).execute()
        if res.data:
            settings = res.data[0]
            for key, value in platform_defaults.items():
                settings.setdefault(key, value)
            try:
                fallback = get_fallback_record("pricing_settings", f"employer_settings_{employer_id}") or {}
            except Exception as e:
                logger.warning("Employer pricing fallback read skipped: %s", e)
                fallback = {}
            settings.update({k: fallback[k] for k in SETTINGS_FALLBACK_KEYS if k in fallback})
            settings["allowed_repayment_months"] = normalize_allowed_repayment_months(settings.get("allowed_repayment_months"))
            return settings
    platform_defaults = {k: v for k, v in get_platform_settings().items() if k != "id"}
    settings = {"employer_id": employer_id, **platform_defaults}
    if employer_id:
        try:
            fallback = get_fallback_record("pricing_settings", f"employer_settings_{employer_id}") or {}
        except Exception as e:
            logger.warning("Employer pricing fallback read skipped: %s", e)
            fallback = {}
        settings.update({k: fallback[k] for k in SETTINGS_FALLBACK_KEYS if k in fallback})
    settings["allowed_repayment_months"] = normalize_allowed_repayment_months(settings.get("allowed_repayment_months"))
    return settings

def employer_settings_db_payload(settings: Dict[str, Any], employer_id: str) -> Dict[str, Any]:
    payload = {
        "id": settings.get("id") or str(uuid.uuid4()),
        "employer_id": employer_id,
        "fee_slabs": settings.get("fee_slabs", DEFAULT_PLATFORM_SETTINGS["fee_slabs"]),
        "max_salary_percentage": float(settings.get("max_salary_percentage", DEFAULT_PLATFORM_SETTINGS["max_salary_percentage"]) or 0),
        "max_withdrawals_per_month": int(settings.get("max_withdrawals_per_month", DEFAULT_PLATFORM_SETTINGS["max_withdrawals_per_month"]) or 0),
        "min_early_salary_amount": float(settings.get("min_early_salary_amount", DEFAULT_PLATFORM_SETTINGS["min_early_salary_amount"]) or 0),
        "max_early_salary_amount": float(settings.get("max_early_salary_amount", DEFAULT_PLATFORM_SETTINGS["max_early_salary_amount"]) or 0),
        "salary_date": clamp_salary_date(settings.get("salary_date", DEFAULT_PLATFORM_SETTINGS["salary_date"])),
        "allowed_repayment_months": normalize_allowed_repayment_months(settings.get("allowed_repayment_months")),
        "reimbursement_receipt_required_amount": float(settings.get("reimbursement_receipt_required_amount", DEFAULT_PLATFORM_SETTINGS["reimbursement_receipt_required_amount"]) or 0),
        "enabled_expense_categories": settings.get("enabled_expense_categories", DEFAULT_PLATFORM_SETTINGS["enabled_expense_categories"]),
        "reimbursement_enabled": bool(settings.get("reimbursement_enabled", DEFAULT_PLATFORM_SETTINGS["reimbursement_enabled"])),
        "early_salary_enabled": bool(settings.get("early_salary_enabled", DEFAULT_PLATFORM_SETTINGS["early_salary_enabled"])),
        "credit_card_enabled": bool(settings.get("credit_card_enabled", DEFAULT_PLATFORM_SETTINGS["credit_card_enabled"])),
        "group_health_enabled": bool(settings.get("group_health_enabled", DEFAULT_PLATFORM_SETTINGS["group_health_enabled"])),
        "updated_at": now_iso(),
    }
    return payload

def save_employer_settings(settings: Dict[str, Any], employer_id: str) -> Dict[str, Any]:
    try:
        save_fallback_record("pricing_settings", {
            "id": f"employer_settings_{employer_id}",
            "employee_id": employer_id,
            "employer_id": employer_id,
            **{k: settings.get(k, DEFAULT_PLATFORM_SETTINGS[k]) for k in SETTINGS_FALLBACK_KEYS},
            "updated_at": now_iso(),
        })
    except Exception as e:
        logger.warning("Employer pricing fallback save skipped: %s", e)
    payload = employer_settings_db_payload(settings, employer_id)
    try:
        res = supabase.table('employer_settings').upsert(payload, on_conflict="employer_id").execute()
        return res.data[0] if res.data else payload
    except Exception as e:
        logger.warning("Employer settings table save skipped; using fallback only: %s", e)
        return payload

def save_platform_pricing_settings(settings: Dict[str, Any]) -> None:
    try:
        save_fallback_record("pricing_settings", {
            "id": "platform_settings",
            "employee_id": "platform_settings",
            **{k: settings.get(k, DEFAULT_PLATFORM_SETTINGS[k]) for k in SETTINGS_FALLBACK_KEYS},
            "updated_at": now_iso(),
        })
    except Exception as e:
        logger.warning("Platform pricing fallback save skipped: %s", e)

def save_salary_pricing_fallback(request_row: Dict[str, Any]) -> None:
    try:
        save_fallback_record("salary_pricing", {
            "id": f"salary_pricing_{request_row['id']}",
            "employee_id": request_row.get("employee_id", ""),
            "request_id": request_row["id"],
            **{k: request_row.get(k, 0) for k in SALARY_PRICING_KEYS},
            "updated_at": now_iso(),
        })
    except Exception as e:
        logger.warning("Salary pricing fallback save skipped: %s", e)

def load_salary_pricing_fallbacks(request_ids: List[str]) -> Optional[Dict[str, Dict[str, Any]]]:
    """Bulk version of the per-request salary_pricing fallback read. None = lookup failed."""
    found: Dict[str, Dict[str, Any]] = {}
    keys = [f"salary_pricing_{rid}" for rid in request_ids if rid]
    try:
        for start in range(0, len(keys), 100):
            rows = (
                supabase.table("transactions")
                .select("*")
                .in_("id", keys[start:start + 100])
                .eq("type", fallback_type("salary_pricing"))
                .execute()
                .data
                or []
            )
            for row in rows:
                record = decode_fallback_record(row)
                if record is not None:
                    found[row.get("id")] = record
    except Exception as e:
        logger.warning("Bulk salary pricing fallback read skipped: %s", e)
        return None
    return found

def merge_salary_pricing_fallback(request_row: Dict[str, Any], prefetched: Optional[Dict[str, Dict[str, Any]]] = None) -> Dict[str, Any]:
    if not request_row.get("id"):
        return request_row
    if prefetched is not None:
        fallback = prefetched.get(f"salary_pricing_{request_row['id']}") or {}
    else:
        try:
            fallback = get_fallback_record("salary_pricing", f"salary_pricing_{request_row['id']}") or {}
        except Exception as e:
            logger.warning("Salary pricing fallback read skipped: %s", e)
            fallback = {}
    for key in SALARY_PRICING_KEYS:
        if key in fallback and (request_row.get(key) in [None, "", 0]):
            request_row[key] = fallback[key]
    return request_row

def normalize_early_salary_request_amounts(request_row: Dict[str, Any]) -> Dict[str, Any]:
    for key in [
        "advance_amount",
        "platform_fee",
        "processing_fee",
        "disbursed_amount",
        "interest_amount",
        "total_repayment_amount",
        "repayment_total_amount",
        "installment_amount",
    ]:
        if key in request_row:
            request_row[key] = parse_money_value(request_row.get(key), 0)
    return request_row

def parse_money_value(value: Any, default: float = 0) -> float:
    if value in [None, ""]:
        return default
    try:
        if isinstance(value, str):
            value = value.replace(",", "").replace("₹", "").replace("Rs.", "").replace("Rs", "").strip()
        return float(value)
    except Exception:
        return default

def normalize_employee_salary(employee: Dict[str, Any]) -> Dict[str, Any]:
    salary = parse_money_value(employee.get("monthly_salary"), 0)
    employee["monthly_salary"] = salary if salary > 0 else 0
    employee["salary_missing"] = salary <= 0
    if employee["salary_missing"]:
        employee["salary_message"] = "Monthly salary is not configured. Please ask your employer or admin to update it."
    else:
        employee["salary_message"] = ""
    return employee

def salary_missing_response(employee: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "eligible": False,
        "salary_missing": True,
        "reason": employee.get("salary_message") or "Monthly salary is not configured. Please ask your employer or admin to update it.",
        "monthly_salary": 0,
        "max_advance_amount": 0,
        "max_total_advance": 0,
        "total_amount_requested": 0,
        "requests_this_month": 0,
        "max_requests_per_month": 0,
        "remaining_requests": 0,
    }

def parse_joining_date(joining_date_str: str) -> datetime:
    try:
        if joining_date_str and "-" in joining_date_str:
            return datetime.fromisoformat(joining_date_str)
        if joining_date_str and "/" in joining_date_str:
            return datetime.strptime(joining_date_str, "%d/%m/%Y")
    except Exception:
        pass
    return datetime.utcnow() - timedelta(days=365)

def calculate_employee_score(employee: Dict[str, Any]) -> Dict[str, Any]:
    cibil = float(employee.get("cibil_score") or 650)
    salary = parse_money_value(employee.get("monthly_salary"), 0)
    tenure_years = max(0, (datetime.utcnow() - parse_joining_date(employee.get("joining_date", ""))).days / 365)
    cibil_points = 50 if cibil >= 750 else 40 if cibil >= 700 else 30 if cibil >= 650 else 20 if cibil >= 600 else 10
    vintage_points = 25 if tenure_years >= 3 else 18 if tenure_years >= 1 else 10 if tenure_years >= 0.5 else 5
    salary_points = 25 if salary >= 100000 else 20 if salary >= 75000 else 15 if salary >= 50000 else 10 if salary >= 25000 else 5
    score = cibil_points + vintage_points + salary_points
    label = "Excellent" if score >= 80 else "Good" if score >= 65 else "Average" if score >= 50 else "Risk"
    return {
        "employee_score": score,
        "score_label": label,
        "score_breakdown": {
            "cibil": cibil_points,
            "vintage": vintage_points,
            "salary": salary_points,
            "tenure_years": round(tenure_years, 2),
        },
    }

def enrich_employee_access(employee: Dict[str, Any]) -> Dict[str, Any]:
    normalize_employee_salary(employee)
    employee.setdefault("is_blocked", False)
    employee.setdefault("blocked_at", "")
    employee.setdefault("blocked_by", "")
    employee.setdefault("block_reason", "")
    apply_employee_block_fallback(employee)
    employee.setdefault("cibil_score", 650)
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    employee["product_access"] = {
        "reimbursement": bool(settings.get("reimbursement_enabled", True)),
        "early_salary": bool(settings.get("early_salary_enabled", True)),
        "credit_card": bool(settings.get("credit_card_enabled", True)),
        "group_health": bool(settings.get("group_health_enabled", True)),
    }
    employee.update(calculate_employee_score(employee))
    return employee

def get_employee_for_access(employee_id: str) -> Optional[Dict[str, Any]]:
    res = supabase.table('users').select(EMPLOYEE_PROFILE_SELECT).eq('employee_id', employee_id).eq('role', 'employee').limit(1).execute()
    if res.data:
        employee = res.data[0]
        merge_employee_profile(employee)
        return enrich_employee_access(employee)
    default_employee = default_employee_by_id(employee_id)
    return enrich_employee_access(default_employee) if default_employee else None

def get_employer_employee_rows(employer_id: str, columns: str = "*") -> List[Dict[str, Any]]:
    if not employer_id:
        return []
    merged: Dict[str, Dict[str, Any]] = {}
    try:
        rows = supabase.table('users').select(columns).eq('employer_id', employer_id).eq('role', 'employee').execute().data or []
        for row in rows:
            merged[row.get("id") or row.get("employee_id") or str(uuid.uuid4())] = row
    except Exception as e:
        logger.warning("Primary employer employee lookup failed: %s", e)
    try:
        employer_rows = supabase.table('users').select('id,name,email,company_name').eq('id', employer_id).eq('role', 'employer').execute().data or []
    except Exception as e:
        logger.warning("Employer profile lookup failed: %s", e)
        employer_rows = []
    if not employer_rows:
        return list(merged.values())
    employer = employer_rows[0]
    candidates = [employer.get("name"), employer.get("company_name"), employer.get("email")]
    for value in [c for c in candidates if c]:
        try:
            fallback_rows = supabase.table('users').select(columns).eq('employer_name', value).eq('role', 'employee').execute().data or []
            for row in fallback_rows:
                merged[row.get("id") or row.get("employee_id") or str(uuid.uuid4())] = row
        except Exception as e:
            logger.warning("Fallback employer employee lookup failed for %s: %s", value, e)
    return list(merged.values())

def assert_employee_not_blocked(employee_id: str, facility: str):
    employee = get_employee_for_access(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    if employee.get("is_blocked"):
        raise HTTPException(status_code=403, detail=f"Employee is blocked by HR and cannot avail {facility}")
    return employee

def product_access_for_employee(employee: Dict[str, Any]) -> Dict[str, bool]:
    if not employee.get("product_access"):
        enrich_employee_access(employee)
    access = employee.get("product_access") or {}
    return {
        "reimbursement": bool(access.get("reimbursement", True)),
        "early_salary": bool(access.get("early_salary", True)),
        "credit_card": bool(access.get("credit_card", True)),
    }

def assert_employee_product_enabled(employee_id: str, product: str, label: str) -> Dict[str, Any]:
    employee = assert_employee_not_blocked(employee_id, label)
    if not product_access_for_employee(employee).get(product, True):
        raise HTTPException(status_code=403, detail=f"{label} facility is disabled by Admin for your employer")
    return employee

def calculate_platform_fee(advance_amount: float, employer_id: str = None, settings: Optional[Dict[str, Any]] = None) -> float:
    settings = settings or (get_employer_settings(employer_id) if employer_id else get_platform_settings())
    fee_type = (settings.get("platform_fee_type") or "amount").lower()
    if fee_type == "percentage":
        return round(float(advance_amount or 0) * float(settings.get("platform_fee_percentage") or 0) / 100, 2)
    fee_slabs = settings.get("fee_slabs", DEFAULT_PLATFORM_SETTINGS["fee_slabs"])
    for slab in sorted(fee_slabs, key=lambda x: x["min_amount"]):
        if slab["min_amount"] <= advance_amount <= slab["max_amount"]:
            return float(slab["fee"])
    if fee_slabs:
        return float(max(slab["fee"] for slab in fee_slabs))
    return 999

def gst_percentage_for(settings: Dict[str, Any]) -> float:
    try:
        return max(0.0, min(50.0, float(settings.get("gst_percentage", DEFAULT_PLATFORM_SETTINGS["gst_percentage"]) or 0)))
    except (TypeError, ValueError):
        return DEFAULT_PLATFORM_SETTINGS["gst_percentage"]

def calculate_fee_gst(fee_total: float, settings: Dict[str, Any]) -> float:
    """GST on the platform / processing fee. It is shown before the employee confirms and deducted with the fee."""
    return round(float(fee_total or 0) * gst_percentage_for(settings) / 100, 2)

def calculate_processing_fee(advance_amount: float, settings: Dict[str, Any]) -> float:
    fee_type = (settings.get("processing_fee_type") or "amount").lower()
    if fee_type == "percentage":
        return round(float(advance_amount or 0) * float(settings.get("processing_fee_percentage") or 0) / 100, 2)
    return round(float(settings.get("processing_fee_amount") or 0), 2)

def add_months(source: datetime, months: int) -> datetime:
    month = source.month - 1 + months
    year = source.year + month // 12
    month = month % 12 + 1
    day = min(source.day, calendar.monthrange(year, month)[1])
    return source.replace(year=year, month=month, day=day)

def clamp_salary_date(value: Any) -> int:
    try:
        return max(1, min(31, int(value or DEFAULT_PLATFORM_SETTINGS["salary_date"])))
    except (TypeError, ValueError):
        return DEFAULT_PLATFORM_SETTINGS["salary_date"]

def next_salary_due_date(base_date: datetime, salary_date: int) -> datetime:
    target_day = clamp_salary_date(salary_date)
    day = min(target_day, calendar.monthrange(base_date.year, base_date.month)[1])
    due = base_date.replace(day=day)
    if due.date() <= base_date.date():
        due = salary_due_date_for_month(add_months(due, 1), target_day)
    return due

def salary_due_date_for_month(source: datetime, salary_date: int) -> datetime:
    target_day = clamp_salary_date(salary_date)
    return source.replace(day=min(target_day, calendar.monthrange(source.year, source.month)[1]))

def normalize_repayment_months(months: int) -> int:
    months = int(months or 1)
    if months not in SUPPORTED_REPAYMENT_MONTHS:
        raise HTTPException(status_code=400, detail="Repayment option must be next salary, 2, 3, 4 or 6 months")
    return months

def build_repayment_schedule(
    advance_amount: float,
    repayment_months: int,
    start_date: Optional[datetime] = None,
    settings: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    months = normalize_repayment_months(repayment_months)
    settings = settings or DEFAULT_PLATFORM_SETTINGS
    base_date = start_date or datetime.utcnow()
    salary_date = clamp_salary_date(settings.get("salary_date", DEFAULT_PLATFORM_SETTINGS["salary_date"]))
    first_due = next_salary_due_date(base_date, salary_date)
    principal = round(float(advance_amount or 0), 2)
    annual_roi = float(settings.get("annual_roi_percentage") or 0)
    monthly_roi = round(annual_roi / 12, 6)
    monthly_rate = monthly_roi / 100
    schedule = []
    if months == 1:
        total = principal
        base_installment = principal
    else:
        if monthly_rate > 0:
            factor = (1 + monthly_rate) ** months
            base_installment = round(principal * monthly_rate * factor / (factor - 1), 2)
        else:
            base_installment = round(principal / months, 2)
        total = 0.0
    outstanding = principal
    total_interest = 0.0
    for number in range(1, months + 1):
        opening_balance = round(outstanding, 2)
        if months == 1:
            interest_amount = 0.0
            principal_amount = principal
            due_amount = principal
            closing_balance = 0.0
        else:
            interest_amount = round(opening_balance * monthly_rate, 2)
            if number == months:
                principal_amount = opening_balance
                due_amount = round(principal_amount + interest_amount, 2)
                closing_balance = 0.0
            else:
                due_amount = base_installment
                principal_amount = round(max(0, due_amount - interest_amount), 2)
                closing_balance = round(max(0, opening_balance - principal_amount), 2)
            outstanding = closing_balance
            total = round(total + due_amount, 2)
            total_interest = round(total_interest + interest_amount, 2)
        due_date = salary_due_date_for_month(add_months(first_due, number - 1), salary_date).strftime("%Y-%m-%d")
        schedule.append({
            "installment_number": number,
            "due_date": due_date,
            "due_amount": due_amount,
            "principal_amount": round(principal_amount, 2),
            "interest_amount": round(interest_amount, 2),
            "opening_balance": round(opening_balance, 2),
            "closing_balance": round(closing_balance, 2),
            "paid_amount": 0,
            "status": "pending",
            "paid_date": "",
            "marked_by": "",
            "remarks": "",
        })
    if months == 1:
        total_interest = 0.0
    total = round(sum(item["due_amount"] for item in schedule), 2)
    return {
        "repayment_months": months,
        "repayment_total_amount": total,
        "total_repayment_amount": total,
        "installment_amount": base_installment,
        "annual_roi_percentage": annual_roi if months > 1 else 0,
        "monthly_roi_percentage": monthly_roi if months > 1 else 0,
        "interest_amount": total_interest,
        "repayment_start_date": schedule[0]["due_date"] if schedule else "",
        "repayment_end_date": schedule[-1]["due_date"] if schedule else "",
        "schedule": schedule,
    }

def get_schedule_status(row: Dict[str, Any]) -> str:
    if row.get("status") == "paid":
        return "paid"
    due_date = row.get("due_date") or ""
    try:
        if due_date and datetime.fromisoformat(due_date).date() < datetime.utcnow().date():
            return "overdue"
    except Exception:
        pass
    return row.get("status") or "pending"

def update_request_repayment_status(request_id: str) -> str:
    try:
        schedule = supabase.table('early_salary_repayment_schedule').select('*').eq('request_id', request_id).execute().data or []
    except Exception as e:
        logger.warning("Repayment schedule unavailable while updating status: %s", e)
        schedule = []
    if not schedule:
        try:
            request_rows = supabase.table('early_salary_requests').select('*').eq('id', request_id).limit(1).execute().data or []
            if request_rows:
                request_row = merge_salary_pricing_fallback(request_rows[0])
                employer_id = request_row.get("employer_id") or ""
                if not employer_id and request_row.get("employee_id"):
                    employee_rows = supabase.table('users').select('employer_id').eq('employee_id', request_row.get("employee_id")).limit(1).execute().data or []
                    employer_id = employee_rows[0].get("employer_id", "") if employee_rows else ""
                schedule = generated_repayment_schedule_rows({**request_row, "employer_id": employer_id}, employer_id)
        except Exception as exc:
            logger.warning("Generated repayment status fallback failed for %s: %s", request_id, exc)
    if not schedule:
        return "pending"
    statuses = [get_schedule_status(row) for row in schedule]
    if all(status == "paid" for status in statuses):
        repayment_status = "paid"
    elif any(status == "overdue" for status in statuses):
        repayment_status = "overdue"
    elif any(status == "paid" for status in statuses):
        repayment_status = "partial"
    else:
        repayment_status = "pending"
    supabase.table('early_salary_requests').update({
        "repayment_status": repayment_status,
        "repaid": repayment_status == "paid",
    }).eq('id', request_id).execute()
    return repayment_status

def create_repayment_schedule_rows(request_row: Dict[str, Any], employer_id: str = "") -> List[Dict[str, Any]]:
    preview = build_repayment_schedule(
        request_row.get("advance_amount", 0),
        request_row.get("repayment_months", 1),
        settings=get_employer_settings(employer_id) if employer_id else get_platform_settings(),
    )
    rows = []
    for installment in preview["schedule"]:
        rows.append({
            "id": str(uuid.uuid4()),
            "request_id": request_row["id"],
            "employee_id": request_row.get("employee_id", ""),
            "employer_id": employer_id,
            **installment,
        })
    if rows:
        try:
            supabase.table('early_salary_repayment_schedule').insert(rows).execute()
        except Exception as e:
            logger.warning("Full repayment schedule insert failed, retrying legacy schedule payload: %s", e)
            legacy_rows = [
                {k: v for k, v in row.items() if k not in ["principal_amount", "interest_amount", "opening_balance", "closing_balance"]}
                for row in rows
            ]
            try:
                supabase.table('early_salary_repayment_schedule').insert(legacy_rows).execute()
            except Exception as retry_error:
                logger.warning("Repayment schedule table unavailable; request saved without schedule rows: %s", retry_error)
                return []
    return rows

def generated_repayment_schedule_rows(request_row: Dict[str, Any], employer_id: str = "") -> List[Dict[str, Any]]:
    request_id = request_row.get("id", "")
    if not request_id:
        return []
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    if request_row.get("annual_roi_percentage") not in [None, ""]:
        settings = {**settings, "annual_roi_percentage": request_row.get("annual_roi_percentage")}
    preview = build_repayment_schedule(
        request_row.get("advance_amount", 0),
        request_row.get("repayment_months", 1),
        settings=settings,
    )
    return [
        apply_repayment_payment_fallback(
        {
            "id": f"{request_id}-{item['installment_number']}",
            "request_id": request_id,
            "employee_id": request_row.get("employee_id", ""),
            "employer_id": employer_id or request_row.get("employer_id", ""),
            **item,
        }
        )
        for item in preview["schedule"]
    ]

def repayment_payment_fallback_id(request_id: str, installment_number: Any) -> str:
    return f"repayment_payment_{request_id}_{installment_number}"

def get_repayment_payment_fallback(request_id: str, installment_number: Any) -> Optional[Dict[str, Any]]:
    if not request_id or not installment_number:
        return None
    return get_fallback_record("repayment_payments", repayment_payment_fallback_id(request_id, installment_number))

def save_repayment_payment_fallback(installment: Dict[str, Any], update: Dict[str, Any]) -> Dict[str, Any]:
    request_id = installment.get("request_id", "")
    installment_number = installment.get("installment_number") or 1
    row = {
        **installment,
        **update,
        "id": repayment_payment_fallback_id(request_id, installment_number),
        "schedule_id": installment.get("id", ""),
        "request_id": request_id,
        "installment_number": installment_number,
        "employee_id": installment.get("employee_id", ""),
        "updated_at": now_iso(),
    }
    save_fallback_record("repayment_payments", row)
    return {**installment, **update}

def apply_repayment_payment_fallback(row: Dict[str, Any]) -> Dict[str, Any]:
    payment = get_repayment_payment_fallback(row.get("request_id", ""), row.get("installment_number"))
    if not payment:
        return row
    return {
        **row,
        "paid_amount": payment.get("paid_amount", row.get("paid_amount", 0)),
        "status": payment.get("status", row.get("status", "pending")),
        "paid_date": payment.get("paid_date", row.get("paid_date", "")),
        "marked_by": payment.get("marked_by", row.get("marked_by", "")),
        "remarks": payment.get("remarks", row.get("remarks", "")),
    }

def get_next_due_for_request(request_id: str) -> Dict[str, Any]:
    try:
        rows = supabase.table('early_salary_repayment_schedule').select('*').eq('request_id', request_id).order('installment_number').execute().data or []
    except Exception as e:
        logger.warning("Repayment schedule unavailable while enriching request: %s", e)
        return {}
    pending = [{**row, "status": get_schedule_status(row)} for row in rows if get_schedule_status(row) != "paid"]
    return pending[0] if pending else {}

def schedule_rows_for_request(request_id: str) -> List[Dict[str, Any]]:
    if not request_id:
        return []
    try:
        return supabase.table('early_salary_repayment_schedule').select('*').eq('request_id', request_id).order('installment_number').execute().data or []
    except Exception as e:
        logger.warning("Repayment schedule unavailable for request %s: %s", request_id, e)
        return []

def reconcile_early_salary_request_pricing(request_row: Dict[str, Any], employee: Optional[Dict[str, Any]] = None, schedule_rows: Optional[List[Dict[str, Any]]] = None, pricing_fallbacks: Optional[Dict[str, Dict[str, Any]]] = None) -> Dict[str, Any]:
    row = merge_salary_pricing_fallback(dict(request_row or {}), pricing_fallbacks)
    normalize_early_salary_request_amounts(row)
    employee = employee or {}
    schedule_rows = schedule_rows if schedule_rows is not None else schedule_rows_for_request(row.get("id", ""))
    schedule_rows = sorted(schedule_rows or [], key=lambda r: int(r.get("installment_number") or 0))
    schedule_total = round(sum(parse_money_value(r.get("due_amount"), 0) for r in schedule_rows), 2)
    if schedule_rows:
        stored_months = int(row.get("repayment_months") or 0)
        if stored_months <= 1 and len(schedule_rows) > 1:
            row["repayment_months"] = len(schedule_rows)
        elif stored_months <= 0:
            row["repayment_months"] = len(schedule_rows)
        if schedule_total > 0:
            row["repayment_total_amount"] = schedule_total
            row["total_repayment_amount"] = schedule_total
        if parse_money_value(row.get("installment_amount"), 0) <= 0:
            row["installment_amount"] = parse_money_value(schedule_rows[0].get("due_amount"), 0)
    months = normalize_repayment_months(row.get("repayment_months") or 1)
    row["repayment_months"] = months
    advance_amount = parse_money_value(row.get("advance_amount"), 0)
    platform_fee = parse_money_value(row.get("platform_fee"), 0)
    processing_fee = parse_money_value(row.get("processing_fee"), 0)
    net_disbursed = parse_money_value(row.get("disbursed_amount"), 0)
    if net_disbursed <= 0 and advance_amount > 0:
        net_disbursed = round(max(0, advance_amount - platform_fee - processing_fee), 2)
    fee_gap = round(max(0, advance_amount - net_disbursed), 2)
    if fee_gap > 0 and platform_fee + processing_fee <= 0:
        if months == 1:
            platform_fee = fee_gap
        else:
            processing_fee = fee_gap
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    if platform_fee <= 0 and months == 1 and advance_amount > 0:
        platform_fee = calculate_platform_fee(advance_amount, employee.get("employer_id"), settings)
    if processing_fee <= 0 and months > 1 and advance_amount > 0:
        processing_fee = calculate_processing_fee(advance_amount, settings)
    if net_disbursed <= 0 and advance_amount > 0:
        net_disbursed = round(max(0, advance_amount - platform_fee - processing_fee), 2)
    repayment = build_repayment_schedule(advance_amount, months, settings=settings)
    total_repayment = parse_money_value(row.get("total_repayment_amount") or row.get("repayment_total_amount"), 0)
    if total_repayment <= 0:
        total_repayment = repayment["total_repayment_amount"]
    interest_amount = parse_money_value(row.get("interest_amount"), 0)
    if interest_amount <= 0 and months > 1:
        interest_amount = round(max(0, total_repayment - advance_amount), 2)
    row.update({
        "platform_fee": round(platform_fee, 2),
        "processing_fee": round(processing_fee, 2),
        "disbursed_amount": round(net_disbursed, 2),
        "repayment_total_amount": round(total_repayment, 2),
        "total_repayment_amount": round(total_repayment, 2),
        "installment_amount": parse_money_value(row.get("installment_amount"), repayment["installment_amount"]),
        "annual_roi_percentage": parse_money_value(row.get("annual_roi_percentage"), repayment["annual_roi_percentage"]),
        "monthly_roi_percentage": parse_money_value(row.get("monthly_roi_percentage"), repayment["monthly_roi_percentage"]),
        "interest_amount": round(interest_amount, 2),
    })
    save_salary_pricing_fallback(row)
    return row

def normalize_expense(expense: Dict[str, Any]) -> Dict[str, Any]:
    expense.setdefault("claim_number", "")
    expense.setdefault("details", {})
    if isinstance(expense.get("details"), str):
        try:
            expense["details"] = json.loads(expense["details"] or "{}")
        except Exception:
            expense["details"] = {}
    expense.setdefault("receipt", {})
    if isinstance(expense.get("receipt"), str):
        try:
            expense["receipt"] = json.loads(expense["receipt"] or "{}")
        except Exception:
            expense["receipt"] = {}
    expense.setdefault("expense_date", "")
    expense.setdefault("approver_remarks", "")
    expense.setdefault("payout_status", "credited" if expense.get("status") == "approved" else "not_credited")
    expense.setdefault("credited_to_wallet_at", "")
    return expense

def resolve_expense_supervisor(expense: Dict[str, Any], employee_profile: Optional[Dict[str, Any]] = None, supervisor_id: Optional[str] = None, supervisor_employee_id: Optional[str] = None) -> Tuple[Optional[str], Dict[str, Any]]:
    details = dict(expense.get("details") or {})
    profile = dict(employee_profile or {})
    assigned_supervisor_id = details.get("supervisor_id") or profile.get("supervisor_id") or ""
    if not assigned_supervisor_id:
        return None, details
    requested_ids = {str(supervisor_id or ""), str(supervisor_employee_id or "")}
    if str(assigned_supervisor_id) in requested_ids:
        return str(assigned_supervisor_id), details
    return None, details

def employee_profile_id(user_id: str) -> str:
    return f"employee_profile_{user_id}"


def build_expense_update_payload(action: str, remarks: str = "", *, include_remarks: bool = False, include_payout: bool = False) -> Dict[str, Any]:
    payload: Dict[str, Any] = {
        "status": action,
        "reviewed_at": now_iso(),
    }
    if include_remarks and remarks:
        payload["approver_remarks"] = remarks
    if include_payout:
        payload["payout_status"] = "credited" if action == "approved" else "not_credited"
    return payload

def merge_employee_profile(user: Dict[str, Any]) -> Dict[str, Any]:
    profile = get_fallback_record("employee_profiles", employee_profile_id(user["id"])) or {}
    user.setdefault("branch_location", profile.get("branch_location", ""))
    user.setdefault("supervisor_id", profile.get("supervisor_id", ""))
    user.setdefault("supervisor_name", profile.get("supervisor_name", ""))
    user.setdefault("department_id", profile.get("department_id", ""))
    user.setdefault("team_id", profile.get("team_id", ""))
    user.setdefault("team_name", profile.get("team_name", ""))
    user["branch_location"] = user.get("branch_location") or profile.get("branch_location", "")
    user["supervisor_id"] = user.get("supervisor_id") or profile.get("supervisor_id", "")
    user["supervisor_name"] = user.get("supervisor_name") or profile.get("supervisor_name", "")
    user["department_id"] = user.get("department_id") or profile.get("department_id", "")
    user["team_id"] = user.get("team_id") or profile.get("team_id", "")
    user["team_name"] = user.get("team_name") or profile.get("team_name", "")
    return user

def save_employee_profile(user: Dict[str, Any], data: Dict[str, Any]) -> None:
    if not any(key in data for key in ["branch_location", "supervisor_id", "supervisor_name", "department_id", "team_id", "team_name"]):
        return
    existing = get_fallback_record("employee_profiles", employee_profile_id(user["id"])) or {}
    save_fallback_record("employee_profiles", {
        "id": employee_profile_id(user["id"]),
        "employee_id": user.get("employee_id", ""),
        "user_id": user["id"],
        "branch_location": data.get("branch_location", user.get("branch_location", existing.get("branch_location", ""))) or "",
        "supervisor_id": data.get("supervisor_id", user.get("supervisor_id", existing.get("supervisor_id", ""))) or "",
        "supervisor_name": data.get("supervisor_name", user.get("supervisor_name", existing.get("supervisor_name", ""))) or "",
        "department_id": data.get("department_id", user.get("department_id", existing.get("department_id", ""))) or "",
        "team_id": data.get("team_id", user.get("team_id", existing.get("team_id", ""))) or "",
        "team_name": data.get("team_name", user.get("team_name", existing.get("team_name", ""))) or "",
        "updated_at": now_iso(),
    })

def list_employer_departments(employer_id: str, include_inactive: bool = False) -> List[Dict[str, Any]]:
    try:
        rows = supabase.table("departments").select("*").eq("employer_id", employer_id).order("name").execute().data or []
    except Exception as e:
        logger.warning("Falling back to stored departments: %s", e)
        rows = [row for row in list_fallback_records_by_type("departments") if row.get("employer_id") == employer_id]
    if not include_inactive:
        rows = [row for row in rows if row.get("active", True)]
    return sorted(rows, key=lambda row: str(row.get("name", "")).lower())

def list_employer_teams(employer_id: str, department_id: str = "", include_inactive: bool = False) -> List[Dict[str, Any]]:
    try:
        query = supabase.table("department_teams").select("*").eq("employer_id", employer_id)
        if department_id:
            query = query.eq("department_id", department_id)
        rows = query.order("name").execute().data or []
    except Exception as e:
        logger.warning("Falling back to stored department teams: %s", e)
        rows = [row for row in list_fallback_records_by_type("department_teams") if row.get("employer_id") == employer_id]
        if department_id:
            rows = [row for row in rows if row.get("department_id") == department_id]
    if not include_inactive:
        rows = [row for row in rows if row.get("active", True)]
    return sorted(rows, key=lambda row: str(row.get("name", "")).lower())

def save_department_record(row: Dict[str, Any]) -> Dict[str, Any]:
    row = {**row, "updated_at": now_iso()}
    try:
        data = supabase.table("departments").upsert(row).execute().data or []
        return data[0] if data else row
    except Exception as e:
        logger.warning("Falling back to stored department record: %s", e)
        save_fallback_record("departments", row)
        return row

def save_team_record(row: Dict[str, Any]) -> Dict[str, Any]:
    row = {**row, "updated_at": now_iso()}
    try:
        data = supabase.table("department_teams").upsert(row).execute().data or []
        return data[0] if data else row
    except Exception as e:
        logger.warning("Falling back to stored department team record: %s", e)
        save_fallback_record("department_teams", row)
        return row

def get_department_record(employer_id: str, department_id: str) -> Optional[Dict[str, Any]]:
    return next((row for row in list_employer_departments(employer_id, include_inactive=True) if row.get("id") == department_id), None)

def get_team_record(employer_id: str, team_id: str) -> Optional[Dict[str, Any]]:
    return next((row for row in list_employer_teams(employer_id, include_inactive=True) if row.get("id") == team_id), None)

def employee_is_org_supervisor(employer_id: str, employee_id: str) -> bool:
    if not employee_id:
        return False
    return any(row.get("head_employee_id") == employee_id for row in list_employer_departments(employer_id)) or any(
        row.get("leader_employee_id") == employee_id for row in list_employer_teams(employer_id)
    )

def validate_existing_employer_employee(employer_id: str, employee_id: str, label: str = "Employee") -> Dict[str, Any]:
    employee_id = str(employee_id or "").strip()
    if not employee_id:
        raise HTTPException(status_code=400, detail=f"{label} is required")
    rows = supabase.table("users").select("*").eq("employee_id", employee_id).eq("role", "employee").eq("employer_id", employer_id).limit(1).execute().data or []
    if not rows:
        raise HTTPException(status_code=400, detail=f"{label} must be an existing employee for this employer")
    employee = rows[0]
    merge_employee_profile(employee)
    return employee

def resolve_employee_org_mapping(employer_id: str, data: Dict[str, Any], *, employee_id: str = "") -> Dict[str, Any]:
    department_id = str(data.get("department_id") or "").strip()
    team_id = str(data.get("team_id") or "").strip()
    if not department_id:
        raise HTTPException(status_code=400, detail="Department mapping is required before employee can be saved")
    department = get_department_record(employer_id, department_id)
    if not department or department.get("active") is False:
        raise HTTPException(status_code=400, detail="Selected department is not available")
    team = get_team_record(employer_id, team_id) if team_id else None
    if team_id and (not team or team.get("active") is False or team.get("department_id") != department_id):
        raise HTTPException(status_code=400, detail="Selected team is not available for this department")
    supervisor_id = str((team or {}).get("leader_employee_id") or department.get("head_employee_id") or "").strip()
    supervisor_name = str((team or {}).get("leader_name") or department.get("head_name") or "").strip()
    supervisor_role = "team_leader" if team else "department_head"
    if not supervisor_id:
        raise HTTPException(status_code=400, detail="Department/team supervisor mapping is incomplete")
    if employee_id and supervisor_id == employee_id:
        if supervisor_role in {"team_leader", "department_head"}:
            supervisor_id = ""
            supervisor_name = ""
            supervisor_role = "self_head"
        else:
            raise HTTPException(status_code=400, detail="Employee cannot be their own supervisor")
    return {
        "department_id": department_id,
        "department": department.get("name", ""),
        "team_id": team.get("id", "") if team else "",
        "team_name": team.get("name", "") if team else "",
        "supervisor_id": supervisor_id,
        "supervisor_name": supervisor_name,
        "supervisor_role": supervisor_role,
    }

def enrich_departments_payload(employer_id: str, employees: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    departments = list_employer_departments(employer_id)
    teams = list_employer_teams(employer_id)
    if employees is None:
        employees = get_employer_employee_rows(employer_id, "*")
    for employee in employees:
        merge_employee_profile(employee)
    department_counts: Dict[str, int] = {}
    team_counts: Dict[str, int] = {}
    for employee in employees:
        department_counts[employee.get("department_id", "")] = department_counts.get(employee.get("department_id", ""), 0) + 1
        team_counts[employee.get("team_id", "")] = team_counts.get(employee.get("team_id", ""), 0) + 1
    teams_by_department: Dict[str, List[Dict[str, Any]]] = {}
    for team in teams:
        team["member_count"] = team_counts.get(team.get("id", ""), 0)
        teams_by_department.setdefault(team.get("department_id", ""), []).append(team)
    for department in departments:
        department["employee_count"] = department_counts.get(department.get("id", ""), 0)
        department["team_count"] = len(teams_by_department.get(department.get("id", ""), []))
        department["teams"] = teams_by_department.get(department.get("id", ""), [])
    return {"success": True, "departments": departments, "teams": teams}

def employer_branding_id(employer_id: str) -> str:
    return f"employer_branding_{employer_id}"

def merge_employer_branding(employer: Dict[str, Any]) -> Dict[str, Any]:
    employer_id = employer.get("id") or employer.get("employer_id") or ""
    branding = get_fallback_record("employer_branding", employer_branding_id(employer_id)) if employer_id else {}
    branding = branding or {}
    apply_employer_branding(employer, branding)
    return employer

def apply_employer_branding(employer: Dict[str, Any], branding: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    branding = branding or {}
    employer["company_logo_name"] = branding.get("company_logo_name", employer.get("company_logo_name", "") or "")
    employer["company_logo_type"] = branding.get("company_logo_type", employer.get("company_logo_type", "") or "")
    employer["company_logo_base64"] = branding.get("company_logo_base64", employer.get("company_logo_base64", "") or "")
    employer["employee_logo_name"] = branding.get("employee_logo_name", employer.get("employee_logo_name", "") or "")
    employer["employee_logo_type"] = branding.get("employee_logo_type", employer.get("employee_logo_type", "") or "")
    employer["employee_logo_base64"] = branding.get("employee_logo_base64", employer.get("employee_logo_base64", "") or "")
    return employer

def save_employer_branding(employer_id: str, data: Dict[str, Any]) -> None:
    logo_keys = [
        "company_logo_name", "company_logo_type", "company_logo_base64",
        "employee_logo_name", "employee_logo_type", "employee_logo_base64",
    ]
    if not any(key in data for key in logo_keys):
        return
    existing = get_fallback_record("employer_branding", employer_branding_id(employer_id)) or {}
    save_fallback_record("employer_branding", {
        "id": employer_branding_id(employer_id),
        "employee_id": employer_id,
        "employer_id": employer_id,
        "company_logo_name": data.get("company_logo_name", existing.get("company_logo_name", "")) or "",
        "company_logo_type": data.get("company_logo_type", existing.get("company_logo_type", "")) or "",
        "company_logo_base64": data.get("company_logo_base64", existing.get("company_logo_base64", "")) or "",
        "employee_logo_name": data.get("employee_logo_name", existing.get("employee_logo_name", "")) or "",
        "employee_logo_type": data.get("employee_logo_type", existing.get("employee_logo_type", "")) or "",
        "employee_logo_base64": data.get("employee_logo_base64", existing.get("employee_logo_base64", "")) or "",
        "updated_at": now_iso(),
    })

def money(value: Any) -> str:
    try:
        return f"Rs. {float(value or 0):,.2f}"
    except Exception:
        return "Rs. 0.00"

def document_public_payload(document: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in document.items() if k != "document_base64"}

def generated_document_key(document_type: str, source_type: str, source_id: str) -> str:
    return f"{document_type}:{source_type}:{source_id}"

def read_generated_document_by_key(document_type: str, source_type: str, source_id: str) -> Optional[Dict[str, Any]]:
    try:
        rows = (
            supabase.table("generated_documents")
            .select("*")
            .eq("document_type", document_type)
            .eq("source_type", source_type)
            .eq("source_id", source_id)
            .limit(1)
            .execute()
            .data
            or []
        )
        if rows:
            return rows[0]
    except Exception as exc:
        logger.warning("Generated documents table read skipped: %s", exc)
    return get_fallback_record("generated_documents", generated_document_key(document_type, source_type, source_id))

def read_generated_document(document_id: str) -> Optional[Dict[str, Any]]:
    try:
        rows = supabase.table("generated_documents").select("*").eq("id", document_id).limit(1).execute().data or []
        if rows:
            return rows[0]
    except Exception as exc:
        logger.warning("Generated document read skipped: %s", exc)
    return get_fallback_record("generated_documents", document_id)

def list_generated_documents_for_source(source_type: str, source_id: str) -> List[Dict[str, Any]]:
    try:
        rows = (
            supabase.table("generated_documents")
            .select("*")
            .eq("source_type", source_type)
            .eq("source_id", source_id)
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        if rows:
            return rows
    except Exception as exc:
        logger.warning("Generated documents table list skipped: %s", exc)
    return [
        row for row in list_fallback_records_by_type("generated_documents")
        if row.get("source_type") == source_type and row.get("source_id") == source_id
    ]

def save_generated_document(document: Dict[str, Any]) -> Dict[str, Any]:
    existing = read_generated_document_by_key(document["document_type"], document["source_type"], document["source_id"])
    if existing:
        replacement = {
            **existing,
            "document_number": document.get("document_number", existing.get("document_number", "")),
            "document_name": document.get("document_name", existing.get("document_name", "")),
            "document_base64": document.get("document_base64", existing.get("document_base64", "")),
            "mime_type": document.get("mime_type", existing.get("mime_type", "application/pdf")),
        }
        if document.get("email_sent_at") and document.get("email_sent_at") != existing.get("email_sent_at"):
            replacement["email_sent_at"] = document["email_sent_at"]
        if replacement != existing:
            try:
                supabase.table("generated_documents").update({
                    "document_number": replacement.get("document_number", ""),
                    "document_name": replacement.get("document_name", ""),
                    "document_base64": replacement.get("document_base64", ""),
                    "mime_type": replacement.get("mime_type", "application/pdf"),
                    "email_sent_at": replacement.get("email_sent_at", ""),
                }).eq("id", existing["id"]).execute()
            except Exception:
                pass
            save_fallback_record("generated_documents", replacement)
            _FALLBACK_DOCS_CACHE["rows"] = None
            return replacement
        return existing
    row = {
        **document,
        "id": document.get("id") or generated_document_key(document["document_type"], document["source_type"], document["source_id"]),
        "mime_type": "application/pdf",
        "email_sent_at": document.get("email_sent_at", ""),
        "created_at": document.get("created_at") or now_iso(),
    }
    try:
        res = supabase.table("generated_documents").upsert(row, on_conflict="document_type,source_type,source_id").execute()
        if res.data:
            return res.data[0]
    except Exception as exc:
        logger.warning("Generated documents table save skipped; using fallback: %s", exc)
    save_fallback_record("generated_documents", row)
    _FALLBACK_DOCS_CACHE["rows"] = None
    return row

def attach_generated_documents(row: Dict[str, Any], source_type: str) -> Dict[str, Any]:
    row["generated_documents"] = [
        document_public_payload(doc) for doc in list_generated_documents_for_source(source_type, row.get("id", ""))
    ]
    return row

# Columns of generated_documents WITHOUT document_base64 (the PDF itself). Lists only
# need the metadata; the PDF is downloaded separately when the user opens it.
GENERATED_DOCUMENT_LIST_COLUMNS = (
    "id,document_type,source_type,source_id,employer_id,employee_id,"
    "document_number,document_name,mime_type,email_sent_at,created_at"
)
_FALLBACK_DOCS_CACHE: Dict[str, Any] = {"at": 0.0, "rows": None}
FALLBACK_DOCS_CACHE_SECONDS = 60

def _fallback_generated_documents() -> List[Dict[str, Any]]:
    """Old fallback copies (only used when the table write once failed). Cached 60 s."""
    now = time.monotonic()
    if _FALLBACK_DOCS_CACHE["rows"] is None or now - _FALLBACK_DOCS_CACHE["at"] > FALLBACK_DOCS_CACHE_SECONDS:
        _FALLBACK_DOCS_CACHE["rows"] = list_fallback_records_by_type("generated_documents")
        _FALLBACK_DOCS_CACHE["at"] = now
    return _FALLBACK_DOCS_CACHE["rows"] or []

def attach_generated_documents_bulk(rows: List[Dict[str, Any]], source_type: str) -> List[Dict[str, Any]]:
    """
    Same result as calling attach_generated_documents() on every row, but with ONE
    query per 100 rows instead of one (or a full fallback scan) per row, and without
    downloading the PDFs. This was the main cause of 5-10 s loads on Wallet/History.
    """
    ids = [str(r.get("id")) for r in rows if r.get("id")]
    by_source: Dict[str, List[Dict[str, Any]]] = {}
    for start in range(0, len(ids), 100):
        chunk = ids[start:start + 100]
        try:
            docs = (
                supabase.table("generated_documents")
                .select(GENERATED_DOCUMENT_LIST_COLUMNS)
                .eq("source_type", source_type)
                .in_("source_id", chunk)
                .order("created_at", desc=True)
                .execute()
                .data
                or []
            )
        except Exception as exc:
            logger.warning("Bulk generated documents list skipped: %s", exc)
            docs = []
        for doc in docs:
            by_source.setdefault(str(doc.get("source_id")), []).append(doc)
    missing = {i for i in ids if i not in by_source}
    if missing:
        for doc in _fallback_generated_documents():
            sid = str(doc.get("source_id"))
            if doc.get("source_type") == source_type and sid in missing:
                by_source.setdefault(sid, []).append(doc)
    for row in rows:
        row["generated_documents"] = [document_public_payload(doc) for doc in by_source.get(str(row.get("id")), [])]
    return rows

def assert_generated_document_access(document: Dict[str, Any], user: Dict[str, Any]) -> None:
    if user.get("role") == "admin":
        return
    if user.get("role") == "employer" and user.get("sub") == document.get("employer_id"):
        return
    if user.get("role") in {"employee", "customer"} and user.get("employee_id") == document.get("employee_id"):
        return
    raise HTTPException(status_code=403, detail="Document access denied")

def employer_letter_pdf(document_title: str, employer: Dict[str, Any], employee: Dict[str, Any], details: List[Tuple[str, Any]], footer_note: str, repayment_schedule: Optional[List[Dict[str, Any]]] = None) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image as PdfImage
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=36, leftMargin=36, topMargin=34, bottomMargin=34)
    styles = getSampleStyleSheet()
    story = []
    logo_base64 = employer.get("company_logo_base64") or ""
    if logo_base64:
        try:
            story.append(PdfImage(BytesIO(base64.b64decode(logo_base64)), width=92, height=54))
            story.append(Spacer(1, 10))
        except Exception as exc:
            logger.warning("Unable to render employer logo in PDF: %s", exc)
    company_name = employer.get("company_name") or employer.get("name") or "Employer"
    story.append(Paragraph(f"<b>{html.escape(company_name)}</b>", styles["Title"]))
    if employer.get("email"):
        story.append(Paragraph(html.escape(employer.get("email", "")), styles["Normal"]))
    story.append(Spacer(1, 18))
    story.append(Paragraph(f"<b>{html.escape(document_title)}</b>", styles["Heading2"]))
    story.append(Paragraph(f"Employee: {html.escape(employee.get('name') or employee.get('employee_id') or '-')}", styles["Normal"]))
    story.append(Paragraph(f"Employee ID: {html.escape(employee.get('employee_id') or '-')}", styles["Normal"]))
    story.append(Spacer(1, 14))
    table_data = [["Particular", "Value"]] + [[str(label), str(value if value is not None else "-")] for label, value in details]
    table = Table(table_data, colWidths=[180, 300])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eff6ff")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#1e3a8a")),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#dbeafe")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    story.append(table)
    if repayment_schedule:
        story.append(Spacer(1, 18))
        story.append(Paragraph("<b>Repayment Schedule</b>", styles["Heading3"]))
        schedule_data = [["No.", "Due Date", "Amount", "Principal", "Interest", "Paid", "Status"]]
        for row in repayment_schedule:
            schedule_data.append([
                str(row.get("installment_number") or "-"),
                str(row.get("due_date") or "-"),
                money(row.get("due_amount")),
                money(row.get("principal_amount")),
                money(row.get("interest_amount")),
                money(row.get("paid_amount")),
                str(row.get("status") or "pending").upper(),
            ])
        schedule_table = Table(schedule_data, colWidths=[34, 76, 76, 76, 68, 68, 82], repeatRows=1)
        schedule_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eff6ff")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#1e3a8a")),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#dbeafe")),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("ALIGN", (0, 0), (0, -1), "CENTER"),
            ("ALIGN", (2, 1), (5, -1), "RIGHT"),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        story.append(schedule_table)
    story.append(Spacer(1, 20))
    story.append(Paragraph(html.escape(footer_note), styles["Italic"]))
    story.append(Spacer(1, 28))
    story.append(Paragraph("Authorised Signatory", styles["Normal"]))
    doc.build(story)
    return buffer.getvalue()

def get_employee_and_employer(employee_id: str) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    employee_rows = supabase.table("users").select("*").eq("employee_id", employee_id).eq("role", "employee").limit(1).execute().data or []
    if not employee_rows:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = merge_employee_profile(employee_rows[0])
    employer_id = employee.get("employer_id", "")
    employer_rows = supabase.table("users").select("*").eq("id", employer_id).eq("role", "employer").limit(1).execute().data or []
    employer = merge_employer_branding(employer_rows[0]) if employer_rows else {"id": employer_id, "company_name": employee.get("employer_name", "")}
    return employee, employer

def canonical_early_salary_document_row(request_row: Dict[str, Any], employee: Dict[str, Any]) -> Dict[str, Any]:
    source = dict(request_row or {})
    request_id = source.get("id", "")
    if request_id:
        try:
            rows = supabase.table('early_salary_requests').select('*').eq('id', request_id).limit(1).execute().data or []
            if rows:
                source = {**rows[0], **source}
        except Exception as exc:
            logger.warning("Unable to reload early salary request for advice %s: %s", request_id, exc)
    return reconcile_early_salary_request_pricing(source, employee)

def repayment_schedule_for_document(request_row: Dict[str, Any], employer_id: str) -> List[Dict[str, Any]]:
    request_id = request_row.get("id", "")
    if request_id:
        try:
            rows = supabase.table('early_salary_repayment_schedule').select('*').eq('request_id', request_id).order('installment_number').execute().data or []
            if rows:
                return [{**row, "status": get_schedule_status(row)} for row in rows]
        except Exception as exc:
            logger.warning("Unable to load repayment schedule for advice %s: %s", request_id, exc)
    try:
        preview = build_repayment_schedule(
            request_row.get("advance_amount", 0),
            request_row.get("repayment_months", 1),
            settings={"annual_roi_percentage": request_row.get("annual_roi_percentage", 0)},
        )
        return [
            {
                "id": f"{request_id}-{item['installment_number']}",
                "request_id": request_id,
                "employee_id": request_row.get("employee_id", ""),
                "employer_id": employer_id,
                **item,
            }
            for item in preview["schedule"]
        ]
    except Exception as exc:
        logger.warning("Unable to build repayment schedule for advice %s: %s", request_id, exc)
        return []

def create_early_salary_advice(request_row: Dict[str, Any]) -> Dict[str, Any]:
    employee, employer = get_employee_and_employer(request_row.get("employee_id", ""))
    request_row = canonical_early_salary_document_row(request_row, employee)
    existing_document = read_generated_document_by_key("early_salary_disbursement_advice", "early_salary", request_row.get("id", ""))
    document_number = existing_document.get("document_number") if existing_document else ""
    document_number = document_number or f"ESA-{datetime.utcnow().strftime('%Y%m%d')}-{str(request_row.get('id', ''))[:6].upper()}"
    schedule_rows = repayment_schedule_for_document(request_row, employer.get("id") or employee.get("employer_id", ""))
    details = [
        ("Advice Number", document_number),
        ("Request Date", request_row.get("request_date", "-")),
        ("Disbursed Date", request_row.get("disbursed_at", now_iso())),
        ("Advance Amount", money(request_row.get("advance_amount"))),
        ("Platform Fee", money(request_row.get("platform_fee"))),
        ("Processing Fee", money(request_row.get("processing_fee"))),
        ("Net Disbursed", money(request_row.get("disbursed_amount") or request_row.get("advance_amount"))),
        ("Repayment Months", request_row.get("repayment_months") or 1),
        ("Installment Amount", money(request_row.get("installment_amount"))),
        ("Interest Amount", money(request_row.get("interest_amount"))),
        ("Annual ROI", f"{request_row.get('annual_roi_percentage') or 0}%"),
        ("Monthly ROI", f"{request_row.get('monthly_roi_percentage') or 0}%"),
        ("Total Repayment", money(request_row.get("total_repayment_amount") or request_row.get("repayment_total_amount") or request_row.get("advance_amount"))),
        ("Bank", f"{request_row.get('bank_name') or employee.get('bank_name') or '-'} / {request_row.get('ifsc_code') or employee.get('ifsc_code') or '-'}"),
    ]
    pdf = employer_letter_pdf(
        "Early Salary Disbursement Advice",
        employer,
        employee,
        details,
        "This is a system-generated disbursement advice issued on behalf of the employer.",
        repayment_schedule=schedule_rows,
    )
    return save_generated_document({
        "document_type": "early_salary_disbursement_advice",
        "source_type": "early_salary",
        "source_id": request_row.get("id", ""),
        "employer_id": employer.get("id") or employee.get("employer_id", ""),
        "employee_id": employee.get("employee_id", ""),
        "document_number": document_number,
        "document_name": f"{document_number}.pdf",
        "document_base64": base64.b64encode(pdf).decode(),
    })

def refresh_generated_document_content(document: Dict[str, Any]) -> Dict[str, Any]:
    if document.get("document_type") == "early_salary_disbursement_advice" and document.get("source_type") == "early_salary":
        try:
            rows = supabase.table('early_salary_requests').select('*').eq('id', document.get("source_id", "")).limit(1).execute().data or []
            if rows:
                return create_early_salary_advice(rows[0])
        except Exception as exc:
            logger.warning("Unable to refresh early salary advice %s: %s", document.get("id"), exc)
    return document

def create_expense_advice(expense_row: Dict[str, Any]) -> Dict[str, Any]:
    employee, employer = get_employee_and_employer(expense_row.get("employee_id", ""))
    details_payload = expense_row.get("details") or {}
    document_number = f"EXA-{datetime.utcnow().strftime('%Y%m%d')}-{str(expense_row.get('id', ''))[:6].upper()}"
    details = [
        ("Advice Number", document_number),
        ("Claim Number", expense_row.get("claim_number") or expense_row.get("id")),
        ("Expense Date", expense_row.get("expense_date", "-")),
        ("Approved Date", expense_row.get("reviewed_at", now_iso())),
        ("Category", expense_row.get("category", "-")),
        ("Description", expense_row.get("description", "-")),
        ("Approved Amount", money(expense_row.get("amount"))),
        ("Department", details_payload.get("department_name") or employee.get("department") or "-"),
        ("Team", details_payload.get("team_name") or employee.get("team_name") or "-"),
        ("Supervisor", details_payload.get("supervisor_name") or employee.get("supervisor_name") or "-"),
        ("Wallet Status", expense_row.get("payout_status") or "credited"),
    ]
    pdf = employer_letter_pdf("Expense Reimbursement Approval Advice", employer, employee, details, "This is a system-generated expense approval advice issued on behalf of the employer.")
    return save_generated_document({
        "document_type": "expense_approval_advice",
        "source_type": "expense",
        "source_id": expense_row.get("id", ""),
        "employer_id": employer.get("id") or employee.get("employer_id", ""),
        "employee_id": employee.get("employee_id", ""),
        "document_number": document_number,
        "document_name": f"{document_number}.pdf",
        "document_base64": base64.b64encode(pdf).decode(),
    })

def smtp_config() -> Dict[str, Any]:
    config = {
        "host": os.environ.get("SMTP_HOST", ""),
        "port": int(os.environ.get("SMTP_PORT", "587") or 587),
        "username": os.environ.get("SMTP_USERNAME", ""),
        "password": os.environ.get("SMTP_PASSWORD", ""),
        "from_email": (os.environ.get("SMTP_FROM_EMAIL", "") or os.environ.get("SMTP_USERNAME", "")).strip(),
        "from_name": os.environ.get("SMTP_FROM_NAME", "Advance Money"),
        "use_tls": os.environ.get("SMTP_USE_TLS", "true").lower() not in {"0", "false", "no"},
    }
    config["host"] = config["host"].strip()
    config["username"] = config["username"].strip()
    if "gmail" in config["host"].lower():
        config["password"] = config["password"].replace(" ", "")  # Google shows app passwords in groups of 4
    if not config["host"] or not config["from_email"]:
        raise HTTPException(status_code=503, detail="Email service is not configured")
    return config

def smtp_send(config: Dict[str, Any], msg: EmailMessage, to_addrs: Optional[List[str]] = None) -> None:
    """One way to send mail: port 465 uses SSL, other ports STARTTLS (when SMTP_USE_TLS is on)."""
    if int(config["port"]) == 465:
        smtp_cm = smtplib.SMTP_SSL(config["host"], config["port"], timeout=20)
    else:
        smtp_cm = smtplib.SMTP(config["host"], config["port"], timeout=20)
    with smtp_cm as smtp:
        if int(config["port"]) != 465 and config["use_tls"]:
            smtp.starttls()
        if config["username"] and config["password"]:
            smtp.login(config["username"], config["password"])
        smtp.send_message(msg, to_addrs=to_addrs)

def send_generated_document_email(document: Dict[str, Any], user: Dict[str, Any]) -> Dict[str, Any]:
    if user.get("role") not in {"admin", "employer"}:
        raise HTTPException(status_code=403, detail="Only admin or employer can send document email")
    assert_generated_document_access(document, user)
    employee, employer = get_employee_and_employer(document.get("employee_id", ""))
    employee_email = employee.get("email", "")
    employer_email = employer.get("email", "")
    if not employee_email:
        raise HTTPException(status_code=400, detail="Employee email is not available")
    config = smtp_config()
    msg = EmailMessage()
    msg["Subject"] = f"{document.get('document_number') or 'Advice'} - {document.get('document_type', '').replace('_', ' ').title()}"
    msg["From"] = f"{config['from_name']} <{config['from_email']}>"
    msg["To"] = employee_email
    if employer_email:
        msg["Cc"] = employer_email
    msg.set_content(
        f"Dear {employee.get('name') or 'Employee'},\n\n"
        f"Please find attached {document.get('document_name') or 'your advice document'} issued by "
        f"{employer.get('company_name') or employer.get('name') or 'your employer'}.\n\n"
        "Regards,\nEarly Salary"
    )
    pdf_bytes = base64.b64decode(document.get("document_base64") or "")
    msg.add_attachment(pdf_bytes, maintype="application", subtype="pdf", filename=document.get("document_name") or "advice.pdf")
    recipients = [employee_email] + ([employer_email] if employer_email else [])
    smtp_send(config, msg, recipients)
    updated = {**document, "email_sent_at": now_iso()}
    save_generated_document(updated)
    return document_public_payload(updated)

def fallback_type(table_name: str) -> str:
    return f"{FALLBACK_TYPE_PREFIX}{table_name}"

def fallback_amount(row: Dict[str, Any]) -> float:
    for key in ("amount", "coverage_amount", "premium_amount", "amount_due", "saved_amount", "net_worth", "total_assets"):
        try:
            value = float(row.get(key) or 0)
            if value:
                return value
        except (TypeError, ValueError):
            continue
    return 0.0

def encode_fallback_record(table_name: str, row: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "employee_id": row.get("employee_id", ""),
        "merchant": json.dumps(row),
        "amount": fallback_amount(row),
        "date": row.get("updated_at") or row.get("created_at") or now_iso(),
        "type": fallback_type(table_name),
        "icon": table_name,
    }

def decode_fallback_record(row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    try:
        value = json.loads(row.get("merchant") or "{}")
        return value if isinstance(value, dict) else None
    except Exception as e:
        logger.warning(f"Unable to decode fallback record {row.get('id')}: {str(e)}")
        return None

def save_fallback_record(table_name: str, row: Dict[str, Any]) -> None:
    try:
        supabase.table("transactions").upsert(encode_fallback_record(table_name, row)).execute()
    except Exception as e:
        logger.error(f"Persistent fallback save failed for {table_name}: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail="Unable to save data. Please run backend/schema.sql in Supabase and confirm the transactions table exists.",
        )

def list_fallback_records(table_name: str, employee_id: str) -> List[Dict[str, Any]]:
    try:
        rows = (
            supabase.table("transactions")
            .select("*")
            .eq("employee_id", employee_id)
            .eq("type", fallback_type(table_name))
            .execute()
            .data
            or []
        )
    except Exception as e:
        logger.warning(f"Unable to read fallback records for {table_name}: {str(e)}")
        return []
    records = [record for record in (decode_fallback_record(row) for row in rows) if record]
    records.sort(key=lambda record: record.get("updated_at") or record.get("created_at") or "", reverse=True)
    return records

def get_fallback_record(table_name: str, item_id: str) -> Optional[Dict[str, Any]]:
    try:
        rows = (
            supabase.table("transactions")
            .select("*")
            .eq("id", item_id)
            .eq("type", fallback_type(table_name))
            .limit(1)
            .execute()
            .data
            or []
        )
    except Exception as e:
        logger.warning(f"Unable to read fallback record for {table_name}: {str(e)}")
        return None
    return decode_fallback_record(rows[0]) if rows else None

def validate_document_size(document_base64: str) -> None:
    if len(document_base64 or "") > MAX_DOCUMENT_BASE64_LENGTH:
        raise HTTPException(status_code=413, detail="File is too large. Please upload a file up to 2 MB.")

def validate_base64_file(document_base64: str, required_message: str = "Document is required") -> bytes:
    if not document_base64:
        raise HTTPException(status_code=400, detail=required_message)
    validate_document_size(document_base64)
    try:
        return base64.b64decode(document_base64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid document file")

def list_fallback_records_by_type(table_name: str) -> List[Dict[str, Any]]:
    try:
        rows = (
            supabase.table("transactions")
            .select("*")
            .eq("type", fallback_type(table_name))
            .execute()
            .data
            or []
        )
    except Exception as e:
        logger.warning(f"Unable to read fallback records by type for {table_name}: {str(e)}")
        return []
    records = [record for record in (decode_fallback_record(row) for row in rows) if record]
    records.sort(key=lambda record: record.get("updated_at") or record.get("created_at") or "", reverse=True)
    return records

def password_state_id(user_id: str) -> str:
    return f"password_state_{user_id}"

def mark_password_change_required(user: Dict[str, Any], required: bool = True) -> None:
    save_fallback_record("password_states", {
        "id": password_state_id(user["id"]),
        "employee_id": user.get("employee_id") or user["id"],
        "user_id": user["id"],
        "email": user.get("email", ""),
        "role": user.get("role", ""),
        "must_change_password": required,
        "updated_at": now_iso(),
    })

def must_change_password(user: Dict[str, Any]) -> bool:
    state = get_fallback_record("password_states", password_state_id(user["id"]))
    return bool(state and state.get("must_change_password"))

def save_to_table_or_memory(table_name: str, row: Dict[str, Any], memory_store: Dict[str, Dict[str, Any]]) -> None:
    try:
        supabase.table(table_name).insert(row).execute()
    except Exception as e:
        if table_name not in VOLATILE_MEMORY_TABLES:
            logger.warning(f"Falling back to transactions storage for {table_name}: {str(e)}")
            save_fallback_record(table_name, row)
            return
        logger.warning(f"Falling back to in-memory {table_name}: {str(e)}")
        memory_store[row["id"]] = row

def fetch_from_table_or_memory(table_name: str, item_id: str, memory_store: Dict[str, Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    try:
        res = supabase.table(table_name).select('*').eq('id', item_id).execute()
        if res.data:
            return res.data[0]
    except Exception as e:
        logger.warning(f"Falling back to in-memory {table_name} read: {str(e)}")
    return memory_store.get(item_id)

def update_table_or_memory(table_name: str, item_id: str, updates: Dict[str, Any], memory_store: Dict[str, Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    try:
        res = supabase.table(table_name).update(updates).eq('id', item_id).execute()
        if res.data:
            return res.data[0]
    except Exception as e:
        logger.warning(f"Falling back to in-memory {table_name} update: {str(e)}")
    if item_id in memory_store:
        memory_store[item_id].update(updates)
        return memory_store[item_id]
    return None

def _sys_mod():
    import sys as _s
    return _s.modules[__name__]


class MockBbpsAdapter:
    categories = [
        {"id": "electricity", "name": "Electricity", "icon": "flash"},
        {"id": "water", "name": "Water", "icon": "water"},
        {"id": "gas", "name": "Gas", "icon": "fire"},
        {"id": "broadband", "name": "Broadband", "icon": "wifi"},
        {"id": "mobile_recharge", "name": "Mobile Recharge", "icon": "cellphone-arrow-down"},
        {"id": "mobile_postpaid", "name": "Mobile Bill", "icon": "cellphone-check"},
    ]
    billers = {
        "electricity": [
            {"id": "mock_bses", "name": "BSES Rajdhani", "fetch_api_type": "BILL_FETCH", "customer_params": ["Consumer Number"]},
            {"id": "mock_tatapower", "name": "Tata Power", "fetch_api_type": "BILL_FETCH", "customer_params": ["CA Number"]},
        ],
        "water": [{"id": "mock_water", "name": "City Water Board", "fetch_api_type": "BILL_FETCH", "customer_params": ["K Number"]}],
        "gas": [{"id": "mock_gas", "name": "PNG Gas Utility", "fetch_api_type": "BILL_VALIDATE", "customer_params": ["BP Number"]}],
        "broadband": [{"id": "mock_broadband", "name": "Fiber Broadband", "fetch_api_type": "BILL_VALIDATE", "customer_params": ["Account Number"]}],
        "mobile_recharge": [
            {"id": "mock_jio_prepaid", "name": "Jio Prepaid", "fetch_api_type": "BILL_DIRECT", "customer_params": ["Mobile Number"]},
            {"id": "mock_airtel_prepaid", "name": "Airtel Prepaid", "fetch_api_type": "BILL_DIRECT", "customer_params": ["Mobile Number"]},
            {"id": "mock_vi_prepaid", "name": "Vi Prepaid", "fetch_api_type": "BILL_DIRECT", "customer_params": ["Mobile Number"]},
        ],
        "mobile_postpaid": [
            {"id": "mock_jio_postpaid", "name": "Jio Postpaid", "fetch_api_type": "BILL_FETCH", "customer_params": ["Mobile Number"]},
            {"id": "mock_airtel_postpaid", "name": "Airtel Postpaid", "fetch_api_type": "BILL_FETCH", "customer_params": ["Mobile Number"]},
            {"id": "mock_vi_postpaid", "name": "Vi Postpaid", "fetch_api_type": "BILL_FETCH", "customer_params": ["Mobile Number"]},
        ],
        "loan": [{"id": "mock_loan", "name": "Loan EMI", "fetch_api_type": "BILL_DIRECT", "customer_params": ["Loan Account"]}],
    }

    def list_categories(self) -> List[Dict[str, Any]]:
        return self.categories

    def list_billers(self, category: str) -> List[Dict[str, Any]]:
        return self.billers.get(category, [])

    def get_biller(self, category: str, biller_id: str) -> Optional[Dict[str, Any]]:
        return next((b for b in self.list_billers(category) if b["id"] == biller_id), None)

    def fetch_bill(self, request: BbpsBillFetchRequest) -> Dict[str, Any]:
        biller = self.get_biller(request.category, request.biller_id)
        if not biller:
            raise HTTPException(status_code=404, detail="Biller not found")
        fetch_type = biller["fetch_api_type"]
        amount = 0 if fetch_type == "BILL_DIRECT" else 1240 + (abs(hash(str(request.customer_params))) % 4000)
        return {
            "provider_ref_id": f"MOCKFETCH{str(uuid.uuid4())[:8].upper()}",
            "status": "success",
            "amount": float(amount),
            "convenience_fee": 0.0,
            "customer_name": "Demo Customer",
            "due_date": (datetime.utcnow() + timedelta(days=7)).strftime("%Y-%m-%d"),
            "bill_number": f"BILL{datetime.utcnow().strftime('%y%m%d')}{str(uuid.uuid4())[:4].upper()}",
            "fetch_api_type": fetch_type,
        }

    def pay_bill(self, request: BbpsPaymentRequest) -> Dict[str, Any]:
        if request.amount <= 0:
            raise HTTPException(status_code=400, detail="Payment amount must be greater than 0")
        return {
            "provider_ref_id": f"MOCKPAY{str(uuid.uuid4())[:8].upper()}",
            "status": "success",
            "receipt_number": f"BBPS{datetime.utcnow().strftime('%Y%m%d%H%M%S')}",
            "convenience_fee": 0.0,
        }

bbps_adapter = MockBbpsAdapter()

# ===================== MODELS =====================

class SignupRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str = ""
    role: str = "employee"
    mobile_token: Optional[str] = None  # from /api/otp/verify-signup

class LoginRequest(BaseModel):
    email: str
    password: str

class ForgotPasswordRequest(BaseModel):
    email: str

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

class ChangeInitialPasswordRequest(BaseModel):
    email: str
    current_password: str
    new_password: str

class AddEmployeeRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    monthly_salary: float
    designation: str = ""
    department: str = ""
    department_id: str = ""
    team_id: str = ""
    joining_date: str = ""
    bank_account: str = ""
    bank_name: str = ""
    ifsc_code: str = ""
    address: str = ""
    branch_location: str = ""
    supervisor_id: str = ""
    supervisor_name: str = ""
    cibil_score: float = 650
    company_document_name: str = ""
    company_document_type: str = "application/pdf"
    company_document_base64: str = ""

class CreateEmployerRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    company_name: str = ""
    company_document_name: str = ""
    company_document_type: str = "application/pdf"
    company_document_base64: str = ""
    company_logo_name: str = ""
    company_logo_type: str = ""
    company_logo_base64: str = ""

class EmployerBrandingUpdate(BaseModel):
    company_logo_name: str = ""
    company_logo_type: str = ""
    company_logo_base64: str = ""
    employee_logo_name: str = ""
    employee_logo_type: str = ""
    employee_logo_base64: str = ""

class DepartmentRequest(BaseModel):
    name: str
    head_employee_id: str

class DepartmentTeamRequest(BaseModel):
    department_id: str
    name: str
    leader_employee_id: str

class AdminAddEmployeeRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    employer_id: str
    monthly_salary: float = 0
    designation: str = ""
    department: str = ""
    department_id: str = ""
    team_id: str = ""
    joining_date: str = ""
    bank_account: str = ""
    bank_name: str = ""
    ifsc_code: str = ""
    address: str = ""
    branch_location: str = ""
    supervisor_id: str = ""
    supervisor_name: str = ""
    cibil_score: float = 650
    company_document_name: str = ""
    company_document_type: str = "application/pdf"
    company_document_base64: str = ""

class CreateVoucherRequest(BaseModel):
    employee_id: str
    name: str
    category: str
    total: float
    expiry: str = ""
    upi_id: str = ""

class EarlySalaryRequestCreate(BaseModel):
    employee_id: str
    advance_amount: float
    repayment_months: int = 1

class EarlySalaryRepaymentPreviewRequest(BaseModel):
    employee_id: str
    advance_amount: float
    repayment_months: int = 1

class AdminEarlySalaryModifyRequest(BaseModel):
    advance_amount: float
    repayment_months: int = 1

def is_hundred_multiple_amount(amount: float) -> bool:
    try:
        value = float(amount or 0)
    except (TypeError, ValueError):
        return False
    return value > 0 and abs(value - (round(value / 100) * 100)) < 0.01

def round_down_to_hundred(amount: float) -> int:
    try:
        value = float(amount or 0)
    except (TypeError, ValueError):
        return 0
    return max(0, int(value // 100) * 100)

class RepaymentMarkPaidRequest(BaseModel):
    paid_amount: Optional[float] = None
    marked_by: str = ""
    remarks: str = ""

class RepaymentBulkMarkPaidRequest(BaseModel):
    installment_ids: List[str]
    marked_by: str = ""
    remarks: str = ""

class WithdrawalRequestCreate(BaseModel):
    employee_id: str
    amount: float

class WalletTopupRequest(BaseModel):
    employee_id: str
    amount: float
    payment_method: str = "UPI"
    note: str = ""

class WalletGoalRequest(BaseModel):
    employee_id: str
    title: str
    target_amount: float
    target_date: str = ""

class WalletGoalContributionRequest(BaseModel):
    employee_id: str
    amount: float

class NetWorthRequest(BaseModel):
    employee_id: str
    cash: float = 0
    bank_balance: float = 0
    investments: float = 0
    property_value: float = 0
    other_assets: float = 0
    credit_card_debt: float = 0
    loans: float = 0
    other_liabilities: float = 0

class CreditCardRequest(BaseModel):
    employee_id: str
    cardholder_name: str
    bank_name: str = ""
    brand: str = ""
    last4: str = ""
    expiry: str = ""
    due_date: str = ""
    nickname: str = ""
    reminder_enabled: bool = True
    reminder_days_before: int = 3
    amount_due: float = 0

class CreditCardPaymentRequest(BaseModel):
    employee_id: str
    card_id: str
    amount: float
    paid_at: str = Field(default_factory=now_iso)
    status: str = "success"
    note: str = ""

class InsurancePolicyRequest(BaseModel):
    employee_id: str
    category: str
    provider_name: str = ""
    policy_number: str = ""
    coverage_amount: float = 0
    premium_amount: float = 0
    payment_frequency: str = "annually"
    premium_paying_term: str = ""
    renewal_date: str = ""
    expiry_date: str = ""
    maturity_date: str = ""
    document_name: str = ""
    document_type: str = "application/pdf"
    document_base64: str = ""

class LockerDocumentRequest(BaseModel):
    employee_id: str
    category: str
    title: str
    document_number: str = ""
    expiry_date: str = ""
    document_name: str = ""
    document_type: str = "application/pdf"
    document_base64: str = ""

class LockerDocumentUpdateRequest(BaseModel):
    employee_id: str = ""
    category: str = ""
    title: str = ""
    document_number: str = ""
    expiry_date: str = ""
    document_name: str = ""
    document_type: str = ""
    document_base64: str = ""

class GroupHealthCoverageRequest(BaseModel):
    coverage_tier: str
    department_sum_assured: Dict[str, float] = Field(default_factory=dict)

class GroupHealthFamilyMemberRequest(BaseModel):
    employee_id: str
    name: str
    dob: str
    relation: str

class GroupHealthQuoteRequest(BaseModel):
    insurer_name: str
    premium_amount: float = 0
    sum_insured: float = 0
    benefits: str = ""
    notes: str = ""
    document_name: str = ""
    document_type: str = "application/pdf"
    document_base64: str = ""

class GroupHealthQuoteStatusRequest(BaseModel):
    status: str

class GroupHealthPolicyRequest(BaseModel):
    approved_quote_id: str = ""
    document_name: str = ""
    document_type: str = "application/pdf"
    document_base64: str = ""

class GroupHealthBulkCardsRequest(BaseModel):
    zip_name: str = "health-cards.zip"
    zip_base64: str = ""

class ExpenseRequest(BaseModel):
    employee_id: str
    category: str
    amount: float
    description: str
    details: Dict[str, Any] = Field(default_factory=dict)
    receipt: Dict[str, Any] = Field(default_factory=dict)
    expense_date: str = ""

class ExpenseReviewRequest(BaseModel):
    action: str = "approved"
    remarks: str = ""

class PlatformSettingsUpdate(BaseModel):
    fee_slabs: Optional[List[dict]] = None
    platform_fee_type: Optional[str] = None
    platform_fee_percentage: Optional[float] = None
    annual_roi_percentage: Optional[float] = None
    processing_fee_type: Optional[str] = None
    processing_fee_amount: Optional[float] = None
    processing_fee_percentage: Optional[float] = None
    gst_percentage: Optional[float] = None
    max_salary_percentage: Optional[float] = None
    max_withdrawals_per_month: Optional[int] = None
    min_early_salary_amount: Optional[float] = None
    max_early_salary_amount: Optional[float] = None
    salary_date: Optional[int] = None
    allowed_repayment_months: Optional[List[int]] = None
    reimbursement_receipt_required_amount: Optional[float] = None
    enabled_expense_categories: Optional[List[str]] = None
    reimbursement_enabled: Optional[bool] = None
    early_salary_enabled: Optional[bool] = None
    credit_card_enabled: Optional[bool] = None
    group_health_enabled: Optional[bool] = None

class BbpsBillFetchRequest(BaseModel):
    employee_id: str
    category: str
    biller_id: str
    biller_name: str = ""
    customer_params: Dict[str, Any] = Field(default_factory=dict)

class BbpsPaymentRequest(BaseModel):
    employee_id: str
    bill_fetch_id: str = ""
    biller_id: str = ""
    biller_name: str = ""
    category: str = ""
    customer_params: Dict[str, Any] = Field(default_factory=dict)
    amount: float
    payment_mode: str = "UPI"
    account_info: str = ""
    idempotency_key: str = ""

class BbpsWebhookRequest(BaseModel):
    provider_ref_id: str
    status: str
    receipt_number: str = ""
    failure_reason: str = ""

class LocationWaypoint(BaseModel):
    lat: float
    lon: float
    captured_at: str = ""

class ConveyanceSubmitRequest(BaseModel):
    employee_id: str
    from_location: str
    to_location: str
    travel_date: str
    mode_of_transport: str   # own_vehicle | cab | auto | public | other
    distance_km: float = 0
    amount_claimed: float
    purpose: str
    return_trip: bool = False
    gps_verification: Optional[str] = 'unavailable'
    actual_lat: Optional[float] = None
    actual_lon: Optional[float] = None
    gps_distance_from_origin_m: Optional[int] = None
    receipt: Dict[str, Any] = Field(default_factory=dict)
    waypoints: Optional[List[LocationWaypoint]] = []

class ConveyanceReviewRequest(BaseModel):
    reviewer_id: str
    reviewer_name: str
    level: str    # l1 | l2 | hr
    action: str   # approved | rejected
    comment: str = ""

class FeeSlab(BaseModel):
    min_amount: float
    max_amount: float
    fee: float

# ===================== MOBILE + OTP LOGIN =====================
# Employees log in with their mobile number and a one-time code (OTP) sent by SMS.
# Admin and employer keep email + password (portal accounts).
# SMS settings (Vercel / backend\.env):
#   SMS_PROVIDER = textbee | msg91 | fast2sms
#   TEXTBEE_API_KEY, TEXTBEE_DEVICE_ID          (for textbee: free, your own Android phone sends the SMS) | textbee
#   TEXTBEE_API_KEY, TEXTBEE_DEVICE_ID          (for textbee: free, sends from your own Android phone)
#   MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID     (for msg91, DLT-approved OTP template with ##OTP##)
#   FAST2SMS_API_KEY                           (for fast2sms, "OTP" route)
# Until SMS_PROVIDER is set, employees can still use their password, so nobody gets locked out.
# With ENV=development (laptop only) the code is printed in the server terminal instead of sent.
OTP_TABLE = "login_otps"
OTP_TTL_SECONDS = 300
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_SECONDS = 30
OTP_MAX_PER_HOUR = 5

def is_dev_env() -> bool:
    return os.environ.get("ENV", "").lower() in {"dev", "development"}

def sms_provider() -> str:
    return os.environ.get("SMS_PROVIDER", "").strip().lower()

def otp_login_enabled() -> bool:
    return bool(sms_provider()) or is_dev_env()

def normalize_mobile(value: Any) -> str:
    digits = "".join(ch for ch in str(value or "") if ch.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits

def valid_mobile(m: str) -> bool:
    return len(m) == 10 and m[0] in "6789"

def find_users_by_mobile(mobile: str) -> List[Dict[str, Any]]:
    m = normalize_mobile(mobile)
    if not m:
        return []
    variants = [m, f"+91{m}", f"91{m}", f"+91 {m}", f"0{m}"]
    return supabase.table('users').select('*').in_('mobile', variants).execute().data or []

MOBILE_LOGIN_ROLES = ("employee", "customer")

def find_member_users_by_mobile(mobile: str) -> List[Dict[str, Any]]:
    # Mobile + SMS OTP is for employee / customer accounts only. Admin and employer accounts sign in
    # with their registered email (email OTP), even if the same mobile number is saved on them.
    # (Before, a number shared by an employee and the admin account logged in as the admin once the
    # employee account was deleted.)
    return [u for u in find_users_by_mobile(mobile) if (u.get("role") or "employee") in MOBILE_LOGIN_ROLES]

def assert_mobile_free(mobile: str, exclude_user_id: Optional[str] = None) -> None:
    for row in find_member_users_by_mobile(mobile):
        if row.get("id") != exclude_user_id:
            raise HTTPException(status_code=400, detail="This mobile number is already used by another account")

def _otp_hash(mobile: str, code: str) -> str:
    return hashlib.sha256(f"{JWT_SECRET}:{mobile}:{code}".encode()).hexdigest()

def send_sms_otp(mobile: str, code: str) -> None:
    provider = sms_provider()
    if is_dev_env():
        # Laptop only: the OTP is also printed in the uvicorn terminal, so you can test even if the SMS is slow.
        logger.warning("DEV OTP for %s: %s", mobile, code)
    if not provider:
        if is_dev_env():
            return
        raise HTTPException(status_code=503, detail="OTP login is not set up yet. Please use your password.")
    try:
        if provider == "msg91":
            key = os.environ.get("MSG91_AUTH_KEY", "").strip()
            template = os.environ.get("MSG91_OTP_TEMPLATE_ID", "").strip()
            url = f"https://control.msg91.com/api/v5/otp?template_id={quote(template)}&mobile=91{mobile}&otp={code}"
            req = _urlreq.Request(url, data=b"{}", method="POST", headers={"authkey": key, "Content-Type": "application/json"})
        elif provider == "textbee":
            # Free: an Android phone with the textbee app sends the SMS from its own SIM.
            key = os.environ.get("TEXTBEE_API_KEY", "").strip()
            device = os.environ.get("TEXTBEE_DEVICE_ID", "").strip()
            if not key or not device:
                raise HTTPException(status_code=503, detail="OTP SMS is not set up on the server (TEXTBEE_API_KEY / TEXTBEE_DEVICE_ID)")
            message = f"{code} is your Advance Money login code. It is valid for 5 minutes. Do not share it with anyone."
            headers = {"x-api-key": key, "Content-Type": "application/json"}
            # Current textbee API: one endpoint, device chosen in the body. Older accounts use the per-device URL.
            req = _urlreq.Request("https://api.textbee.dev/api/v1/gateway/send-sms", method="POST", headers=headers,
                                  data=json.dumps({"recipients": [f"+91{mobile}"], "message": message, "deviceId": device}).encode())
            try:
                with _urlreq.urlopen(req, timeout=15) as resp:
                    reply = resp.read().decode("utf-8", errors="ignore")
                logger.warning("OTP SMS sent via textbee to XXXXXX%s: %s", mobile[-4:], reply[:200])
                return
            except _urlerr.HTTPError as exc:
                if exc.code != 404:
                    raise
            req = _urlreq.Request(f"https://api.textbee.dev/api/v1/gateway/devices/{quote(device)}/send-sms", method="POST",
                                  headers=headers, data=json.dumps({"recipients": [f"+91{mobile}"], "message": message}).encode())
        elif provider == "fast2sms":
            key = os.environ.get("FAST2SMS_API_KEY", "").strip()
            body = json.dumps({"route": "otp", "variables_values": code, "numbers": mobile}).encode()
            req = _urlreq.Request("https://www.fast2sms.com/dev/bulkV2", data=body, method="POST",
                                  headers={"authorization": key, "Content-Type": "application/json"})
        else:
            raise HTTPException(status_code=503, detail="Unknown SMS_PROVIDER on the server")
        with _urlreq.urlopen(req, timeout=15) as resp:
            reply = resp.read().decode("utf-8", errors="ignore")
        logger.warning("OTP SMS sent via %s to XXXXXX%s: %s", provider, mobile[-4:], reply[:200])
    except HTTPException:
        raise
    except _urlerr.HTTPError as exc:
        reply = exc.read().decode("utf-8", errors="ignore")[:300] if hasattr(exc, "read") else ""
        logger.warning("OTP SMS via %s failed: HTTP %s | %s", provider, exc.code, reply)
        if is_dev_env():
            return  # laptop: the OTP is in the terminal, keep testing
        hint = " (check the SMS API key / device ID on the server)" if exc.code in (401, 403) else ""
        raise HTTPException(status_code=502, detail=f"Could not send the OTP{hint}. Please try again in a minute.")
    except Exception as exc:
        logger.warning("OTP SMS via %s failed: %s", provider, exc)
        if is_dev_env():
            return
        raise HTTPException(status_code=502, detail="Could not send the OTP. Please try again in a minute.")

class OtpSendRequest(BaseModel):
    mobile: str              # a mobile number, or (admin / employer only) an email address
    purpose: str = "login"   # login | signup

class OtpVerifyRequest(BaseModel):
    mobile: str
    otp: str
    purpose: str = "login"

SERVER_VERSION = "2026-11-27-dashboard"

@api_router.get("/otp/status")
def otp_status():
    # server_version shows which server.py is running (to spot an old copy still running)
    return {"otp_login": otp_login_enabled(), "server_version": SERVER_VERSION,
            "sms_ready": bool(sms_provider()), "credit_check_ready": bool(os.environ.get("CRIF_API_TOKEN", "").strip())}

STAFF_ROLES = ("admin", "employer")

def _is_email(value: Any) -> bool:
    return bool(_re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", str(value or "").strip()))

def find_staff_by_mobile(mobile: str) -> List[Dict[str, Any]]:
    # Staff sign-in page only (purpose "staff"): the employee app's mobile login never opens these accounts.
    return [u for u in find_users_by_mobile(mobile) if u.get("role") in STAFF_ROLES]

def find_staff_by_email(email: str) -> List[Dict[str, Any]]:
    rows = supabase.table('users').select('*').ilike('email', escape_like(email.strip().lower())).execute().data or []
    return [u for u in rows if u.get("role") in STAFF_ROLES]

def send_email_otp(to_email: str, name: str, code: str) -> None:
    if is_dev_env():
        logger.warning("DEV OTP for %s: %s", to_email, code)
    try:
        config = smtp_config()
    except HTTPException:
        if is_dev_env():
            return
        raise HTTPException(status_code=503, detail="Could not send the OTP to your email. Please try again later.")
    msg = EmailMessage()
    msg["Subject"] = f"{code} is your Advance Money login code"
    msg["From"] = f"{config['from_name']} <{config['from_email']}>"
    msg["To"] = to_email
    msg.set_content(
        f"Hi {name or 'there'},\n\n"
        f"Your Advance Money login code is: {code}\n\n"
        "It is valid for 5 minutes. Do not share it with anyone. If you did not try to log in, ignore this email.\n\n"
        "Regards,\nAdvance Money"
    )
    try:
        smtp_send(config, msg)
        logger.warning("OTP email sent to %s***", to_email[:2])
    except Exception as exc:
        # the reason is in the server log (wrong app password, blocked port...), never shown to the user
        logger.warning("OTP email failed (%s:%s as %s): %s", config["host"], config["port"], config["username"][:3] + "***", exc)
        if is_dev_env():
            return
        raise HTTPException(status_code=502, detail="Could not send the OTP to your email. Please try again in a minute.")

def _otp_rate_check(rec: Dict[str, Any], now: float) -> List[float]:
    sent = [t for t in (rec.get("sent_at") or []) if now - float(t) < 3600]
    if sent and now - float(sent[-1]) < OTP_RESEND_SECONDS:
        raise HTTPException(status_code=429, detail=f"Please wait {int(OTP_RESEND_SECONDS - (now - float(sent[-1])))} seconds before asking for a new OTP")
    if len(sent) >= OTP_MAX_PER_HOUR:
        raise HTTPException(status_code=429, detail="Too many OTPs. Please try again after an hour.")
    return sent

@api_router.post("/otp/send")
def otp_send(request: OtpSendRequest):
    require_database_service_role()
    typed = str(request.mobile or "").strip()
    if request.purpose != "signup" and _is_email(typed):
        # Admin / employer only: the code goes to their email.
        email = typed.lower()
        staff = find_staff_by_email(email)
        if not staff:
            raise HTTPException(status_code=404, detail="Please enter your registered mobile number.")
        if staff[0].get("is_blocked"):
            raise HTTPException(status_code=403, detail="This account is blocked.")
        rec = get_fallback_record(OTP_TABLE, f"otp_login_{email}") or {}
        now = time.time()
        sent = _otp_rate_check(rec, now)
        code = f"{secrets.randbelow(1000000):06d}"
        send_email_otp(email, staff[0].get("name") or "", code)
        save_fallback_record(OTP_TABLE, {
            "id": f"otp_login_{email}", "hash": _otp_hash(email, code), "expires": now + OTP_TTL_SECONDS,
            "attempts": 0, "sent_at": sent + [now],
        })
        masked = email[:2] + "***" + email[email.find("@"):]
        return {"success": True, "channel": "email", "message": f"OTP sent to your email {masked}", "resend_after": OTP_RESEND_SECONDS}
    mobile = normalize_mobile(typed)
    if not valid_mobile(mobile):
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit mobile number")
    if request.purpose == "staff":
        # Admin / employer sign-in page with a mobile number: SMS OTP to the staff account's number
        staff = find_staff_by_mobile(mobile)
        if not staff:
            raise HTTPException(status_code=404, detail="No admin or employer account with this mobile number. Use your registered email.")
        if staff[0].get("is_blocked"):
            raise HTTPException(status_code=403, detail="This account is blocked.")
        rec = get_fallback_record(OTP_TABLE, f"otp_staff_{mobile}") or {}
        now = time.time()
        sent = _otp_rate_check(rec, now)
        code = f"{secrets.randbelow(1000000):06d}"
        send_sms_otp(mobile, code)
        save_fallback_record(OTP_TABLE, {
            "id": f"otp_staff_{mobile}", "hash": _otp_hash(mobile, code), "expires": now + OTP_TTL_SECONDS,
            "attempts": 0, "sent_at": sent + [now],
        })
        return {"success": True, "channel": "sms", "message": f"OTP sent to +91 XXXXXX{mobile[-4:]}", "resend_after": OTP_RESEND_SECONDS}
    purpose = "signup" if request.purpose == "signup" else "login"
    users = find_member_users_by_mobile(mobile)
    if purpose == "login":
        # Employees / customers only. Admin and employer sign in with their email.
        if not users:
            raise HTTPException(status_code=404, detail="No account with this mobile number. Please sign up, or ask your employer to add you.")
    elif users:
        raise HTTPException(status_code=400, detail="This mobile number is already registered. Please log in.")
    rec = get_fallback_record(OTP_TABLE, f"otp_{purpose}_{mobile}") or {}
    now = time.time()
    sent = _otp_rate_check(rec, now)
    code = f"{secrets.randbelow(1000000):06d}"
    send_sms_otp(mobile, code)
    save_fallback_record(OTP_TABLE, {
        "id": f"otp_{purpose}_{mobile}", "hash": _otp_hash(mobile, code), "expires": now + OTP_TTL_SECONDS,
        "attempts": 0, "sent_at": sent + [now],
    })
    return {"success": True, "channel": "sms", "message": f"OTP sent to +91 XXXXXX{mobile[-4:]}", "resend_after": OTP_RESEND_SECONDS}

def _check_otp(mobile: str, otp: str, purpose: str) -> None:
    # `mobile` is the 10-digit number, or the lower-case email for admin / employer.
    rec = get_fallback_record(OTP_TABLE, f"otp_{purpose}_{mobile}") or {}
    if not rec.get("hash") or time.time() > float(rec.get("expires") or 0):
        raise HTTPException(status_code=400, detail="The OTP has expired. Please ask for a new one.")
    if int(rec.get("attempts") or 0) >= OTP_MAX_ATTEMPTS:
        raise HTTPException(status_code=429, detail="Too many wrong tries. Please ask for a new OTP.")
    code = "".join(ch for ch in str(otp or "") if ch.isdigit())
    if not hmac.compare_digest(rec["hash"], _otp_hash(mobile, code)):
        rec["attempts"] = int(rec.get("attempts") or 0) + 1
        save_fallback_record(OTP_TABLE, rec)
        raise HTTPException(status_code=400, detail="Wrong OTP. Please check and try again.")
    rec["hash"] = ""  # one use only
    save_fallback_record(OTP_TABLE, rec)

@api_router.post("/otp/verify-login")
def otp_verify_login(request: OtpVerifyRequest):
    require_database_service_role()
    typed = str(request.mobile or "").strip()
    if _is_email(typed):
        key = typed.lower()
        _check_otp(key, request.otp, "login")
        users = find_staff_by_email(key)
    elif request.purpose == "staff":
        key = normalize_mobile(typed)
        _check_otp(key, request.otp, "staff")
        users = find_staff_by_mobile(key)
    else:
        key = normalize_mobile(typed)
        _check_otp(key, request.otp, "login")
        users = find_member_users_by_mobile(key)
    if not users:
        raise HTTPException(status_code=404, detail="No account found")
    user = users[0]
    apply_employee_block_fallback(user)
    if user.get("is_blocked"):
        raise HTTPException(status_code=403, detail="Your account is blocked. Please contact your employer.")
    stored_hash = user.pop("password_hash", None)
    user["must_change_password"] = False  # nobody uses a password any more: login is OTP only
    if user.get("role") == "employee":
        merge_employee_profile(user)
        enrich_employee_access(user)
    return {"success": True, "message": "Login successful", "user": user,
            "token": create_access_token(user), "refresh_token": create_refresh_token(user, stored_hash)}

@api_router.post("/otp/verify-signup")
def otp_verify_signup(request: OtpVerifyRequest):
    mobile = normalize_mobile(request.mobile)
    _check_otp(mobile, request.otp, "signup")
    token = jwt.encode({"mobile": mobile, "purpose": "signup_mobile", "exp": datetime.utcnow() + timedelta(minutes=20)},
                       JWT_SECRET, algorithm=JWT_ALGORITHM)
    return {"success": True, "mobile_token": token}

def verified_signup_mobile(token: Optional[str]) -> str:
    try:
        payload = jwt.decode(str(token or ""), JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if payload.get("purpose") != "signup_mobile":
            raise ValueError("wrong token")
        return str(payload.get("mobile") or "")
    except Exception:
        raise HTTPException(status_code=400, detail="Please verify your mobile number with the OTP first")

# ===================== AUTH ENDPOINTS =====================

@api_router.post("/signup")
def signup(request: SignupRequest):
    require_database_service_role()
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if len(request.email) < 2:
        raise HTTPException(status_code=400, detail="Please enter a valid email")
    if len(request.mobile) != 10 or not request.mobile.isdigit():
        raise HTTPException(status_code=400, detail="Invalid mobile number. Please enter 10 digits.")
    if request.role not in ["employee", "employer"]:
        raise HTTPException(status_code=400, detail="Invalid role")
    otp_signup = request.role == "employee"  # employees always verify the mobile with an OTP (no passwords)
    if otp_signup:
        if verified_signup_mobile(request.mobile_token) != normalize_mobile(request.mobile):
            raise HTTPException(status_code=400, detail="Please verify this mobile number with the OTP")
    elif len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    existing = supabase.table('users').select('id').ilike('email', request.email).execute()
    if existing.data:
        raise HTTPException(status_code=400, detail="Email already registered. Please login.")
    assert_mobile_free(request.mobile)

    user = {
        "id": str(uuid.uuid4()),
        "name": request.name,
        "email": request.email.strip().lower(),
        "mobile": request.mobile,
        # OTP accounts get a random password nobody knows (login is mobile + OTP).
        "password_hash": hash_password(request.password if len(request.password) >= 6 else secrets.token_urlsafe(24)),
        "role": request.role,
        "employee_id": f"emp_{uuid.uuid4().hex[:8]}" if request.role == "employee" else "",
        "created_at": now_iso(),
    }
    insert_user_compatible(user)
    stored_hash = user.pop("password_hash", None)
    return {"success": True, "message": "Account created successfully", "user": user, "token": create_access_token(user),
            "refresh_token": create_refresh_token(user, stored_hash)}

@api_router.post("/login")
def login(request: LoginRequest):
    require_database_service_role()
    login_id_raw = request.email.strip()
    login_id = login_id_raw.lower()

    safe_login_id = escape_like(login_id)
    res = supabase.table('users').select('*').ilike('email', safe_login_id).execute()
    users = res.data or []
    if not users and login_id_raw.isdigit():
        users = supabase.table('users').select('*').eq('mobile', login_id_raw).execute().data or []
    if not users:
        users = supabase.table('users').select('*').ilike('employee_id', safe_login_id).execute().data or []
    if not users:
        raise HTTPException(status_code=400, detail="Invalid email or password")
    user = users[0]
    if user.get("role") in ("employee", "customer") and sms_provider():
        raise HTTPException(status_code=400, detail="Employees log in with their mobile number and OTP. Please use 'Log in with mobile'.")
    if not user.get("password_hash") or not verify_password(request.password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="Invalid email or password")
    # Keep the stored format in step with NEW_PASSWORD_HASHES:
    #  on  -> upgrade old SHA-256 hashes to PBKDF2;
    #  off -> turn PBKDF2 hashes back into the old format so the old live site can still log them in.
    if new_password_hashes_enabled() != (not is_legacy_password_hash(user["password_hash"])):
        try:
            supabase.table('users').update({"password_hash": hash_password(request.password)}).eq('id', user["id"]).execute()
        except Exception as exc:
            logger.warning("Could not update password hash format for user %s: %s", user.get("id"), exc)
    user["must_change_password"] = must_change_password(user)
    stored_hash = user.pop("password_hash", None)
    try:
        latest = supabase.table('users').select('password_hash').eq('id', user["id"]).limit(1).execute().data or []
        if latest:
            stored_hash = latest[0].get("password_hash") or stored_hash
    except Exception as exc:
        logger.warning("Could not re-read password hash for refresh token %s: %s", user.get("id"), exc)
    if user.get("role") == "employee":
        merge_employee_profile(user)
        enrich_employee_access(user)
    token = create_access_token(user)
    refresh_token = None if user["must_change_password"] else create_refresh_token(user, stored_hash)
    return {"success": True, "message": "Login successful", "user": user, "token": token, "refresh_token": refresh_token}

class RefreshSessionRequest(BaseModel):
    refresh_token: str

@api_router.post("/refresh-session")
def refresh_session(request: RefreshSessionRequest):
    """Swap the phone's refresh token for a fresh session (after mPIN / fingerprint unlock)."""
    require_database_service_role()
    try:
        payload = jwt.decode(request.refresh_token.strip(), JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Saved login expired. Please log in again with OTP.")
    except Exception:
        raise HTTPException(status_code=401, detail="Saved login is not valid. Please log in again with OTP.")
    if payload.get("typ") != "refresh" or not payload.get("sub"):
        raise HTTPException(status_code=401, detail="Saved login is not valid. Please log in again with OTP.")
    rows = supabase.table('users').select('*').eq('id', payload["sub"]).limit(1).execute().data or []
    if not rows:
        raise HTTPException(status_code=401, detail="Account no longer exists.")
    user = rows[0]
    apply_employee_block_fallback(user)
    if user.get("is_blocked"):
        raise HTTPException(status_code=403, detail="Account is blocked")
    stored_hash = user.get("password_hash")
    if not hmac.compare_digest(payload.get("pwf", ""), password_fingerprint(stored_hash)):
        raise HTTPException(status_code=401, detail="Your password was changed. Please log in with your new password.")
    user["must_change_password"] = False  # login is OTP only, so an old "change password" flag never logs anyone out
    user.pop("password_hash", None)
    if user.get("role") == "employee":
        merge_employee_profile(user)
        enrich_employee_access(user)
    return {
        "success": True,
        "user": user,
        "token": create_access_token(user),
        "refresh_token": create_refresh_token(user, stored_hash),
    }

@api_router.post("/logout")
def logout(user: Dict[str, Any] = Depends(require_user)):
    return {"success": True, "message": "Logged out successfully"}

RESET_CODE_ALPHABET = string.ascii_uppercase + string.digits

def hash_reset_code(code: str) -> str:
    return hashlib.sha256(code.strip().upper().encode()).hexdigest()

def send_password_reset_email(to_email: str, name: str, code: str) -> None:
    config = smtp_config()
    msg = EmailMessage()
    msg["Subject"] = "Your Advance Money password reset code"
    msg["From"] = f"{config['from_name']} <{config['from_email']}>"
    msg["To"] = to_email
    msg.set_content(
        f"Hi {name or 'there'},\n\n"
        f"Your password reset code is: {code}\n\n"
        "It expires in 1 hour. If you didn't ask to reset your password, ignore this email.\n\n"
        "Regards,\nAdvance Money"
    )
    smtp_send(config, msg)

@api_router.post("/forgot-password")
def forgot_password(request: ForgotPasswordRequest):
    require_database_service_role()
    generic = {"success": True, "message": "If an account exists for this email, a reset code has been sent."}
    is_dev = os.environ.get("ENV", "").lower() in {"dev", "development"}
    typed = request.email.strip().lower()
    masked = (typed[:2] + "***" + typed[typed.find("@"):]) if "@" in typed else "***"
    res = supabase.table('users').select('id,email,name').ilike('email', escape_like(typed)).execute()
    if not res.data:
        # Same answer either way, so nobody can test which emails exist. The log says what happened.
        logger.warning("PASSWORD RESET: no account with email %s - nothing sent", masked)
        return {**generic, "dev_status": "no account with this email"} if is_dev else generic
    account = res.data[0]
    code = "".join(secrets.choice(RESET_CODE_ALPHABET) for _ in range(8))
    supabase.table('password_resets').insert({
        "id": str(uuid.uuid4()), "token": hash_reset_code(code), "email": account["email"],
        "created_at": now_iso(), "used": False
    }).execute()
    try:
        send_password_reset_email(account["email"], account.get("name", ""), code)
        logger.info("PASSWORD RESET: email sent to %s", masked)
    except Exception as exc:
        logger.warning("PASSWORD RESET: email to %s FAILED: %s", masked, exc)
        # Local testing only: with ENV=development and no SMTP, show the code in the response.
        if is_dev:
            return {**generic, "dev_reset_code": code, "dev_status": f"email failed: {exc}"}
        return generic
    return {**generic, "dev_status": "email sent"} if is_dev else generic

@api_router.post("/reset-password")
def reset_password(request: ResetPasswordRequest):
    require_database_service_role()
    if len(request.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    res = supabase.table('password_resets').select('*').eq('token', hash_reset_code(request.token)).eq('used', False).execute()
    if not res.data:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    record = res.data[0]
    token_age = (datetime.utcnow() - datetime.fromisoformat(record["created_at"].replace("Z", ""))).total_seconds()
    if token_age > 3600:
        raise HTTPException(status_code=400, detail="Reset token has expired. Please request a new one.")
    user_res = supabase.table('users').select('id,email,employee_id,role').ilike('email', record["email"]).execute()
    supabase.table('users').update({"password_hash": hash_password(request.new_password)}).ilike('email', escape_like(record["email"])).execute()
    if user_res.data:
        mark_password_change_required(user_res.data[0], False)
    supabase.table('password_resets').update({"used": True}).eq('token', request.token).execute()
    return {"success": True, "message": "Password reset successfully. You can now login."}

@api_router.post("/change-initial-password")
def change_initial_password(request: ChangeInitialPasswordRequest, user_token: Dict[str, Any] = Depends(require_user)):
    if len(request.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if request.current_password == request.new_password:
        raise HTTPException(status_code=400, detail="New password must be different from the current password")
    res = supabase.table('users').select('*').eq('id', user_token.get("sub", "")).execute()
    if not res.data:
        raise HTTPException(status_code=400, detail="Invalid account")
    user = res.data[0]
    if not verify_password(request.current_password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    new_hash = hash_password(request.new_password)
    supabase.table('users').update({"password_hash": new_hash}).eq('id', user["id"]).execute()
    mark_password_change_required(user, False)
    user["must_change_password"] = False
    user.pop("password_hash", None)
    return {
        "success": True,
        "message": "Password updated successfully",
        "user": user,
        "token": create_access_token(user),
        "refresh_token": create_refresh_token(user, new_hash),
    }

# ===================== EMPLOYER: EMPLOYEE MANAGEMENT =====================

@api_router.get("/employer/overview")
def employer_get_overview(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    settings = get_employer_settings(employer_id)
    employer = {}
    try:
        employer_res = supabase.table('users').select('*').eq('id', employer_id).eq('role', 'employer').limit(1).execute()
        if employer_res.data:
            employer = employer_res.data[0]
            employer.pop("password_hash", None)
            merge_employer_branding(employer)
    except Exception:
        employer = {}

    employee_rows = get_employer_employee_rows(
        employer_id,
        "id,employee_id,name,email,designation,department,monthly_salary,is_blocked,created_at",
    )
    employee_rows = sorted(employee_rows, key=lambda row: row.get("created_at") or "", reverse=True)
    employee_ids = [row.get("employee_id") for row in employee_rows if row.get("employee_id")]
    recent_employees = []
    for row in employee_rows[:5]:
        row = dict(row)
        row.pop("password_hash", None)
        merge_employee_profile(row)
        enrich_employee_access(row)
        recent_employees.append(row)

    expenses = []
    salary_requests = []
    vouchers = []
    if employee_ids:
        expenses = supabase.table('expenses').select('id,employee_id,amount,status,submitted_at').in_('employee_id', employee_ids).execute().data or []
        salary_requests = (
            supabase.table('early_salary_requests')
            .select('id,employee_id,advance_amount,disbursed_amount,status,request_date')
            .in_('employee_id', employee_ids)
            .order('request_date', desc=True)
            .execute()
            .data
            or []
        )
        vouchers = supabase.table('vouchers').select('id,employee_id,total,balance,status,issued_at').in_('employee_id', employee_ids).execute().data or []

    pending_expense_statuses = {'pending', 'pending_supervisor', 'pending_employer'}
    return {
        "success": True,
        "employer": employer,
        "settings": settings,
        "summary": {
            "employee_count": len(employee_rows),
            "blocked_employee_count": len([row for row in employee_rows if row.get("is_blocked")]),
            "pending_expenses": len([row for row in expenses if row.get("status") in pending_expense_statuses]),
            "pending_salary": len([row for row in salary_requests if row.get("status") in ["pending", "approved"]]),
            "total_disbursed": sum(float(row.get("disbursed_amount") or 0) for row in salary_requests if row.get("status") == "disbursed"),
            "voucher_count": len(vouchers),
        },
        "recent_employees": recent_employees,
        "recent_salary_requests": salary_requests[:4],
    }

@api_router.get("/employer/departments")
def employer_get_departments(employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    employees = get_employer_employee_rows(employer_id, "*")
    return enrich_departments_payload(employer_id, employees)

@api_router.post("/employer/departments")
def employer_create_department(request: DepartmentRequest, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    name = request.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=400, detail="Department name must be at least 2 characters")
    head = validate_existing_employer_employee(employer_id, request.head_employee_id, "Department head")
    duplicate = next((row for row in list_employer_departments(employer_id) if row.get("name", "").strip().lower() == name.lower()), None)
    if duplicate:
        raise HTTPException(status_code=400, detail="Department already exists")
    department = save_department_record({
        "id": str(uuid.uuid4()),
        "employer_id": employer_id,
        "name": name,
        "head_employee_id": head.get("employee_id", ""),
        "head_name": head.get("name", ""),
        "active": True,
        "created_at": now_iso(),
    })
    return {"success": True, "message": "Department created", "department": department}

@api_router.put("/employer/departments/{department_id}")
def employer_update_department(department_id: str, request: DepartmentRequest, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    existing = get_department_record(employer_id, department_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Department not found")
    name = request.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=400, detail="Department name must be at least 2 characters")
    head = validate_existing_employer_employee(employer_id, request.head_employee_id, "Department head")
    department = save_department_record({
        **existing,
        "name": name,
        "head_employee_id": head.get("employee_id", ""),
        "head_name": head.get("name", ""),
        "active": True,
    })
    return {"success": True, "message": "Department updated", "department": department}

@api_router.delete("/employer/departments/{department_id}")
def employer_delete_department(department_id: str, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    existing = get_department_record(employer_id, department_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Department not found")
    department = save_department_record({**existing, "active": False})
    return {"success": True, "message": "Department archived", "department": department}

@api_router.post("/employer/department-teams")
def employer_create_department_team(request: DepartmentTeamRequest, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    department = get_department_record(employer_id, request.department_id)
    if not department or department.get("active") is False:
        raise HTTPException(status_code=400, detail="Select an active department")
    name = request.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=400, detail="Team name must be at least 2 characters")
    leader = validate_existing_employer_employee(employer_id, request.leader_employee_id, "Team leader")
    duplicate = next(
        (
            row for row in list_employer_teams(employer_id, request.department_id)
            if row.get("name", "").strip().lower() == name.lower()
        ),
        None,
    )
    if duplicate:
        raise HTTPException(status_code=400, detail="Team already exists in this department")
    team = save_team_record({
        "id": str(uuid.uuid4()),
        "employer_id": employer_id,
        "department_id": request.department_id,
        "name": name,
        "leader_employee_id": leader.get("employee_id", ""),
        "leader_name": leader.get("name", ""),
        "active": True,
        "created_at": now_iso(),
    })
    return {"success": True, "message": "Team created", "team": team}

@api_router.put("/employer/department-teams/{team_id}")
def employer_update_department_team(team_id: str, request: DepartmentTeamRequest, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    existing = get_team_record(employer_id, team_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Team not found")
    department = get_department_record(employer_id, request.department_id)
    if not department or department.get("active") is False:
        raise HTTPException(status_code=400, detail="Select an active department")
    name = request.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=400, detail="Team name must be at least 2 characters")
    leader = validate_existing_employer_employee(employer_id, request.leader_employee_id, "Team leader")
    team = save_team_record({
        **existing,
        "department_id": request.department_id,
        "name": name,
        "leader_employee_id": leader.get("employee_id", ""),
        "leader_name": leader.get("name", ""),
        "active": True,
    })
    return {"success": True, "message": "Team updated", "team": team}

@api_router.delete("/employer/department-teams/{team_id}")
def employer_delete_department_team(team_id: str, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    existing = get_team_record(employer_id, team_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Team not found")
    team = save_team_record({**existing, "active": False})
    return {"success": True, "message": "Team archived", "team": team}

@api_router.post("/employer/employees")
def employer_add_employee(request: AddEmployeeRequest, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    try:
        if len(request.name.strip()) < 2:
            raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
        if not request.email or "@" not in request.email:
            raise HTTPException(status_code=400, detail="Please enter a valid email address")
        if len(request.password) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
        if not valid_mobile(normalize_mobile(request.mobile)) or len(request.mobile) != 10:
            raise HTTPException(status_code=400, detail="Mobile number is required (10 digits). The employee logs in with it using an OTP.")
        assert_mobile_free(request.mobile)
        if request.monthly_salary <= 0:
            raise HTTPException(status_code=400, detail="Monthly salary must be greater than 0")
        if not request.company_document_name or not request.company_document_base64:
            raise HTTPException(status_code=400, detail="Company verification document is required")
        validate_document_size(request.company_document_base64)
        try:
            base64.b64decode(request.company_document_base64)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid company verification document")

        existing = supabase.table('users').select('id').ilike('email', request.email.strip()).execute()
        if existing.data:
            raise HTTPException(status_code=400, detail="This email is already registered. Use a different email.")

        emp_id = f"emp_{str(uuid.uuid4())[:8]}"
        org_mapping = resolve_employee_org_mapping(employer_id, request.dict(), employee_id=emp_id)
        user = {
            "id": str(uuid.uuid4()),
            "name": request.name.strip(),
            "email": request.email.strip().lower(),
            "mobile": request.mobile,
            "password_hash": hash_password(request.password),
            "role": "employee",
            "employee_id": emp_id,
            "employer_id": employer_id,
            "monthly_salary": request.monthly_salary,
            "designation": request.designation,
            "department": org_mapping["department"],
            "department_id": org_mapping["department_id"],
            "team_id": org_mapping["team_id"],
            "joining_date": request.joining_date or datetime.utcnow().strftime("%Y-%m-%d"),
            "bank_account": request.bank_account,
            "bank_name": request.bank_name,
            "ifsc_code": request.ifsc_code,
            "address": request.address,
            "cibil_score": request.cibil_score or 650,
            "is_blocked": False,
            "blocked_at": "",
            "blocked_by": "",
            "block_reason": "",
            "created_at": now_iso(),
        }
        insert_user_compatible(user)
        mark_password_change_required(user, True)
        save_employee_profile(user, {
            "branch_location": request.branch_location,
            "supervisor_id": org_mapping["supervisor_id"],
            "supervisor_name": org_mapping["supervisor_name"],
            "department_id": org_mapping["department_id"],
            "team_id": org_mapping["team_id"],
            "team_name": org_mapping["team_name"],
        })
        save_fallback_record("company_verification_documents", {
            "id": str(uuid.uuid4()),
            "employee_id": emp_id,
            "user_id": user["id"],
            "employer_id": employer_id,
            "document_name": request.company_document_name,
            "document_type": request.company_document_type or "application/octet-stream",
            "document_base64": request.company_document_base64,
            "created_at": now_iso(),
        })
        user["company_document_name"] = request.company_document_name
        user.pop("password_hash", None)
        enrich_employee_access(user)
        return {"success": True, "message": "Employee added successfully", "employee": user}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error adding employee: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to add employee: {str(e)}")

@api_router.get("/employer/employees")
def employer_get_employees(employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id, allow_admin_all=True)
    users = get_employer_employee_rows(employer_id, "*") if employer_id else (supabase.table('users').select('*').eq('role', 'employee').order('created_at', desc=True).execute().data or [])
    users = sorted(users, key=lambda u: u.get("created_at") or "", reverse=True)
    for u in users:
        u.pop("password_hash", None)
        merge_employee_profile(u)
        enrich_employee_access(u)
    return {"success": True, "employees": users}

@api_router.get("/employer/employees/{user_id}")
def employer_get_employee(user_id: str, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    res = supabase.table('users').select('*').eq('id', user_id).eq('role', 'employee').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    user = res.data[0]
    assert_employee_record_access(user, user_token)
    user.pop("password_hash", None)
    merge_employee_profile(user)
    enrich_employee_access(user)
    return {"success": True, "employee": user}

@api_router.put("/employer/employees/{employee_id}")
def update_employee(employee_id: str, data: dict, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    try:
        existing = supabase.table('users').select('*').eq('employee_id', employee_id).eq('role', 'employee').limit(1).execute()
        if not existing.data:
            raise HTTPException(status_code=404, detail="Employee not found")
        existing_employee = merge_employee_profile(existing.data[0])
        assert_employee_record_access(existing_employee, user_token)
        if "name" in data and str(data.get("name") or "").strip() != str(existing_employee.get("name") or "").strip():
            recheck_kyc_after_rename(employee_id, data.get("name"))
        update = {}
        for field in ["name", "email", "mobile", "designation", "department", "bank_account", "bank_name", "ifsc_code", "joining_date", "address"]:
            if field in data:
                update[field] = data[field]
        if "monthly_salary" in data:
            monthly_salary = parse_money_value(data["monthly_salary"], 0)
            if monthly_salary <= 0:
                raise HTTPException(status_code=400, detail="Monthly salary must be greater than 0")
            update["monthly_salary"] = monthly_salary
        if "cibil_score" in data:
            update["cibil_score"] = float(data["cibil_score"] or 650)
        mapping_source = {**existing_employee, **data}
        if mapping_source.get("department_id") or not employee_is_org_supervisor(employer_id=existing_employee.get("employer_id", ""), employee_id=employee_id):
            org_mapping = resolve_employee_org_mapping(existing_employee.get("employer_id", ""), mapping_source, employee_id=employee_id)
            update["department"] = org_mapping["department"]
            update["department_id"] = org_mapping["department_id"]
            update["team_id"] = org_mapping["team_id"]
            data = {**data, **org_mapping}
        if update:
            def apply_employee_update_filters(query):
                query = query.eq('employee_id', employee_id).eq('role', 'employee')
                if user_token.get("role") == "employer":
                    query = query.eq('employer_id', user_token.get("sub", ""))
                return query
            update_user_compatible(update, apply_employee_update_filters)
        user_res = supabase.table('users').select('id,employee_id').eq('employee_id', employee_id).limit(1).execute()
        if user_res.data:
            save_employee_profile(user_res.data[0], data)
        return {"success": True, "message": "Employee updated successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.delete("/employer/employees/{user_id}")
def employer_delete_employee(user_id: str, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    existing = supabase.table('users').select('*').eq('id', user_id).eq('role', 'employee').limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employee_record_access(existing.data[0], user_token)
    query = supabase.table('users').delete().eq('id', user_id).eq('role', 'employee')
    if user_token.get("role") == "employer":
        query = query.eq('employer_id', user_token.get("sub", ""))
    res = query.execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    return {"success": True, "message": "Employee deleted successfully"}

@api_router.put("/employer/employees/{user_id}/block")
def employer_block_employee(user_id: str, employer_id: str = "", reason: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    existing = supabase.table('users').select('*').eq('id', user_id).eq('role', 'employee').limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employee_record_access(existing.data[0], user_token)
    employer_id = resolve_employer_id_for_user(user_token, employer_id or existing.data[0].get("employer_id", ""))
    update = {"is_blocked": True, "blocked_at": now_iso(), "blocked_by": employer_id, "block_reason": reason or "Blocked by HR"}
    _user_check_cache.clear()
    query = supabase.table('users').update(update).eq('id', user_id).eq('role', 'employee')
    if user_token.get("role") == "employer":
        query = query.eq('employer_id', employer_id)
    try:
        res = query.execute()
    except Exception as exc:
        if any(is_missing_column_error(exc, column) for column in ["is_blocked", "blocked_at", "blocked_by", "block_reason"]):
            logger.warning("users blocking columns missing; saving employee block fallback for %s", user_id)
            employee = save_employee_block_fallback(existing.data[0], update)
            employee.pop("password_hash", None)
            merge_employee_profile(employee)
            enrich_employee_access(employee)
            return {"success": True, "message": "Employee blocked successfully", "employee": employee}
        raise
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = res.data[0]
    try:
        save_employee_block_fallback(employee, update)
    except Exception as exc:
        logger.warning("Employee block fallback sync skipped after users update: %s", exc)
    employee.pop("password_hash", None)
    merge_employee_profile(employee)
    enrich_employee_access(employee)
    return {"success": True, "message": "Employee blocked successfully", "employee": employee}

@api_router.put("/employer/employees/{user_id}/unblock")
def employer_unblock_employee(user_id: str, employer_id: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    existing = supabase.table('users').select('*').eq('id', user_id).eq('role', 'employee').limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employee_record_access(existing.data[0], user_token)
    employer_id = resolve_employer_id_for_user(user_token, employer_id or existing.data[0].get("employer_id", ""))
    update = {"is_blocked": False, "blocked_at": "", "blocked_by": "", "block_reason": ""}
    _user_check_cache.clear()
    query = supabase.table('users').update(update).eq('id', user_id).eq('role', 'employee')
    if user_token.get("role") == "employer":
        query = query.eq('employer_id', employer_id)
    try:
        res = query.execute()
    except Exception as exc:
        if any(is_missing_column_error(exc, column) for column in ["is_blocked", "blocked_at", "blocked_by", "block_reason"]):
            logger.warning("users blocking columns missing; saving employee unblock fallback for %s", user_id)
            employee = save_employee_block_fallback(existing.data[0], update)
            employee.pop("password_hash", None)
            merge_employee_profile(employee)
            enrich_employee_access(employee)
            return {"success": True, "message": "Employee unblocked successfully", "employee": employee}
        raise
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = res.data[0]
    try:
        save_employee_block_fallback(employee, update)
    except Exception as exc:
        logger.warning("Employee unblock fallback sync skipped after users update: %s", exc)
    employee.pop("password_hash", None)
    merge_employee_profile(employee)
    enrich_employee_access(employee)
    return {"success": True, "message": "Employee unblocked successfully", "employee": employee}

@api_router.get("/employer/settings")
def get_employer_settings_route(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    employer = {}
    try:
        res = supabase.table('users').select('*').eq('id', employer_id).eq('role', 'employer').limit(1).execute()
        if res.data:
            employer = res.data[0]
            employer.pop("password_hash", None)
            merge_employer_branding(employer)
    except Exception:
        employer = {}
    return {"success": True, "settings": get_employer_settings(employer_id), "employer": employer}

@api_router.put("/employer/settings")
def update_employer_settings_route(updates: PlatformSettingsUpdate, employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    existing = get_employer_settings(employer_id)
    update = {
        "fee_slabs": updates.fee_slabs,
        "platform_fee_type": updates.platform_fee_type,
        "platform_fee_percentage": updates.platform_fee_percentage,
        "annual_roi_percentage": updates.annual_roi_percentage,
        "processing_fee_type": updates.processing_fee_type,
        "processing_fee_amount": updates.processing_fee_amount,
        "processing_fee_percentage": updates.processing_fee_percentage,
        "max_salary_percentage": updates.max_salary_percentage,
        "max_withdrawals_per_month": updates.max_withdrawals_per_month,
        "min_early_salary_amount": updates.min_early_salary_amount,
        "max_early_salary_amount": updates.max_early_salary_amount,
        "salary_date": clamp_salary_date(updates.salary_date) if updates.salary_date is not None else None,
        "allowed_repayment_months": normalize_allowed_repayment_months(updates.allowed_repayment_months, strict=True) if updates.allowed_repayment_months is not None else None,
    }
    update = {k: v for k, v in update.items() if v is not None}
    if user.get("role") == "employer":
        # Eligibility, limits, fees and repayment options are set by the admin only.
        locked = [k for k in update if k != "salary_date"]
        for key in locked:
            if update[key] != existing.get(key):
                raise HTTPException(status_code=403, detail="Limits and repayment options are set by Advance Money admin. You can change the salary date only.")
        update = {k: v for k, v in update.items() if k == "salary_date"}
    existing.update(update)
    saved = save_employer_settings(existing, employer_id)
    return {"success": True, "message": "Employer settings updated successfully", "settings": get_employer_settings(employer_id) if not saved else {**get_employer_settings(employer_id), **saved}}

@api_router.put("/employer/branding")
def update_employer_branding_route(updates: EmployerBrandingUpdate, employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    res = supabase.table('users').select('*').eq('id', employer_id).eq('role', 'employer').limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Employer not found")
    save_employer_branding(employer_id, updates.dict())
    employer = res.data[0]
    employer.pop("password_hash", None)
    merge_employer_branding(employer)
    return {"success": True, "message": "Employer logo updated successfully", "employer": employer}

@api_router.post("/employer/settings/add-slab")
def employer_add_fee_slab(slab: dict, employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    if not all(k in slab for k in ["min_amount", "max_amount", "fee"]):
        raise HTTPException(status_code=400, detail="Slab must have min_amount, max_amount, and fee")
    settings = get_employer_settings(employer_id)
    fee_slabs = settings.get("fee_slabs", [])
    fee_slabs.append({"min_amount": slab["min_amount"], "max_amount": slab["max_amount"], "fee": slab["fee"]})
    settings["fee_slabs"] = sorted(fee_slabs, key=lambda x: x["min_amount"])
    save_employer_settings(settings, employer_id)
    return {"success": True, "message": "Fee slab added", "fee_slabs": settings["fee_slabs"]}

@api_router.delete("/employer/settings/remove-slab/{index}")
def employer_remove_fee_slab(index: int, employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    settings = get_employer_settings(employer_id)
    fee_slabs = settings.get("fee_slabs", [])
    if index < 0 or index >= len(fee_slabs):
        raise HTTPException(status_code=400, detail="Invalid slab index")
    fee_slabs.pop(index)
    settings["fee_slabs"] = fee_slabs
    save_employer_settings(settings, employer_id)
    return {"success": True, "message": "Fee slab removed", "fee_slabs": fee_slabs}

# ===================== EMPLOYER: EXPENSES =====================

@api_router.get("/employer/expenses")
def employer_get_expenses(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    emp_rows = get_employer_employee_rows(employer_id, "employee_id,name")
    emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
    emp_map = {e["employee_id"]: e.get("name", "") for e in emp_rows}
    if not emp_ids:
        return {"success": True, "expenses": []}
    expenses = supabase.table('expenses').select(EXPENSE_SELECT).in_('employee_id', emp_ids).order('submitted_at', desc=True).execute().data or []
    for e in expenses:
        e["employee_name"] = emp_map.get(e.get("employee_id"), "Unknown")
    return {"success": True, "expenses": attach_generated_documents_bulk([normalize_expense(e) for e in expenses], "expense")}

@api_router.put("/employer/expenses/{expense_id}/approve")
def employer_approve_expense(expense_id: str, action: str = "approved", remarks: str = "", review: Optional[ExpenseReviewRequest] = None, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    if review:
        action = review.action
        remarks = review.remarks
    if action not in ["approved", "rejected"]:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    existing = supabase.table('expenses').select(EXPENSE_SELECT).eq('id', expense_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Expense not found")
    current = normalize_expense(existing.data[0])
    employee = get_employee_for_access(current.get("employee_id", ""))
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employer_access(employee.get("employer_id", ""), user_token)
    if current.get("status") == "pending_supervisor":
        raise HTTPException(status_code=400, detail="Supervisor approval is required before employer approval")
    if current.get("status") not in ["pending", "pending_employer"]:
        raise HTTPException(status_code=400, detail="Expense is not pending employer approval")
    update = build_expense_update_payload(action, remarks, include_remarks=bool(remarks), include_payout=True)
    try:
        res = supabase.table('expenses').update(update).eq('id', expense_id).execute()
    except Exception as e:
        logger.warning(f"Expense approval update failed, retrying with minimal payload: {str(e)}")
        res = supabase.table('expenses').update({"status": action, "reviewed_at": now_iso()}).eq('id', expense_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Expense not found")
    expense = normalize_expense(res.data[0])
    if action == "approved":
        try:
            create_expense_advice(expense)
        except Exception as exc:
            logger.warning("Expense advice generation failed for %s: %s", expense_id, exc)
    return {"success": True, "message": f"Expense {action} successfully", "expense": attach_generated_documents(expense, "expense")}

@api_router.get("/supervisor/expenses")
def supervisor_get_expenses(
    supervisor_id: str = "",
    supervisor_employee_id: Optional[str] = None,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    stats = {"db_queries": 0}
    total_start = time.perf_counter()
    if user.get("role") != "admin":
        supervisor_id = user.get("employee_id", "")
        supervisor_employee_id = user.get("employee_id", "")
    supervisor_keys = [value for value in {str(supervisor_id or ""), str(supervisor_employee_id or "")} if value]
    if not supervisor_keys:
        return {"success": True, "expenses": [], "pagination": pagination_meta(page, limit, 0)}

    assigned_employee_rows = timed_query_counted(
        stats,
        "supervisor.expense.assigned_employees",
        lambda: supabase.table('users')
        .select('id,employee_id,name,email,mobile,employer_id,branch_location,supervisor_id,supervisor_name,department_id,team_id,department,designation')
        .eq('role', 'employee')
        .in_('supervisor_id', supervisor_keys)
        .execute()
        .data
        or [],
    )
    assigned_emp_ids = [row.get("employee_id") for row in assigned_employee_rows if row.get("employee_id")]
    row_map: Dict[str, Dict[str, Any]] = {}
    prefetch_end = (page * limit) - 1
    if assigned_emp_ids:
        assigned_rows_query = supabase.table('expenses').select(EXPENSE_SELECT).in_('status', ['pending_supervisor', 'pending_employer', 'pending']).in_('employee_id', assigned_emp_ids).order('submitted_at', desc=True)
        for row in timed_query_counted(stats, "supervisor.expenses.by_employee", lambda: assigned_rows_query.range(0, prefetch_end).execute().data or []):
            row_map[row.get("id")] = row

    for key in supervisor_keys:
        try:
            json_rows_query = (
                supabase.table('expenses')
                .select(EXPENSE_SELECT)
                .in_('status', ['pending_supervisor', 'pending_employer', 'pending'])
                .contains('details', {'supervisor_id': key})
                .order('submitted_at', desc=True)
            )
            for row in timed_query_counted(stats, "supervisor.expenses.by_details", lambda: json_rows_query.range(0, prefetch_end).execute().data or []):
                row_map[row.get("id")] = row
        except Exception as exc:
            logger.warning("Supervisor expense JSONB filter skipped: %s", exc)

    rows = sorted(row_map.values(), key=lambda row: row.get("submitted_at") or "", reverse=True)
    rows = paginate_rows(rows, page, limit)
    expenses = []
    emp_ids = list({row.get("employee_id") for row in rows if row.get("employee_id")})
    emp_map = {}
    profile_map = {}
    if emp_ids:
        employees = timed_query_counted(
            stats,
            "supervisor.expense.employee_profiles",
            lambda: supabase.table('users')
            .select('id,employee_id,name,email,mobile,employer_id,branch_location,supervisor_id,supervisor_name,department_id,team_id,department,designation')
            .in_('employee_id', emp_ids)
            .execute()
            .data
            or [],
        )
        emp_map = {e.get("employee_id"): e.get("name", "Unknown") for e in employees}
        profile_map = {e.get("employee_id"): merge_employee_profile(e) for e in employees}
    for row in rows:
        expense = normalize_expense(row)
        details = expense.get("details") or {}
        employee_profile = profile_map.get(expense.get("employee_id"), {})
        assigned_supervisor_id, details = resolve_expense_supervisor(expense, employee_profile, supervisor_id, supervisor_employee_id)
        if assigned_supervisor_id:
            details.setdefault("supervisor_id", assigned_supervisor_id)
            details.setdefault("supervisor_name", employee_profile.get("supervisor_name", ""))
            details.setdefault("branch_location", employee_profile.get("branch_location", ""))
            expense["details"] = details
            expense["employee_name"] = emp_map.get(expense.get("employee_id"), "Unknown")
            expenses.append(expense)
    if PERF_LOGS_ENABLED:
        payload_size = len(json.dumps({"success": True, "expenses": expenses}, default=str))
        logger.info("[PERF] Supervisor expenses payload: %s bytes db_queries=%s", payload_size, stats["db_queries"])
    perf_log("Supervisor expenses total", total_start, f"db_queries={stats['db_queries']}")
    return {"success": True, "expenses": expenses, "pagination": pagination_meta(page, limit, len(expenses))}

@api_router.put("/supervisor/expenses/{expense_id}/approve")
def supervisor_approve_expense(expense_id: str, supervisor_id: str = "", supervisor_employee_id: Optional[str] = None, action: str = "approved", remarks: str = "", review: Optional[ExpenseReviewRequest] = None, user: Dict[str, Any] = Depends(require_user)):
    if review:
        action = review.action
        remarks = review.remarks
    if action not in ["approved", "rejected"]:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    existing = supabase.table('expenses').select(EXPENSE_SELECT).eq('id', expense_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Expense not found")
    current = normalize_expense(existing.data[0])
    details = dict(current.get("details") or {})
    emp_res = supabase.table('users').select(EMPLOYEE_PROFILE_SELECT).eq('employee_id', current.get("employee_id")).eq('role', 'employee').limit(1).execute()
    employee_profile = merge_employee_profile(emp_res.data[0]) if emp_res.data else {}
    if user.get("role") != "admin":
        supervisor_id = user.get("employee_id", "")
        supervisor_employee_id = user.get("employee_id", "")
    assert_supervisor_expense_access(current, employee_profile, user)
    assigned_supervisor_id, details = resolve_expense_supervisor(current, employee_profile, supervisor_id, supervisor_employee_id)
    if not assigned_supervisor_id:
        assigned_supervisor_id = details.get("supervisor_id") or employee_profile.get("supervisor_id") or ""
    if not assigned_supervisor_id and (supervisor_id or supervisor_employee_id):
        assigned_supervisor_id = supervisor_id or supervisor_employee_id or ""
    if not assigned_supervisor_id:
        raise HTTPException(status_code=400, detail="No supervisor assignment found for this expense")
    if current.get("status") not in ["pending_supervisor", "pending_employer", "pending"]:
        raise HTTPException(status_code=400, detail="Expense is not pending this supervisor")
    allowed_supervisor_ids = {
        str(supervisor_id or ""),
        str(supervisor_employee_id or ""),
        str(employee_profile.get("supervisor_id") or ""),
        str(details.get("supervisor_id") or ""),
    }
    if str(assigned_supervisor_id) not in allowed_supervisor_ids:
        raise HTTPException(status_code=400, detail="Expense is not pending this supervisor")
    details.update({
        "supervisor_status": action,
        "supervisor_remarks": remarks,
        "supervisor_reviewed_at": now_iso(),
    })
    update = {
        "status": "pending_employer" if action == "approved" else "rejected",
        "reviewed_at": now_iso(),
        "details": json.dumps(details),
    }
    try:
        res = supabase.table('expenses').update(update).eq('id', expense_id).execute()
    except Exception as e:
        logger.warning(f"Supervisor approval update failed, retrying with minimal payload: {str(e)}")
        res = supabase.table('expenses').update({"status": "pending_employer" if action == "approved" else "rejected", "reviewed_at": now_iso()}).eq('id', expense_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Expense not found")
    return {"success": True, "message": f"Expense {action} by supervisor", "expense": normalize_expense(res.data[0])}

# ===================== EMPLOYER: EARLY SALARY =====================

def enrich_salary_requests(requests: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    employee_ids = [r.get("employee_id") for r in requests if r.get("employee_id")]
    if not employee_ids:
        return requests
    employees = supabase.table('users').select('id,employee_id,name,email,mobile,monthly_salary,employer_id,bank_account,bank_name,ifsc_code,designation,department').in_('employee_id', employee_ids).execute().data or []
    employee_map = {e.get("employee_id"): e for e in employees}
    employer_ids = list({e.get("employer_id") for e in employees if e.get("employer_id")})
    employers = supabase.table('users').select('id,name,email,company_name').in_('id', employer_ids).execute().data or [] if employer_ids else []
    employer_map = {e.get("id"): e for e in employers}
    schedule_rows_by_request: Dict[str, List[Dict[str, Any]]] = {}
    request_ids = [r.get("id") for r in requests if r.get("id")]
    schedules_loaded = False
    pricing_fallbacks: Optional[Dict[str, Dict[str, Any]]] = None
    if request_ids:
        try:
            for start in range(0, len(request_ids), 100):
                schedule_rows = supabase.table('early_salary_repayment_schedule').select('*').in_('request_id', request_ids[start:start + 100]).order('installment_number').execute().data or []
                for row in schedule_rows:
                    schedule_rows_by_request.setdefault(row.get("request_id"), []).append(row)
            schedules_loaded = True
        except Exception as exc:
            logger.warning("Bulk repayment schedule enrichment unavailable: %s", exc)
        pricing_fallbacks = load_salary_pricing_fallbacks(request_ids)
    enriched_rows = []
    for r in requests:
        employee = employee_map.get(r.get("employee_id"), {})
        r = reconcile_early_salary_request_pricing(r, employee, schedule_rows_by_request.get(r.get("id"), []), pricing_fallbacks)
        employer = employer_map.get(employee.get("employer_id"), {})
        request_schedule = [apply_repayment_payment_fallback(row) for row in schedule_rows_by_request.get(r.get("id"), [])]
        if not request_schedule and r.get("id"):
            request_schedule = generated_repayment_schedule_rows(
                {**r, "employer_id": employee.get("employer_id", "")},
                employee.get("employer_id", ""),
            )
        pending_schedule = [{**row, "status": get_schedule_status(row)} for row in request_schedule if get_schedule_status(row) != "paid"]
        # The schedule was already bulk-loaded above; only query again if that failed.
        next_due = pending_schedule[0] if pending_schedule else (
            {} if schedules_loaded or not r.get("id") else get_next_due_for_request(r.get("id"))
        )
        schedule_statuses = [get_schedule_status(row) for row in request_schedule]
        if schedule_statuses and all(status == "paid" for status in schedule_statuses):
            repayment_status = "paid"
        elif any(status == "overdue" for status in schedule_statuses):
            repayment_status = "overdue"
        elif any(status == "paid" for status in schedule_statuses):
            repayment_status = "partial"
        else:
            repayment_status = r.get("repayment_status") or "pending"
        r["employee_name"] = employee.get("name") or "Unknown"
        r["employee_email"] = employee.get("email")
        r["employee_mobile"] = employee.get("mobile")
        r["monthly_salary"] = employee.get("monthly_salary")
        r["designation"] = employee.get("designation")
        r["department"] = employee.get("department")
        r["bank_account"] = employee.get("bank_account")
        r["bank_name"] = employee.get("bank_name")
        r["ifsc_code"] = employee.get("ifsc_code")
        r["employer_id"] = employee.get("employer_id")
        r["employer_name"] = employer.get("name") or employer.get("company_name")
        r["employer_email"] = employer.get("email")
        r["company_name"] = employer.get("company_name")
        r.setdefault("repayment_months", 1)
        r.setdefault("repayment_total_amount", r.get("advance_amount", 0))
        r.setdefault("installment_amount", r.get("repayment_total_amount", r.get("advance_amount", 0)) / max(int(r.get("repayment_months") or 1), 1))
        r["repayment_status"] = repayment_status
        r["next_due_date"] = next_due.get("due_date", "")
        r["next_due_amount"] = next_due.get("due_amount", 0)
        r["next_installment_number"] = next_due.get("installment_number", "")
        enriched_rows.append(r)
    attach_generated_documents_bulk(enriched_rows, "early_salary")
    return enriched_rows

@api_router.get("/employer/early-salary")
def employer_get_salary_requests(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    emp_rows = get_employer_employee_rows(employer_id, "employee_id,name")
    emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
    if not emp_ids:
        return {"success": True, "requests": []}
    requests = supabase.table('early_salary_requests').select(EARLY_SALARY_SELECT).in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
    return {"success": True, "requests": enrich_salary_requests(requests)}

@api_router.put("/employer/early-salary/{request_id}/approve")
def employer_approve_salary(request_id: str, action: str = "approved", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    if action not in ["approved", "rejected"]:
        raise HTTPException(status_code=400, detail="Invalid action")
    existing = supabase.table('early_salary_requests').select('*').eq('id', request_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Request not found")
    employee = get_employee_for_access(existing.data[0].get("employee_id", ""))
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employer_access(employee.get("employer_id", ""), user_token)
    update = {"status": action}
    res = supabase.table('early_salary_requests').update(update).eq('id', request_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Request not found")
    amount = float(existing.data[0].get("advance_amount") or 0)
    if action == "approved":
        notify_employee_safe(
            existing.data[0].get("employee_id", ""),
            title="Early Salary Approved",
            body=f"Your early salary request of Rs. {amount:,.0f} has been approved by your employer.",
            category="early_salary",
            deep_link="/early-salary-history",
            priority="high",
            icon="cash-check",
            data={"request_id": request_id, "status": action},
            dedupe_key=f"early_salary:{request_id}:approved",
        )
    else:
        notify_employee_safe(
            existing.data[0].get("employee_id", ""),
            title="Early Salary Rejected",
            body=f"Your early salary request of Rs. {amount:,.0f} has been rejected.",
            category="early_salary",
            deep_link="/early-salary-history",
            priority="high",
            icon="cash-remove",
            data={"request_id": request_id, "status": action},
            dedupe_key=f"early_salary:{request_id}:rejected",
        )
    return {"success": True, "message": f"Early salary request {action}"}

@api_router.put("/admin/early-salary/{request_id}/modify")
def admin_modify_salary_request(request_id: str, request: AdminEarlySalaryModifyRequest, user: Dict[str, Any] = Depends(require_admin)):
    existing = supabase.table('early_salary_requests').select('*').eq('id', request_id).limit(1).execute().data or []
    if not existing:
        raise HTTPException(status_code=404, detail="Request not found")
    request_row = existing[0]
    if request_row.get("status") not in ["pending", "approved"]:
        raise HTTPException(status_code=400, detail="Only pending or employer-approved requests can be modified")
    employee = get_employee_for_access(request_row.get("employee_id", ""))
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    amount = round(float(request.advance_amount or 0), 2)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Advance amount must be greater than zero")
    if not is_hundred_multiple_amount(amount):
        raise HTTPException(status_code=400, detail="Early salary amount must be in multiples of Rs. 100 only")
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    min_early_salary = parse_money_value(settings.get("min_early_salary_amount"), 1000)
    max_early_salary = parse_money_value(settings.get("max_early_salary_amount"), 100000)
    monthly_salary = parse_money_value(employee.get("monthly_salary"), 0)
    max_salary_percentage = parse_money_value(settings.get("max_salary_percentage"), 50.0)
    if not employee.get("employer_id"):
        # Not linked to an employer: fixed limit (default Rs. 20,000), changeable by admin.
        max_total_advance = unmapped_limit_for(request_row.get("employee_id", ""))
    else:
        if monthly_salary <= 0:
            monthly_salary = declared_salary_for(request_row.get("employee_id", ""))
        max_total_advance = min(monthly_salary * (max_salary_percentage / 100), max_early_salary) if monthly_salary > 0 else max_early_salary
    current_month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    active_requests = supabase.table('early_salary_requests').select('id,advance_amount,status').eq('employee_id', request_row.get("employee_id", "")).gte('request_date', current_month_start).in_('status', ['pending', 'approved', 'disbursed']).execute().data or []
    other_active_total = sum(parse_money_value(r.get("advance_amount"), 0) for r in active_requests if r.get("id") != request_id)
    remaining_limit = max(0, max_total_advance - other_active_total)
    if amount < min_early_salary:
        raise HTTPException(status_code=400, detail=f"Minimum advance amount is Rs. {min_early_salary:,.0f}")
    if amount > remaining_limit:
        raise HTTPException(status_code=400, detail=f"Advance amount exceeds available limit (Rs. {remaining_limit:,.0f})")
    months = validate_repayment_month_enabled(request.repayment_months, settings)
    repayment = build_repayment_schedule(amount, months, settings=settings)
    platform_fee = calculate_platform_fee(amount, employee.get("employer_id"), settings) if months == 1 else 0
    processing_fee = calculate_processing_fee(amount, settings) if months > 1 else 0
    update = {
        "advance_amount": amount,
        "platform_fee": platform_fee,
        "disbursed_amount": round(amount - platform_fee - processing_fee, 2),
        "fee_type": settings.get("platform_fee_type", "amount"),
        "platform_fee_percentage": settings.get("platform_fee_percentage", 0),
        "processing_fee": processing_fee,
        "processing_fee_type": settings.get("processing_fee_type", "amount"),
        "processing_fee_amount": settings.get("processing_fee_amount", 0),
        "processing_fee_percentage": settings.get("processing_fee_percentage", 0),
        "annual_roi_percentage": repayment["annual_roi_percentage"],
        "monthly_roi_percentage": repayment["monthly_roi_percentage"],
        "interest_amount": repayment["interest_amount"],
        "total_repayment_amount": repayment["total_repayment_amount"],
        "repayment_months": repayment["repayment_months"],
        "repayment_total_amount": repayment["repayment_total_amount"],
        "installment_amount": repayment["installment_amount"],
        "repayment_start_date": repayment["repayment_start_date"],
        "repayment_end_date": repayment["repayment_end_date"],
        "repayment_date": repayment["repayment_end_date"],
    }
    res, removed_columns = update_early_salary_compatible(request_id, update)
    if not res.data:
        raise HTTPException(status_code=404, detail="Request not found")
    updated_request = {**request_row, **update, **res.data[0]}
    save_salary_pricing_fallback(updated_request)
    try:
        supabase.table('early_salary_repayment_schedule').delete().eq('request_id', request_id).execute()
        create_repayment_schedule_rows(updated_request, employee.get("employer_id", ""))
    except Exception as exc:
        logger.warning("Repayment schedule refresh failed after admin salary modify for %s: %s", request_id, exc)
    notify_employee_safe(
        request_row.get("employee_id", ""),
        title="Early Salary Request Modified",
        body=f"Your early salary request has been updated to Rs. {amount:,.0f} by admin.",
        category="early_salary",
        deep_link="/early-salary-history",
        priority="high",
        icon="cash-edit",
        data={"request_id": request_id, "status": request_row.get("status"), "advance_amount": amount},
        dedupe_key=f"early_salary:{request_id}:admin_modified:{amount}:{months}",
    )
    return {"success": True, "message": "Early salary request modified", "request": enrich_salary_requests([updated_request])[0]}

@api_router.put("/admin/early-salary/{request_id}/disburse")
def admin_disburse_salary(request_id: str, user: Dict[str, Any] = Depends(require_admin)):
    existing = supabase.table('early_salary_requests').select('*').eq('id', request_id).execute().data or []
    if not existing:
        raise HTTPException(status_code=404, detail="Request not found")
    request = existing[0]
    if request.get("status") != "approved":
        raise HTTPException(status_code=400, detail="Only employer-approved requests can be disbursed")
    update = {"status": "disbursed", "transfer_status": "completed", "disbursed_at": now_iso(), "repayment_status": request.get("repayment_status") or "pending"}
    res, removed_columns = update_early_salary_compatible(request_id, update)
    if not res.data:
        raise HTTPException(status_code=404, detail="Request not found")
    if removed_columns:
        for row in res.data:
            row.update({key: value for key, value in update.items() if key in removed_columns})
    try:
        create_early_salary_advice({**request, **res.data[0]})
    except Exception as exc:
        logger.warning("Early salary advice generation failed for %s: %s", request_id, exc)
    notify_employee_safe(
        request.get("employee_id", ""),
        title="Salary Transferred",
        body=f"Your early salary amount of Rs. {float(request.get('disbursed_amount') or request.get('advance_amount') or 0):,.0f} has been transferred.",
        category="early_salary",
        deep_link="/early-salary-history",
        priority="high",
        icon="bank-transfer",
        data={"request_id": request_id, "status": "disbursed"},
        dedupe_key=f"early_salary:{request_id}:disbursed",
    )
    return {"success": True, "message": "Early salary request disbursed", "request": enrich_salary_requests(res.data)[0]}

# ===================== GENERATED DOCUMENTS =====================

@api_router.get("/documents/source/{source_type}/{source_id}")
def get_documents_for_source(source_type: str, source_id: str, user: Dict[str, Any] = Depends(require_user)):
    if source_type not in {"early_salary", "expense"}:
        raise HTTPException(status_code=400, detail="Unsupported document source")
    documents = list_generated_documents_for_source(source_type, source_id)
    allowed = []
    for document in documents:
        try:
            assert_generated_document_access(document, user)
            allowed.append(document_public_payload(document))
        except HTTPException:
            continue
    return {"success": True, "documents": allowed}

@api_router.get("/documents/{document_id}/view")
def view_generated_document(document_id: str, user: Dict[str, Any] = Depends(require_user)):
    document = read_generated_document(document_id)
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")
    assert_generated_document_access(document, user)
    document = refresh_generated_document_content(document)
    assert_generated_document_access(document, user)
    try:
        pdf_bytes = base64.b64decode(document.get("document_base64") or "")
    except Exception:
        raise HTTPException(status_code=500, detail="Document file is invalid")
    return Response(
        content=pdf_bytes,
        media_type=document.get("mime_type") or "application/pdf",
        headers={"Content-Disposition": f"inline; filename={quote(document.get('document_name') or 'advice.pdf')}"},
    )

@api_router.get("/documents/{document_id}/download")
def download_generated_document(document_id: str, user: Dict[str, Any] = Depends(require_user)):
    document = read_generated_document(document_id)
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")
    assert_generated_document_access(document, user)
    document = refresh_generated_document_content(document)
    assert_generated_document_access(document, user)
    try:
        pdf_bytes = base64.b64decode(document.get("document_base64") or "")
    except Exception:
        raise HTTPException(status_code=500, detail="Document file is invalid")
    return Response(
        content=pdf_bytes,
        media_type=document.get("mime_type") or "application/pdf",
        headers={"Content-Disposition": f"attachment; filename={quote(document.get('document_name') or 'advice.pdf')}"},
    )

@api_router.post("/documents/{document_id}/email")
def email_generated_document(document_id: str, user: Dict[str, Any] = Depends(require_user)):
    document = read_generated_document(document_id)
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")
    assert_generated_document_access(document, user)
    document = refresh_generated_document_content(document)
    sent = send_generated_document_email(document, user)
    return {"success": True, "message": "Document emailed successfully", "document": sent}

# ===================== EMPLOYER: VOUCHERS =====================

@api_router.post("/employer/vouchers/create")
def employer_create_voucher(request: CreateVoucherRequest, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    if request.total <= 0:
        raise HTTPException(status_code=400, detail="Voucher amount must be positive")
    emp_res = supabase.table('users').select('name,employee_id,employer_id').eq('employee_id', request.employee_id).eq('role', 'employee').execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employee_record_access(emp_res.data[0], user_token)
    emp_name = emp_res.data[0]["name"]
    colors = ["#f97316", "#3b82f6", "#22c55e", "#a855f7", "#ec4899"]
    icons = ["food", "car-outline", "medical-bag", "gift", "shopping"]
    voucher = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "employee_name": emp_name,
        "name": request.name,
        "category": request.category,
        "icon": icons[hash(request.category) % len(icons)],
        "balance": request.total,
        "total": request.total,
        "expiry": request.expiry or (datetime.utcnow() + timedelta(days=90)).strftime("%Y-%m-%d"),
        "color": colors[hash(request.category) % len(colors)],
        "transactions": 0,
        "upi_id": request.upi_id,
        "status": "active",
        "issued_at": now_iso(),
    }
    supabase.table('vouchers').insert(voucher).execute()
    return {"success": True, "message": "Voucher created and issued", "voucher": voucher}

@api_router.get("/employer/vouchers")
def employer_get_vouchers(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    emp_rows = get_employer_employee_rows(employer_id, "employee_id")
    emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
    if not emp_ids:
        return {"success": True, "vouchers": []}
    vouchers = supabase.table('vouchers').select(VOUCHER_SELECT).in_('employee_id', emp_ids).order('issued_at', desc=True).execute().data or []
    return {"success": True, "vouchers": vouchers}

# ===================== EMPLOYER: REPORTS =====================

@api_router.get("/employer/reports/early-salary")
def employer_salary_report(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    emp_rows = get_employer_employee_rows(employer_id, "employee_id,name")
    emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
    emp_map = {e["employee_id"]: e.get("name", "") for e in emp_rows}
    requests = []
    if emp_ids:
        requests = supabase.table('early_salary_requests').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
    for r in requests:
        r["employee_name"] = emp_map.get(r.get("employee_id"), "Unknown")
    total_disbursed = sum(r.get("disbursed_amount", 0) for r in requests if r.get("status") == "disbursed")
    total_fee = sum(r.get("platform_fee", 0) for r in requests if r.get("status") == "disbursed")
    return {
        "success": True, "requests": requests,
        "summary": {
            "total_requests": len(requests), "total_disbursed": total_disbursed, "total_fee": total_fee,
            "pending": len([r for r in requests if r["status"] == "pending"]),
            "approved": len([r for r in requests if r.get("status") == "approved"]),
            "disbursed": len([r for r in requests if r.get("status") == "disbursed"]),
        }
    }

REPAYMENT_REPORT_REQUEST_STATUSES = {"disbursed", "paid", "completed", "closed"}

def build_repayment_report(schedule_rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    if not schedule_rows:
        return {
            "success": True,
            "repayments": [],
            "summary": {"total_due": 0, "total_paid": 0, "pending": 0, "paid": 0, "overdue": 0, "total_installments": 0},
        }
    request_ids = list({r.get("request_id") for r in schedule_rows if r.get("request_id")})
    requests = supabase.table('early_salary_requests').select('*').in_('id', request_ids).execute().data or [] if request_ids else []
    request_map = {r.get("id"): r for r in requests}
    enriched_requests = {r.get("id"): r for r in enrich_salary_requests(requests)}
    deduped_rows: Dict[str, Dict[str, Any]] = {}
    for row in schedule_rows:
        key = f"{row.get('request_id') or row.get('id')}:{row.get('installment_number') or row.get('due_date') or row.get('id')}"
        existing = deduped_rows.get(key)
        if not existing:
            deduped_rows[key] = row
            continue
        existing_paid = float(existing.get("paid_amount") or 0)
        row_paid = float(row.get("paid_amount") or 0)
        if row_paid > existing_paid or (row.get("paid_date") and not existing.get("paid_date")):
            deduped_rows[key] = row

    rows = []
    for row in deduped_rows.values():
        row = apply_repayment_payment_fallback(row)
        request_row = request_map.get(row.get("request_id"), {})
        request_status = str(request_row.get("status") or "").lower()
        if request_status and request_status not in REPAYMENT_REPORT_REQUEST_STATUSES:
            continue
        enriched = enriched_requests.get(row.get("request_id"), {})
        status = get_schedule_status(row)
        rows.append({
            **row,
            "status": status,
            "advance_amount": request_row.get("advance_amount", 0),
            "disbursed_amount": request_row.get("disbursed_amount", 0),
            "platform_fee": request_row.get("platform_fee", 0),
            "repayment_months": request_row.get("repayment_months", 1),
            "request_status": request_row.get("status", ""),
            "employee_name": enriched.get("employee_name", row.get("employee_id")),
            "employee_email": enriched.get("employee_email", ""),
            "employer_name": enriched.get("employer_name", ""),
            "company_name": enriched.get("company_name", ""),
        })
    total_due = sum(float(r.get("due_amount") or 0) for r in rows)
    total_paid = sum(float(r.get("paid_amount") or 0) for r in rows)
    return {
        "success": True,
        "repayments": sorted(rows, key=lambda r: (r.get("due_date") or "", r.get("employee_name") or "")),
        "summary": {
            "total_due": total_due,
            "total_paid": total_paid,
            "pending": len([r for r in rows if r.get("status") == "pending"]),
            "paid": len([r for r in rows if r.get("status") == "paid"]),
            "overdue": len([r for r in rows if r.get("status") == "overdue"]),
            "total_installments": len(rows),
        },
    }

def build_request_repayment_schedule_payload(request_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
    requests = supabase.table('early_salary_requests').select('*').eq('id', request_id).limit(1).execute().data or []
    if not requests:
        raise HTTPException(status_code=404, detail="Early salary request not found")
    request_row = merge_salary_pricing_fallback(requests[0])
    normalize_early_salary_request_amounts(request_row)
    employee = get_employee_for_access(request_row.get("employee_id", ""))
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employee_access(request_row.get("employee_id", ""), user)
    employer_id = employee.get("employer_id", "")
    schedule_rows: List[Dict[str, Any]] = []
    try:
        schedule_rows = supabase.table('early_salary_repayment_schedule').select('*').eq('request_id', request_id).order('installment_number').execute().data or []
    except Exception as exc:
        logger.warning("Repayment schedule lookup failed for %s: %s", request_id, exc)
    schedule_rows = [apply_repayment_payment_fallback(row) for row in schedule_rows]
    if not schedule_rows:
        generated_request = {**request_row, "employer_id": employer_id}
        try:
            schedule_rows = create_repayment_schedule_rows(generated_request, employer_id)
        except Exception as exc:
            logger.warning("Repayment schedule auto-heal insert failed for %s: %s", request_id, exc)
        schedule_rows = [apply_repayment_payment_fallback(row) for row in schedule_rows]
        if not schedule_rows:
            logger.warning("Repayment schedule rows missing for %s; returning generated preview", request_id)
            schedule_rows = generated_repayment_schedule_rows({**request_row, "employer_id": employer_id}, employer_id)
    schedule = [{**row, "status": get_schedule_status(row)} for row in sorted(schedule_rows, key=lambda r: int(r.get("installment_number") or 0))]
    try:
        repayment_status = update_request_repayment_status(request_id)
    except Exception as exc:
        logger.warning("Unable to refresh repayment status for %s: %s", request_id, exc)
        statuses = [row.get("status") for row in schedule]
        repayment_status = "paid" if statuses and all(s == "paid" for s in statuses) else "overdue" if "overdue" in statuses else "partial" if "paid" in statuses else "pending"
    enriched_request = enrich_salary_requests([{**request_row, "repayment_status": repayment_status}])[0]
    total_due = sum(float(row.get("due_amount") or 0) for row in schedule)
    total_paid = sum(float(row.get("paid_amount") or 0) for row in schedule)
    return {
        "success": True,
        "request": enriched_request,
        "schedule": schedule,
        "summary": {
            "total_due": total_due,
            "total_paid": total_paid,
            "pending": len([row for row in schedule if row.get("status") == "pending"]),
            "paid": len([row for row in schedule if row.get("status") == "paid"]),
            "overdue": len([row for row in schedule if row.get("status") == "overdue"]),
            "total_installments": len(schedule),
        },
    }

@api_router.get("/early-salary/{request_id}/repayment-schedule")
def get_early_salary_repayment_schedule(request_id: str, user: Dict[str, Any] = Depends(require_user)):
    return build_request_repayment_schedule_payload(request_id, user)

@api_router.get("/employer/reports/early-salary-repayments")
def employer_repayment_report(employer_id: str = "", status: Optional[str] = None, due_month: Optional[str] = None, employee_id: Optional[str] = None, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    if employee_id and employee_id != "all":
        assert_employee_access(employee_id, user)
    try:
        query = supabase.table('early_salary_repayment_schedule').select('*').eq('employer_id', employer_id)
        if employee_id and employee_id != "all":
            query = query.eq('employee_id', employee_id)
        rows = query.order('due_date').execute().data or []
    except Exception as e:
        logger.warning("Employer repayment report unavailable: %s", e)
        rows = []
    try:
        emp_rows = get_employer_employee_rows(employer_id, "employee_id")
        emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
        request_rows = []
        if emp_ids:
            request_query = supabase.table('early_salary_requests').select('*').in_('employee_id', emp_ids)
            if employee_id and employee_id != "all":
                request_query = request_query.eq('employee_id', employee_id)
            request_rows = request_query.execute().data or []
        request_rows = [request_row for request_row in request_rows if str(request_row.get("status") or "").lower() in REPAYMENT_REPORT_REQUEST_STATUSES]
        existing_request_ids = {row.get("request_id") for row in rows if row.get("request_id")}
        for request_row in request_rows:
            if request_row.get("id") not in existing_request_ids:
                try:
                    created_rows = create_repayment_schedule_rows(request_row, employer_id)
                except Exception as row_exc:
                    logger.warning("Employer repayment schedule fallback failed for request %s: %s", request_row.get("id"), row_exc)
                    created_rows = []
                if created_rows:
                    rows.extend(created_rows)
                else:
                    try:
                        rows.extend(generated_repayment_schedule_rows(request_row, employer_id))
                    except Exception as row_exc:
                        logger.warning("Employer repayment preview fallback failed for request %s: %s", request_row.get("id"), row_exc)
    except Exception as e:
        logger.warning("Employer repayment report generated schedule fallback skipped: %s", e)
    if due_month and due_month != "all":
        rows = [r for r in rows if (r.get("due_date") or "").startswith(due_month)]
    if status and status != "all":
        rows = [r for r in rows if get_schedule_status(r) == status]
    return build_repayment_report(rows)

@api_router.get("/admin/reports/early-salary-repayments")
def admin_repayment_report(employer_id: Optional[str] = None, status: Optional[str] = None, due_month: Optional[str] = None, employee_id: Optional[str] = None, user: Dict[str, Any] = Depends(require_admin)):
    try:
        query = supabase.table('early_salary_repayment_schedule').select('*')
        if employer_id and employer_id != "all":
            query = query.eq('employer_id', employer_id)
        if employee_id and employee_id != "all":
            query = query.eq('employee_id', employee_id)
        rows = query.order('due_date').execute().data or []
    except Exception as e:
        logger.warning("Admin repayment report unavailable: %s", e)
        rows = []
    try:
        request_query = supabase.table('early_salary_requests').select('*')
        if employee_id and employee_id != "all":
            request_query = request_query.eq('employee_id', employee_id)
        request_rows = request_query.execute().data or []
        if employer_id and employer_id != "all":
            emp_rows = get_employer_employee_rows(employer_id, "employee_id")
            emp_ids = {e["employee_id"] for e in emp_rows if e.get("employee_id")}
            request_rows = [request_row for request_row in request_rows if request_row.get("employee_id") in emp_ids]
        request_rows = [request_row for request_row in request_rows if str(request_row.get("status") or "").lower() in REPAYMENT_REPORT_REQUEST_STATUSES]
        existing_request_ids = {row.get("request_id") for row in rows if row.get("request_id")}
        employee_employer_map = {}
        if request_rows:
            employees = supabase.table('users').select('employee_id,employer_id').in_('employee_id', [r.get("employee_id") for r in request_rows if r.get("employee_id")]).execute().data or []
            employee_employer_map = {employee.get("employee_id"): employee.get("employer_id", "") for employee in employees}
        for request_row in request_rows:
            if request_row.get("id") not in existing_request_ids:
                row_employer_id = employee_employer_map.get(request_row.get("employee_id"), "")
                try:
                    created_rows = create_repayment_schedule_rows(request_row, row_employer_id)
                except Exception as row_exc:
                    logger.warning("Admin repayment schedule fallback failed for request %s: %s", request_row.get("id"), row_exc)
                    created_rows = []
                if created_rows:
                    rows.extend(created_rows)
                else:
                    try:
                        rows.extend(generated_repayment_schedule_rows(request_row, row_employer_id))
                    except Exception as row_exc:
                        logger.warning("Admin repayment preview fallback failed for request %s: %s", request_row.get("id"), row_exc)
    except Exception as e:
        logger.warning("Admin repayment report generated schedule fallback skipped: %s", e)
    if due_month and due_month != "all":
        rows = [r for r in rows if (r.get("due_date") or "").startswith(due_month)]
    if status and status != "all":
        rows = [r for r in rows if get_schedule_status(r) == status]
    return build_repayment_report(rows)

def mark_repayment_paid(installment_id: str, request: RepaymentMarkPaidRequest, role: str, employer_id: Optional[str] = None):
    query = supabase.table('early_salary_repayment_schedule').select('*').eq('id', installment_id)
    if employer_id:
        query = query.eq('employer_id', employer_id)
    schedule_table_available = True
    try:
        existing = query.execute().data or []
    except Exception as exc:
        logger.warning("Repayment schedule lookup failed for %s: %s", installment_id, exc)
        existing = []
        schedule_table_available = False
    if not existing:
        try:
            materialized = materialize_generated_repayment_installment(installment_id)
            if materialized:
                existing = [materialized]
        except Exception as exc:
            logger.warning("Repayment generated installment materialization failed for %s: %s", installment_id, exc)
    if not existing:
        raise HTTPException(status_code=404, detail="Repayment installment not found or not saved yet")
    installment = existing[0]
    update_id = installment.get("id") or installment_id
    paid_amount = float(request.paid_amount if request.paid_amount is not None else installment.get("due_amount", 0))
    update = {
        "paid_amount": paid_amount,
        "status": "paid",
        "paid_date": now_iso(),
        "marked_by": request.marked_by or role,
        "remarks": request.remarks or "",
    }
    if schedule_table_available:
        try:
            res, removed_columns = update_repayment_schedule_compatible(update_id, update)
            if removed_columns and res.data:
                for row in res.data:
                    row.update({key: value for key, value in update.items() if key in removed_columns})
            repayment_row = res.data[0] if res.data else {**installment, **update}
        except Exception as exc:
            logger.warning("Repayment schedule update failed for %s; saving payment fallback: %s", update_id, exc)
            repayment_row = save_repayment_payment_fallback(installment, update)
    else:
        repayment_row = save_repayment_payment_fallback(installment, update)
    try:
        update_request_repayment_status(installment.get("request_id"))
    except Exception as exc:
        logger.warning("Repayment parent status update failed for %s: %s", installment.get("request_id"), exc)
    notify_employee_safe(
        installment.get("employee_id", ""),
        title="Repayment Successful",
        body=f"Your repayment installment of Rs. {float(installment.get('total_amount') or installment.get('amount') or 0):,.0f} has been marked paid.",
        category="early_salary",
        deep_link="/early-salary-history",
        priority="normal",
        icon="check-decagram",
        data={"installment_id": installment_id, "request_id": installment.get("request_id", ""), "status": "paid"},
        dedupe_key=f"early_salary_repayment:{installment_id}:paid",
    )
    return {"success": True, "message": "Repayment installment marked paid", "repayment": repayment_row}

@api_router.put("/employer/repayments/{installment_id}/mark-paid")
def employer_mark_repayment_paid(installment_id: str, request: RepaymentMarkPaidRequest, employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    return mark_repayment_paid(installment_id, request, "employer", employer_id)

@api_router.put("/admin/repayments/{installment_id}/mark-paid")
def admin_mark_repayment_paid(installment_id: str, request: RepaymentMarkPaidRequest, user: Dict[str, Any] = Depends(require_admin)):
    return mark_repayment_paid(installment_id, request, "admin")

def parse_generated_installment_id(value: Any) -> Optional[Tuple[str, int]]:
    text = str(value or "")
    if "-" not in text:
        return None
    request_id, installment_number = text.rsplit("-", 1)
    try:
        number = int(installment_number)
    except Exception:
        return None
    if number <= 0:
        return None
    return request_id, number

def materialize_generated_repayment_installment(installment_id: str) -> Optional[Dict[str, Any]]:
    parsed_ref = parse_generated_installment_id(installment_id)
    if not parsed_ref:
        return None
    request_id, installment_number = parsed_ref
    request_rows = supabase.table('early_salary_requests').select('*').eq('id', request_id).limit(1).execute().data or []
    if not request_rows:
        return None
    request_row = request_rows[0]
    employer_id = request_row.get("employer_id") or ""
    if not employer_id and request_row.get("employee_id"):
        employee_rows = supabase.table('users').select('employer_id').eq('employee_id', request_row.get("employee_id")).limit(1).execute().data or []
        employer_id = employee_rows[0].get("employer_id", "") if employee_rows else ""
    try:
        created_rows = create_repayment_schedule_rows(request_row, employer_id)
    except Exception as exc:
        logger.warning("Generated repayment schedule table materialization skipped for %s: %s", installment_id, exc)
        created_rows = []
    if not created_rows:
        try:
            created_rows = supabase.table('early_salary_repayment_schedule').select('*').eq('request_id', request_id).execute().data or []
        except Exception as exc:
            logger.warning("Generated repayment schedule table lookup skipped for %s: %s", installment_id, exc)
            created_rows = []
    if not created_rows:
        created_rows = generated_repayment_schedule_rows({**request_row, "employer_id": employer_id}, employer_id)
    return next((row for row in created_rows if int(row.get("installment_number") or 0) == installment_number), None)

@api_router.put("/admin/repayments/bulk-mark-paid")
def admin_bulk_mark_repayments_paid(request: RepaymentBulkMarkPaidRequest, user: Dict[str, Any] = Depends(require_admin)):
    installment_ids = [item for item in request.installment_ids if item]
    if not installment_ids:
        raise HTTPException(status_code=400, detail="Select at least one repayment installment")
    rows = []
    schedule_table_available = True
    try:
        rows = supabase.table('early_salary_repayment_schedule').select('*').in_('id', installment_ids).execute().data or []
    except Exception as exc:
        logger.warning("Bulk repayment schedule lookup failed: %s", exc)
        rows = []
        schedule_table_available = False
    rows_by_id = {row.get("id"): row for row in rows}
    generated_installment_refs = {item: parse_generated_installment_id(item) for item in installment_ids if item not in rows_by_id}
    for original_id, parsed_ref in generated_installment_refs.items():
        if not parsed_ref:
            continue
        try:
            matching_row = materialize_generated_repayment_installment(original_id)
            if matching_row:
                rows_by_id[original_id] = matching_row
        except Exception as exc:
            logger.warning("Bulk repayment generated installment materialization failed for %s: %s", original_id, exc)
    updated = []
    failed = []
    touched_request_ids = set()
    for installment_id in installment_ids:
        installment = rows_by_id.get(installment_id)
        if not installment:
            failed.append({"id": installment_id, "reason": "Installment not found or not saved yet"})
            continue
        update_id = installment.get("id") or installment_id
        if installment.get("status") == "paid":
            updated.append(installment)
            touched_request_ids.add(installment.get("request_id", ""))
            continue
        update = {
            "paid_amount": float(installment.get("due_amount") or 0),
            "status": "paid",
            "paid_date": now_iso(),
            "marked_by": request.marked_by or "admin",
            "remarks": request.remarks or "",
        }
        try:
            if schedule_table_available:
                res, removed_columns = update_repayment_schedule_compatible(update_id, update)
                if removed_columns and res.data:
                    for row in res.data:
                        row.update({key: value for key, value in update.items() if key in removed_columns})
                updated.append(res.data[0] if res.data else {**installment, **update})
            else:
                updated.append(save_repayment_payment_fallback(installment, update))
            touched_request_ids.add(installment.get("request_id", ""))
        except Exception as exc:
            try:
                updated.append(save_repayment_payment_fallback(installment, update))
                touched_request_ids.add(installment.get("request_id", ""))
            except Exception as fallback_exc:
                failed.append({"id": installment_id, "reason": str(fallback_exc or exc)})
    for request_id in [item for item in touched_request_ids if item]:
        try:
            update_request_repayment_status(request_id)
        except Exception as exc:
            logger.warning("Bulk repayment parent status update failed for %s: %s", request_id, exc)
    return {
        "success": len(failed) == 0,
        "message": (
            f"{len(updated)} installments marked paid"
            if not failed
            else f"{len(updated)} marked paid, {len(failed)} failed. First issue: {failed[0].get('reason', 'Unknown error')}"
        ),
        "updated_count": len(updated),
        "failed_count": len(failed),
        "failed": failed,
    }

@api_router.get("/employer/reports/vouchers")
def employer_voucher_report(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    emp_rows = get_employer_employee_rows(employer_id, "employee_id")
    emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
    vouchers = []
    if emp_ids:
        vouchers = supabase.table('vouchers').select('*').in_('employee_id', emp_ids).execute().data or []
    total_issued = sum(v.get("total", 0) for v in vouchers)
    total_balance = sum(v.get("balance", 0) for v in vouchers)
    return {
        "success": True, "vouchers": vouchers,
        "summary": {
            "total_vouchers": len(vouchers), "total_issued": total_issued,
            "total_balance": total_balance, "total_used": total_issued - total_balance,
            "active": len([v for v in vouchers if v.get("status") == "active" or v.get("balance", 0) > 0]),
        }
    }

# ===================== EMPLOYER: WITHDRAWALS =====================

@api_router.get("/employer/withdrawals")
def get_employer_withdrawals(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    emp_rows = get_employer_employee_rows(employer_id, "employee_id")
    emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
    if not emp_ids:
        return {"success": True, "withdrawals": []}
    withdrawals = supabase.table('withdrawals').select(WITHDRAWAL_SELECT).in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
    return {"success": True, "withdrawals": withdrawals}

def assert_withdrawal_employer_access(withdrawal_id: str, user: Dict[str, Any], allowed_status: Optional[str] = None) -> Dict[str, Any]:
    query = supabase.table('withdrawals').select('*').eq('id', withdrawal_id)
    if allowed_status:
        query = query.eq('status', allowed_status)
    rows = query.limit(1).execute().data or []
    if not rows:
        raise HTTPException(status_code=404, detail="Withdrawal not found or already processed")
    withdrawal = rows[0]
    employee = get_employee_for_access(withdrawal.get("employee_id", ""))
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employer_access(employee.get("employer_id", ""), user)
    return withdrawal

@api_router.post("/employer/withdrawals/{withdrawal_id}/approve")
def approve_withdrawal(withdrawal_id: str, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_withdrawal_employer_access(withdrawal_id, user_token, "pending")
    res = supabase.table('withdrawals').update({"status": "approved"}).eq('id', withdrawal_id).eq('status', 'pending').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found or already processed")
    return {"success": True, "message": "Withdrawal approved"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/process")
def process_withdrawal(withdrawal_id: str, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_withdrawal_employer_access(withdrawal_id, user_token, "approved")
    res = supabase.table('withdrawals').update({"status": "processing"}).eq('id', withdrawal_id).eq('status', 'approved').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found or not approved")
    return {"success": True, "message": "Transfer initiated"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/complete")
def complete_withdrawal(withdrawal_id: str, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_withdrawal_employer_access(withdrawal_id, user_token)
    res = supabase.table('withdrawals').update({"status": "completed", "processed_date": now_iso()}).eq('id', withdrawal_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found")
    return {"success": True, "message": "Withdrawal completed"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/reject")
def reject_withdrawal(withdrawal_id: str, remarks: str = "", user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_withdrawal_employer_access(withdrawal_id, user_token, "pending")
    res = supabase.table('withdrawals').update({"status": "rejected", "remarks": remarks, "processed_date": now_iso()}).eq('id', withdrawal_id).eq('status', 'pending').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found or already processed")
    return {"success": True, "message": "Withdrawal rejected"}

def build_employee_template_file() -> bytes:
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Employee Template"
    headers = [
        "Name *",
        "Email *",
        "Mobile *",
        "Password *",
        "Monthly Salary *",
        "Designation",
        "Department *",
        "Team",
        "Joining Date",
        "Bank Account",
        "Bank Name",
        "IFSC Code",
        "Address",
        "Branch Location",
        "CIBIL Score",
    ]
    header_fill = PatternFill(start_color="4472C4", end_color="4472C4", fill_type="solid")
    header_font = Font(bold=False, color="FFFFFF")
    for col_num, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col_num, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    sample_data = [
        [
            "John Doe", "john@example.com", "9876543210", "pass123", 50000,
            "Developer", "Engineering", "Backend", "2026-04-01", "1234567890",
            "HDFC Bank", "HDFC0001234", "221B Baker Street, Mumbai",
            "Mumbai Andheri", 650,
        ],
        [
            "Jane Smith", "jane@example.com", "9876543211", "pass123", 60000,
            "Designer", "Design", "", "2026-05-15", "0987654321",
            "ICICI Bank", "ICIC0001234", "42 Park Road, Bengaluru",
            "Bengaluru Koramangala", 720,
        ],
    ]
    for row_num, row_data in enumerate(sample_data, 2):
        for col_num, value in enumerate(row_data, 1):
            ws.cell(row=row_num, column=col_num, value=value)
    for col in ws.columns:
        max_length = max((len(str(cell.value)) for cell in col if cell.value), default=0)
        ws.column_dimensions[col[0].column_letter].width = max_length + 2

    options = wb.create_sheet("Field Options")
    option_headers = ["Field", "Required", "Format / Options", "Example"]
    for col_num, header in enumerate(option_headers, 1):
        cell = options.cell(row=1, column=col_num, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    option_rows = [
        ["Name", "Yes", "Employee full name", "John Doe"],
        ["Email", "Yes", "Unique valid email address", "john@example.com"],
        ["Mobile", "Yes", "10 digit mobile number", "9876543210"],
        ["Password", "Yes", "Initial password, minimum 6 characters", "pass123"],
        ["Monthly Salary", "Yes", "Positive number", "50000"],
        ["Designation", "No", "Free text job title", "Developer"],
        ["Department", "Yes", "Must match a department created in Employer panel", "Engineering"],
        ["Team", "No", "Must match a team under the selected department when supplied", "Backend"],
        ["Joining Date", "No", "YYYY-MM-DD or DD/MM/YYYY", "2026-04-01"],
        ["Bank Account", "No", "Account number as text or number", "1234567890"],
        ["Bank Name", "No", "Bank name", "HDFC Bank"],
        ["IFSC Code", "No", "IFSC code", "HDFC0001234"],
        ["Address", "No", "Employee address", "221B Baker Street, Mumbai"],
        ["Branch Location", "No", "Office or branch location", "Mumbai Andheri"],
        ["CIBIL Score", "No", "Number, defaults to 650 when blank", "720"],
    ]
    for row_num, row_data in enumerate(option_rows, 2):
        for col_num, value in enumerate(row_data, 1):
            options.cell(row=row_num, column=col_num, value=value)
    for col in options.columns:
        max_length = max((len(str(cell.value)) for cell in col if cell.value), default=0)
        options.column_dimensions[col[0].column_letter].width = min(max_length + 2, 60)

    output = BytesIO()
    wb.save(output)
    return output.getvalue()


def employee_template_response() -> Response:
    file_bytes = build_employee_template_file()
    filename = "employee_upload_template.xlsx"
    return Response(
        content=file_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f"attachment; filename={filename}; filename*=UTF-8''{quote(filename)}",
            "Content-Length": str(len(file_bytes)),
            "Cache-Control": "public, max-age=300",
        },
    )


# ===================== DOWNLOADS =====================

@api_router.get("/downloads/employee-upload-template.xlsx")
def download_public_employee_template():
    return employee_template_response()


# ===================== EMPLOYER: DOWNLOAD TEMPLATE =====================

@api_router.get("/employer/download-template")
def download_employee_template(user: Dict[str, Any] = Depends(require_employer_or_admin)):
    return employee_template_response()

# ===================== EMPLOYER: BULK UPLOAD =====================

@api_router.post("/employer/bulk-upload")
def bulk_upload_employees(employer_id: str = "", file: UploadFile = File(...), user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user_token, employer_id)
    filename = (file.filename or "").lower()
    if not filename.endswith(('.xlsx', '.xlsm')):
        raise HTTPException(status_code=400, detail="Only Excel files (.xlsx, .xlsm) are supported")
    try:
        from io import BytesIO
        import openpyxl

        def is_blank(value):
            return value is None or str(value).strip() == ""

        def clean(value):
            return "" if is_blank(value) else str(value).strip()

        def clean_date(value):
            if is_blank(value):
                return ""
            if isinstance(value, datetime):
                return value.strftime("%Y-%m-%d")
            return str(value).strip()

        def clean_float(value, default=0):
            if is_blank(value):
                return default
            return float(str(value).replace(",", "").strip())

        def clean_positive_salary(value):
            salary = clean_float(value, 0)
            if salary <= 0:
                raise ValueError("Monthly Salary must be greater than 0")
            return salary

        contents = file.file.read()
        workbook = openpyxl.load_workbook(BytesIO(contents), read_only=True, data_only=True)
        worksheet = workbook["Employee Template"] if "Employee Template" in workbook.sheetnames else workbook.active
        headers = [
            str(cell.value or "").strip().replace(" *", "")
            for cell in next(worksheet.iter_rows(min_row=1, max_row=1), [])
        ]
        if not headers:
            raise HTTPException(status_code=400, detail="Excel file is missing a header row")

        required_fields = ['Name', 'Email', 'Mobile', 'Password', 'Monthly Salary', 'Department']
        missing_headers = [field for field in required_fields if field not in headers]
        if missing_headers:
            raise HTTPException(status_code=400, detail=f"Missing columns: {', '.join(missing_headers)}")
        departments_by_name = {row.get("name", "").strip().lower(): row for row in list_employer_departments(employer_id)}
        teams_by_department_and_name = {
            (row.get("department_id", ""), row.get("name", "").strip().lower()): row
            for row in list_employer_teams(employer_id)
        }

        rows = []
        for row_number, values in enumerate(worksheet.iter_rows(min_row=2, values_only=True), start=2):
            row = {headers[index]: values[index] if index < len(values) else None for index in range(len(headers))}
            if all(is_blank(value) for value in row.values()):
                continue
            rows.append((row_number, row))

        results = {"success": [], "failed": [], "total": len(rows)}
        for row_number, row in rows:
            try:
                if is_blank(row.get('Name')) or is_blank(row.get('Email')):
                    continue
                missing = [field for field in required_fields if is_blank(row.get(field))]
                if missing:
                    results["failed"].append({"row": row_number, "email": clean(row.get('Email')) or 'N/A', "reason": f"Missing: {', '.join(missing)}"})
                    continue
                email = clean(row['Email']).lower()
                existing = supabase.table('users').select('id').eq('email', email).execute()
                if existing.data:
                    results["failed"].append({"row": row_number, "email": email, "reason": "Email already exists"})
                    continue
                monthly_salary = clean_positive_salary(row['Monthly Salary'])
                emp_id = f"emp_{uuid.uuid4().hex[:8]}"
                department_name = clean(row.get('Department'))
                team_name = clean(row.get('Team'))
                department = departments_by_name.get(department_name.lower())
                if not department:
                    raise ValueError(f"Department '{department_name}' is not configured")
                team = None
                if team_name:
                    team = teams_by_department_and_name.get((department.get("id", ""), team_name.lower()))
                    if not team:
                        raise ValueError(f"Team '{team_name}' is not configured under department '{department_name}'")
                org_mapping = resolve_employee_org_mapping(employer_id, {
                    "department_id": department.get("id", ""),
                    "team_id": team.get("id", "") if team else "",
                }, employee_id=emp_id)
                user = {
                    "id": str(uuid.uuid4()), "name": clean(row['Name']),
                    "email": email, "mobile": clean(row['Mobile']),
                    "password_hash": hash_password(clean(row['Password'])), "role": "employee",
                    "employee_id": emp_id, "employer_id": employer_id,
                    "monthly_salary": monthly_salary,
                    "designation": clean(row.get('Designation')),
                    "department": org_mapping["department"],
                    "department_id": org_mapping["department_id"],
                    "team_id": org_mapping["team_id"],
                    "bank_account": clean(row.get('Bank Account')),
                    "bank_name": clean(row.get('Bank Name')),
                    "ifsc_code": clean(row.get('IFSC Code')),
                    "joining_date": clean_date(row.get('Joining Date')) or (datetime.utcnow() - timedelta(days=60)).strftime("%Y-%m-%d"),
                    "address": clean(row.get('Address')),
                    "cibil_score": clean_float(row.get('CIBIL Score'), 650),
                    "is_blocked": False,
                    "blocked_at": "",
                    "blocked_by": "",
                    "block_reason": "",
                    "created_at": now_iso(),
                }
                insert_user_compatible(user)
                mark_password_change_required(user, True)
                save_employee_profile(user, {
                    "branch_location": clean(row.get('Branch Location')),
                    "supervisor_id": org_mapping["supervisor_id"],
                    "supervisor_name": org_mapping["supervisor_name"],
                    "department_id": org_mapping["department_id"],
                    "team_id": org_mapping["team_id"],
                    "team_name": org_mapping["team_name"],
                })
                results["success"].append({"row": row_number, "name": user["name"], "email": user["email"], "employee_id": emp_id})
            except Exception as e:
                results["failed"].append({"row": row_number, "email": clean(row.get('Email')) or 'N/A', "reason": str(e)})
        return {"success": True, "message": f"Processed {results['total']} rows. {len(results['success'])} succeeded, {len(results['failed'])} failed.", "results": results}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Error processing Excel file: {str(e)}")

# ===================== ADMIN ENDPOINTS =====================

@api_router.post("/admin/employers/create")
def admin_create_employer(request: CreateEmployerRequest, user: Dict[str, Any] = Depends(require_admin)):
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if not request.company_document_name or not request.company_document_base64:
        raise HTTPException(status_code=400, detail="Company verification document is required")
    validate_document_size(request.company_document_base64)
    try:
        base64.b64decode(request.company_document_base64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid company verification document")
    existing = supabase.table('users').select('id').ilike('email', request.email).execute()
    if existing.data:
        raise HTTPException(status_code=400, detail="Email already registered")
    if not valid_mobile(normalize_mobile(request.mobile)) or len(str(request.mobile or "")) != 10:
        raise HTTPException(status_code=400, detail="Mobile number is required (10 digits)")
    assert_mobile_free(request.mobile)
    employer = {
        "id": str(uuid.uuid4()), "name": request.name, "email": request.email.strip().lower(),
        "mobile": request.mobile, "password_hash": hash_password(request.password),
        "role": "employer", "company_name": request.company_name, "employee_id": "", "created_at": now_iso(),
    }
    insert_user_compatible(employer)
    mark_password_change_required(employer, True)
    save_fallback_record("company_verification_documents", {
        "id": str(uuid.uuid4()),
        "employee_id": "",
        "user_id": employer["id"],
        "employer_id": employer["id"],
        "document_name": request.company_document_name,
        "document_type": request.company_document_type or "application/octet-stream",
        "document_base64": request.company_document_base64,
        "created_at": now_iso(),
    })
    employer["company_document_name"] = request.company_document_name
    if request.company_logo_base64:
        save_employer_branding(employer["id"], {
            "company_logo_name": request.company_logo_name,
            "company_logo_type": request.company_logo_type,
            "company_logo_base64": request.company_logo_base64,
        })
        merge_employer_branding(employer)
    employer.pop("password_hash", None)
    return {"success": True, "message": "Employer created successfully", "employer": employer}

@api_router.post("/admin/employees/create")
def admin_create_employee(request: AdminAddEmployeeRequest, user: Dict[str, Any] = Depends(require_admin)):
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if request.monthly_salary <= 0:
        raise HTTPException(status_code=400, detail="Monthly salary must be greater than 0")
    if not request.company_document_name or not request.company_document_base64:
        raise HTTPException(status_code=400, detail="Company verification document is required")
    validate_document_size(request.company_document_base64)
    try:
        base64.b64decode(request.company_document_base64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid company verification document")
    emp_res = supabase.table('users').select('id,name').eq('id', request.employer_id).eq('role', 'employer').execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employer not found")
    employer_name = emp_res.data[0]["name"]
    existing = supabase.table('users').select('id').ilike('email', request.email).execute()
    if existing.data:
        raise HTTPException(status_code=400, detail="Email already registered")
    if not valid_mobile(normalize_mobile(request.mobile)) or len(str(request.mobile or "")) != 10:
        raise HTTPException(status_code=400, detail="Mobile number is required (10 digits). The employee logs in with it using an OTP.")
    assert_mobile_free(request.mobile)
    emp_id = f"emp_{str(uuid.uuid4())[:8]}"
    user = {
        "id": str(uuid.uuid4()), "name": request.name, "email": request.email.strip().lower(),
        "mobile": request.mobile, "password_hash": hash_password(request.password),
        "role": "employee", "employee_id": emp_id, "employer_id": request.employer_id,
        "employer_name": employer_name, "monthly_salary": request.monthly_salary,
        "designation": request.designation, "department": request.department,
        "joining_date": request.joining_date or datetime.utcnow().strftime("%Y-%m-%d"),
        "bank_account": request.bank_account, "bank_name": request.bank_name, "ifsc_code": request.ifsc_code,
        "address": request.address,
        "cibil_score": request.cibil_score or 650,
        "is_blocked": False,
        "blocked_at": "",
        "blocked_by": "",
        "block_reason": "",
        "created_at": now_iso(),
    }
    insert_user_compatible(user)
    mark_password_change_required(user, True)
    save_employee_profile(user, {
        "branch_location": request.branch_location,
        "supervisor_id": request.supervisor_id,
        "supervisor_name": request.supervisor_name,
    })
    save_fallback_record("company_verification_documents", {
        "id": str(uuid.uuid4()),
        "employee_id": emp_id,
        "user_id": user["id"],
        "employer_id": request.employer_id,
        "document_name": request.company_document_name,
        "document_type": request.company_document_type or "application/octet-stream",
        "document_base64": request.company_document_base64,
        "created_at": now_iso(),
    })
    user["company_document_name"] = request.company_document_name
    user.pop("password_hash", None)
    enrich_employee_access(user)
    return {"success": True, "message": "Employee added under employer", "employee": user}

@api_router.get("/admin/employers")
def get_all_employers(user: Dict[str, Any] = Depends(require_admin)):
    start = time.perf_counter()
    stats: Dict[str, Any] = {"db_queries": 0}
    admin_employers_perf_log("ADMIN_EMPLOYERS_START", start, stats)
    employers = timed_query_counted(
        stats,
        "admin_employers.employers",
        lambda: supabase.table('users').select(USER_PROFILE_SELECT).eq('role', 'employer').execute().data or [],
    )
    employer_ids = [emp.get("id") for emp in employers if emp.get("id")]
    employee_rows = timed_query_counted(
        stats,
        "admin_employers.employees",
        lambda: supabase.table('users').select('employee_id,employer_id').in_('employer_id', employer_ids).eq('role', 'employee').execute().data or [],
    ) if employer_ids else []
    employee_ids_by_employer: Dict[str, List[str]] = {}
    for employee in employee_rows:
        employer_id = employee.get("employer_id")
        employee_id = employee.get("employee_id")
        if employer_id and employee_id:
            employee_ids_by_employer.setdefault(employer_id, []).append(employee_id)
    employee_ids = [employee_id for ids in employee_ids_by_employer.values() for employee_id in ids]

    def count_by_employee_id(table_name: str, label: str) -> Dict[str, int]:
        if not employee_ids:
            return {}
        rows = timed_query_counted(
            stats,
            label,
            lambda: supabase.table(table_name).select('employee_id').in_('employee_id', employee_ids).execute().data or [],
        )
        counts: Dict[str, int] = {}
        for row in rows:
            employee_id = row.get("employee_id")
            if employee_id:
                counts[employee_id] = counts.get(employee_id, 0) + 1
        return counts

    expense_counts_by_employee = count_by_employee_id('expenses', "admin_employers.expenses")
    voucher_counts_by_employee = count_by_employee_id('vouchers', "admin_employers.vouchers")
    salary_request_counts_by_employee = count_by_employee_id('early_salary_requests', "admin_employers.early_salary_requests")
    branding_by_employer: Dict[str, Dict[str, Any]] = {}
    if employer_ids:
        branding_rows = timed_query_counted(
            stats,
            "admin_employers.branding",
            lambda: supabase.table("transactions")
            .select("id,merchant")
            .in_("id", [employer_branding_id(employer_id) for employer_id in employer_ids])
            .eq("type", fallback_type("employer_branding"))
            .execute()
            .data
            or [],
        )
        for row in branding_rows:
            branding = decode_fallback_record(row)
            if branding:
                branding_by_employer[row.get("id", "").replace("employer_branding_", "", 1)] = branding
    admin_employers_perf_log("ADMIN_EMPLOYERS_DB_COMPLETE", start, stats, f"employers={len(employers)}")

    for emp in employers:
        emp.pop("password_hash", None)
        emp_id = emp["id"]
        apply_employer_branding(emp, branding_by_employer.get(emp_id))
        emp_ids = employee_ids_by_employer.get(emp_id, [])
        emp["employee_count"] = len(emp_ids)
        emp["expense_count"] = sum(expense_counts_by_employee.get(employee_id, 0) for employee_id in emp_ids)
        emp["voucher_count"] = sum(voucher_counts_by_employee.get(employee_id, 0) for employee_id in emp_ids)
        emp["salary_request_count"] = sum(salary_request_counts_by_employee.get(employee_id, 0) for employee_id in emp_ids)
    response = {"success": True, "employers": employers, "total": len(employers)}
    payload_size = len(json.dumps(response, default=str).encode("utf-8"))
    admin_employers_perf_log("ADMIN_EMPLOYERS_SERIALIZE_COMPLETE", start, stats, f"payload_bytes={payload_size}")
    admin_employers_perf_log("ADMIN_EMPLOYERS_COMPLETE", start, stats, f"payload_bytes={payload_size}")
    return response

@api_router.get("/admin/employer/{employer_id}/data")
def admin_get_employer_data(employer_id: str, user: Dict[str, Any] = Depends(require_admin)):
    emp_res = supabase.table('users').select('*').eq('id', employer_id).eq('role', 'employer').execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employer not found")
    employer = emp_res.data[0]
    employer.pop("password_hash", None)
    merge_employer_branding(employer)
    employees = supabase.table('users').select('*').eq('employer_id', employer_id).eq('role', 'employee').execute().data or []
    for e in employees:
        e.pop("password_hash", None)
        merge_employee_profile(e)
        enrich_employee_access(e)
    emp_ids = [e["employee_id"] for e in employees if e.get("employee_id")]
    emp_map = {e["employee_id"]: e["name"] for e in employees}
    expenses = supabase.table('expenses').select('*').in_('employee_id', emp_ids).order('submitted_at', desc=True).execute().data or [] if emp_ids else []
    for ex in expenses:
        ex["employee_name"] = emp_map.get(ex.get("employee_id"), "Unknown")
        normalize_expense(ex)
    attach_generated_documents_bulk(expenses, "expense")
    salary_requests = supabase.table('early_salary_requests').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or [] if emp_ids else []
    salary_requests = enrich_salary_requests(salary_requests)
    vouchers = supabase.table('vouchers').select('*').in_('employee_id', emp_ids).execute().data or [] if emp_ids else []
    withdrawals = supabase.table('withdrawals').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or [] if emp_ids else []
    for withdrawal in withdrawals:
        withdrawal["employee_name"] = emp_map.get(withdrawal.get("employee_id"), "Unknown")
    return {
        "success": True, "employer": employer, "employees": employees,
        "expenses": expenses, "salary_requests": salary_requests, "vouchers": vouchers, "withdrawals": withdrawals,
        "analytics": {
            "total_employees": len(employees), "total_expenses": len(expenses),
            "pending_expenses": len([e for e in expenses if e.get("status") in ["pending", "pending_supervisor", "pending_employer"]]),
            "total_salary_requests": len(salary_requests),
            "pending_salary": len([r for r in salary_requests if r.get("status") == "pending"]),
            "total_salary_disbursed": sum(r.get("disbursed_amount", 0) for r in salary_requests if r.get("status") == "disbursed"),
            "total_expenses_approved": sum(e.get("amount", 0) for e in expenses if e.get("status") == "approved"),
            "total_vouchers": len(vouchers),
            "total_voucher_issued": sum(v.get("total", 0) for v in vouchers),
            "total_withdrawals": len(withdrawals),
            "total_withdrawn": sum(w.get("amount", 0) for w in withdrawals),
        }
    }

@api_router.get("/admin/users")
def get_all_users(user: Dict[str, Any] = Depends(require_admin)):
    users = supabase.table('users').select('*').execute().data or []
    for u in users:
        u.pop("password_hash", None)
        if u.get("role") == "employee":
            merge_employee_profile(u)
        elif u.get("role") == "employer":
            merge_employer_branding(u)
    return {"success": True, "users": users, "total": len(users)}

@api_router.get("/admin/users/{user_id}")
def get_user(user_id: str, user: Dict[str, Any] = Depends(require_admin)):
    res = supabase.table('users').select('*').eq('id', user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="User not found")
    user = res.data[0]
    user.pop("password_hash", None)
    if user.get("role") == "employee":
        merge_employee_profile(user)
    elif user.get("role") == "employer":
        merge_employer_branding(user)
    return {"success": True, "user": user}

@api_router.put("/admin/users/{user_id}/role")
def update_user_role(user_id: str, role: str, user: Dict[str, Any] = Depends(require_admin)):
    if role not in ["employee", "employer", "admin"]:
        raise HTTPException(status_code=400, detail="Invalid role")
    res = supabase.table('users').update({"role": role}).eq('id', user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="User not found")
    return {"success": True, "message": f"User role updated to {role}"}

@api_router.put("/admin/users/{user_id}")
def admin_update_user(user_id: str, data: dict, user: Dict[str, Any] = Depends(require_admin)):
    try:
        update = {}
        for field in ["name", "email", "mobile", "designation", "department", "joining_date",
                      "bank_account", "bank_name", "ifsc_code", "address", "employer_id",
                      "employer_name", "company_name", "company_document_name"]:
            if field in data:
                update[field] = data[field]
        if "monthly_salary" in data:
            monthly_salary = parse_money_value(data["monthly_salary"], 0)
            if monthly_salary <= 0:
                raise HTTPException(status_code=400, detail="Monthly salary must be greater than 0")
            update["monthly_salary"] = monthly_salary
        if "cibil_score" in data:
            update["cibil_score"] = float(data["cibil_score"] or 650)
        if not update:
            if not any(key in data for key in ["branch_location", "supervisor_id", "supervisor_name", "company_logo_name", "company_logo_type", "company_logo_base64"]):
                raise HTTPException(status_code=400, detail="No valid fields to update")
        if update:
            update_user_compatible(update, lambda query: query.eq('id', user_id))
        user_res = supabase.table('users').select('id,employee_id,role').eq('id', user_id).limit(1).execute()
        if user_res.data:
            if user_res.data[0].get("role") == "employee":
                if "name" in data:
                    recheck_kyc_after_rename(user_res.data[0].get("employee_id") or "", data.get("name"))
                save_employee_profile(user_res.data[0], data)
            elif user_res.data[0].get("role") == "employer":
                save_employer_branding(user_id, data)
        return {"success": True, "message": "Employee updated successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/admin/users/{user_id}/reset-password")
def admin_reset_password(user_id: str, data: dict, user: Dict[str, Any] = Depends(require_admin)):
    new_password = data.get("new_password", "")
    if len(new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    user_res = supabase.table('users').select('id,email,employee_id,role').eq('id', user_id).execute()
    supabase.table('users').update({"password_hash": hash_password(new_password)}).eq('id', user_id).execute()
    if user_res.data and user_res.data[0].get("role") in ["employee", "employer"]:
        mark_password_change_required(user_res.data[0], True)
    return {"success": True, "message": "Password updated successfully"}

OPEN_REQUEST_STATUSES = ("pending", "pending_employer", "approved", "processing", "disbursed", "active")

@api_router.delete("/me/account")
def delete_my_account(user: Dict[str, Any] = Depends(require_user)):
    """Employee: delete my account (Menu > Delete account). Not allowed while an early salary is
    being processed or not yet repaid. Erases KYC, photos, eligibility and the login."""
    if user.get("role") not in ("employee", "customer"):
        raise HTTPException(status_code=403, detail="Only employees can delete their account here. Please contact Advance Money support.")
    user_id = user.get("sub") or user.get("id")
    rows = supabase.table('users').select('id,employee_id').eq('id', user_id).execute().data or []
    if not rows:
        raise HTTPException(status_code=404, detail="Account not found")
    employee_id = rows[0].get("employee_id")
    if employee_id:
        try:
            open_rows = supabase.table('early_salary_requests').select('id,status').eq('employee_id', employee_id).in_('status', list(OPEN_REQUEST_STATUSES)).execute().data or []
        except Exception as exc:
            logger.warning("Could not check open requests before account delete: %s", exc)
            raise HTTPException(status_code=503, detail="Could not delete right now. Please try again later.")
        if open_rows:
            raise HTTPException(status_code=400, detail="You have an early salary that is in progress or not yet repaid. You can delete your account after it is closed.")
        try:
            erase_kyc_data(employee_id)
        except Exception as exc:
            logger.warning("Could not erase KYC data for %s: %s", user_id, exc)
    supabase.table('users').delete().eq('id', user_id).execute()
    logger.warning("Employee deleted own account %s", user_id)
    return {"success": True, "message": "Your account has been deleted."}

@api_router.delete("/admin/users/{user_id}")
def delete_user(user_id: str, user: Dict[str, Any] = Depends(require_admin)):
    # Deleting an employee erases their KYC, photos, eligibility and credit report too.
    found = supabase.table('users').select('id,role,employee_id').eq('id', user_id).execute().data or []
    if found and found[0].get("employee_id"):
        try:
            erase_kyc_data(found[0]["employee_id"])
        except Exception as exc:
            logger.warning("Could not erase KYC data for %s: %s", user_id, exc)
    res = supabase.table('users').delete().eq('id', user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="User not found")
    return {"success": True, "message": "User deleted successfully"}

@api_router.delete("/admin/employers/delete/{employer_id}")
def delete_employer(employer_id: str, user: Dict[str, Any] = Depends(require_admin)):
    emp_res = supabase.table('users').select('id').eq('id', employer_id).eq('role', 'employer').execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employer not found")
    emp_employees = supabase.table('users').select('employee_id').eq('employer_id', employer_id).execute().data or []
    emp_ids = [e["employee_id"] for e in emp_employees if e.get("employee_id")]
    supabase.table('users').delete().eq('employer_id', employer_id).execute()
    if emp_ids:
        supabase.table('expenses').delete().in_('employee_id', emp_ids).execute()
        supabase.table('early_salary_requests').delete().in_('employee_id', emp_ids).execute()
        supabase.table('vouchers').delete().in_('employee_id', emp_ids).execute()
    supabase.table('users').delete().eq('id', employer_id).execute()
    return {"success": True, "message": "Employer and all associated data deleted successfully"}

@api_router.get("/admin/analytics")
def get_analytics(user: Dict[str, Any] = Depends(require_admin)):
    all_users = supabase.table('users').select('id,role,created_at').execute().data or []
    total_users = len(all_users)
    total_employees = len([u for u in all_users if u["role"] == "employee"])
    total_employers = len([u for u in all_users if u["role"] == "employer"])
    total_salary_requests = len(supabase.table('early_salary_requests').select('id').execute().data or [])
    recent_users = sorted(all_users, key=lambda u: u.get("created_at", ""), reverse=True)[:5]
    return {
        "success": True,
        "analytics": {
            "users": {"total": total_users, "employees": total_employees, "employers": total_employers, "admins": total_users - total_employees - total_employers},
            "jobs": {"total": 0, "active": 0, "inactive": 0},
            "applications": {"total": 0, "pending": 0, "hired": 0},
            "early_salary": {"total_requests": total_salary_requests},
            "recent_users": recent_users,
        }
    }

# ===================== ADMIN: PLATFORM SETTINGS =====================

@api_router.get("/admin/settings")
def get_admin_settings_deprecated(user: Dict[str, Any] = Depends(require_admin)):
    return get_platform_settings()

@api_router.get("/admin/platform-settings")
def get_platform_settings_api(employer_id: str = None, user: Dict[str, Any] = Depends(require_admin)):
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    return {"success": True, "settings": settings}

@api_router.get("/admin/employer-settings/{employer_id}")
def get_employer_settings_api(employer_id: str, user: Dict[str, Any] = Depends(require_admin)):
    return {"success": True, "settings": get_employer_settings(employer_id)}

@api_router.put("/admin/platform-settings")
def update_platform_settings_api(updates: PlatformSettingsUpdate, employer_id: str = None, user: Dict[str, Any] = Depends(require_admin)):
    if employer_id:
        existing = get_employer_settings(employer_id)
        update = {k: v for k, v in {
            "fee_slabs": updates.fee_slabs, "max_salary_percentage": updates.max_salary_percentage,
            "platform_fee_type": updates.platform_fee_type,
            "platform_fee_percentage": updates.platform_fee_percentage,
            "annual_roi_percentage": updates.annual_roi_percentage,
            "processing_fee_type": updates.processing_fee_type,
            "processing_fee_amount": updates.processing_fee_amount,
            "processing_fee_percentage": updates.processing_fee_percentage,
            "gst_percentage": max(0.0, min(50.0, float(updates.gst_percentage))) if updates.gst_percentage is not None else None,
            "max_withdrawals_per_month": updates.max_withdrawals_per_month,
            "min_early_salary_amount": updates.min_early_salary_amount,
            "max_early_salary_amount": updates.max_early_salary_amount,
            "salary_date": clamp_salary_date(updates.salary_date) if updates.salary_date is not None else None,
            "allowed_repayment_months": normalize_allowed_repayment_months(updates.allowed_repayment_months, strict=True) if updates.allowed_repayment_months is not None else None,
            "reimbursement_receipt_required_amount": updates.reimbursement_receipt_required_amount,
            "enabled_expense_categories": updates.enabled_expense_categories,
            "reimbursement_enabled": updates.reimbursement_enabled,
            "early_salary_enabled": updates.early_salary_enabled,
            "credit_card_enabled": updates.credit_card_enabled,
            "group_health_enabled": updates.group_health_enabled,
        }.items() if v is not None}
        existing.update(update)
        saved = save_employer_settings(existing, employer_id)
        return {"success": True, "message": "Employer settings updated successfully", "settings": {**get_employer_settings(employer_id), **saved}}
    else:
        settings = get_platform_settings()
        update = {k: v for k, v in {
            "fee_slabs": updates.fee_slabs, "max_salary_percentage": updates.max_salary_percentage,
            "platform_fee_type": updates.platform_fee_type,
            "platform_fee_percentage": updates.platform_fee_percentage,
            "annual_roi_percentage": updates.annual_roi_percentage,
            "processing_fee_type": updates.processing_fee_type,
            "processing_fee_amount": updates.processing_fee_amount,
            "processing_fee_percentage": updates.processing_fee_percentage,
            "gst_percentage": max(0.0, min(50.0, float(updates.gst_percentage))) if updates.gst_percentage is not None else None,
            "max_withdrawals_per_month": updates.max_withdrawals_per_month,
            "min_early_salary_amount": updates.min_early_salary_amount,
            "max_early_salary_amount": updates.max_early_salary_amount,
            "salary_date": clamp_salary_date(updates.salary_date) if updates.salary_date is not None else None,
            "allowed_repayment_months": normalize_allowed_repayment_months(updates.allowed_repayment_months, strict=True) if updates.allowed_repayment_months is not None else None,
            "reimbursement_receipt_required_amount": updates.reimbursement_receipt_required_amount,
            "enabled_expense_categories": updates.enabled_expense_categories,
            "reimbursement_enabled": updates.reimbursement_enabled,
            "early_salary_enabled": updates.early_salary_enabled,
            "credit_card_enabled": updates.credit_card_enabled,
            "group_health_enabled": updates.group_health_enabled,
        }.items() if v is not None}
        settings.update(update)
        save_platform_pricing_settings(settings)
        try:
            supabase.table('platform_settings').upsert({k: v for k, v in settings.items() if k != "gst_percentage"}).execute()
        except Exception as e:
            logger.warning("Platform settings DB save skipped for compatibility: %s", e)
        return {"success": True, "message": "Settings updated successfully", "settings": settings}

@api_router.post("/admin/platform-settings/add-slab")
def add_fee_slab(slab: dict, employer_id: str = None, user: Dict[str, Any] = Depends(require_admin)):
    if not all(k in slab for k in ["min_amount", "max_amount", "fee"]):
        raise HTTPException(status_code=400, detail="Slab must have min_amount, max_amount, and fee")
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    fee_slabs = settings.get("fee_slabs", [])
    fee_slabs.append({"min_amount": slab["min_amount"], "max_amount": slab["max_amount"], "fee": slab["fee"]})
    fee_slabs = sorted(fee_slabs, key=lambda x: x["min_amount"])
    if employer_id:
        settings["fee_slabs"] = fee_slabs
        save_employer_settings(settings, employer_id)
    else:
        supabase.table('platform_settings').update({"fee_slabs": fee_slabs}).eq('id', 'platform_settings').execute()
    return {"success": True, "message": "Fee slab added", "fee_slabs": fee_slabs}

@api_router.delete("/admin/platform-settings/remove-slab/{index}")
def remove_fee_slab(index: int, employer_id: str = None, user: Dict[str, Any] = Depends(require_admin)):
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    fee_slabs = settings.get("fee_slabs", [])
    if index < 0 or index >= len(fee_slabs):
        raise HTTPException(status_code=400, detail="Invalid slab index")
    fee_slabs.pop(index)
    if employer_id:
        settings["fee_slabs"] = fee_slabs
        save_employer_settings(settings, employer_id)
    else:
        supabase.table('platform_settings').update({"fee_slabs": fee_slabs}).eq('id', 'platform_settings').execute()
    return {"success": True, "message": "Fee slab removed", "fee_slabs": fee_slabs}

@api_router.post("/admin/platform-settings/reset")
def reset_platform_settings(user: Dict[str, Any] = Depends(require_admin)):
    new_settings = {"id": "platform_settings", **DEFAULT_PLATFORM_SETTINGS}
    supabase.table('platform_settings').upsert(new_settings).execute()
    return {"success": True, "message": "Settings reset to defaults", "settings": new_settings}

# ===================== EMPLOYEE ENDPOINTS =====================

def dashboard_employee_payload(employee: Dict[str, Any], stats: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    payload = dict(employee)
    payload.pop("password_hash", None)
    if payload.get("employer_id"):
        query_timer = timed_query_counted if stats is not None else lambda _stats, label, fn: timed_query(label, fn)
        employer_rows = query_timer(
            stats or {},
            "dashboard.employer",
            lambda: supabase.table('users').select('id,name,company_name').eq('id', payload["employer_id"]).limit(1).execute().data or [],
        )
        if employer_rows:
            employer = employer_rows[0]
            merge_employer_branding(employer)
            payload["employer_name"] = employer.get("company_name") or employer.get("name", "")
            payload["company_name"] = employer.get("company_name", "")
            payload["company_logo_name"] = employer.get("employee_logo_name", "")
            payload["company_logo_type"] = employer.get("employee_logo_type", "")
            payload["company_logo_base64"] = employer.get("employee_logo_base64", "")
    return {
        "id": payload.get("id", ""),
        "name": payload.get("name", ""),
        "email": payload.get("email", ""),
        "mobile": payload.get("mobile", ""),
        "employee_id": payload.get("employee_id", ""),
        "role": payload.get("role", ""),
        "monthly_salary": payload.get("monthly_salary", 0),
        "company_name": payload.get("company_name", ""),
        "employer_name": payload.get("employer_name", ""),
        "company_logo_name": payload.get("company_logo_name", ""),
        "company_logo_type": payload.get("company_logo_type", ""),
        "company_logo_base64": payload.get("company_logo_base64", ""),
        "product_access": payload.get("product_access", {}),
    }

def legacy_wallet_summary(employee_id: str, stats: Optional[Dict[str, Any]] = None, label_prefix: str = "wallet") -> Dict[str, Any]:
    query_timer = timed_query_counted if stats is not None else lambda _stats, label, fn: timed_query(label, fn)
    query_stats = stats or {}
    expenses = query_timer(
        query_stats,
        f"{label_prefix}.expenses",
        lambda: supabase.table('expenses').select('amount').eq('employee_id', employee_id).eq('status', 'approved').execute().data or [],
    )
    try:
        topups = query_timer(
            query_stats,
            f"{label_prefix}.topups",
            lambda: supabase.table('wallet_topups').select('amount').eq('employee_id', employee_id).eq('status', 'completed').execute().data or [],
        )
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_topups balance: {str(e)}")
        topups = [t for t in list_fallback_records("wallet_topups", employee_id) if t.get("status") == "completed"]
    withdrawals = query_timer(
        query_stats,
        f"{label_prefix}.withdrawals",
        lambda: supabase.table('withdrawals').select('amount').eq('employee_id', employee_id).in_('status', WALLET_WITHDRAWAL_DEBIT_STATUSES).execute().data or [],
    )
    return wallet_summary_from_components(
        sum((money_decimal(e.get("amount")) for e in expenses), Decimal("0")),
        sum((money_decimal(t.get("amount")) for t in topups), Decimal("0")),
        sum((money_decimal(w.get("amount")) for w in withdrawals), Decimal("0")),
        len(expenses),
        len(topups),
        len(withdrawals),
        len(expenses) + len(topups) + len(withdrawals),
    )

def rpc_wallet_summary(employee_id: str, stats: Optional[Dict[str, Any]] = None, label_prefix: str = "wallet") -> Dict[str, Any]:
    query_timer = timed_query_counted if stats is not None else lambda _stats, label, fn: timed_query(label, fn)
    response = query_timer(
        stats or {},
        f"{label_prefix}.summary_rpc",
        lambda: supabase.rpc("get_wallet_summary", {"p_employee_id": employee_id}).execute(),
    )
    data = response.data or {}
    row = data[0] if isinstance(data, list) and data else data
    return wallet_summary_from_components(
        money_decimal(row.get("total_approved")),
        money_decimal(row.get("total_added")),
        money_decimal(row.get("total_withdrawn")),
        int(row.get("approved_expenses_count") or 0),
        int(row.get("topups_count") or 0),
        int(row.get("withdrawals_count") or 0),
        1,
    )

def compare_wallet_summary_calculations(employee_id: str) -> Dict[str, Any]:
    current_start = time.perf_counter()
    current = legacy_wallet_summary(employee_id, label_prefix="wallet.compare.current")
    current_ms = perf_ms(current_start)
    new_start = time.perf_counter()
    new = rpc_wallet_summary(employee_id, label_prefix="wallet.compare.new")
    new_ms = perf_ms(new_start)
    matches = wallet_summary_decimal_tuple(current) == wallet_summary_decimal_tuple(new)
    return {
        "matches": matches,
        "current": current,
        "new": new,
        "current_ms": current_ms,
        "new_ms": new_ms,
    }

def get_wallet_summary(employee_id: str, stats: Optional[Dict[str, Any]] = None, label_prefix: str = "wallet") -> Dict[str, Any]:
    if WALLET_COMPARE_ENABLED:
        try:
            comparison = compare_wallet_summary_calculations(employee_id)
            if PERF_LOGS_ENABLED:
                logger.info(
                    "[PERF] Wallet calculation comparison: matches=%s current_rows=%s new_rows=%s current_ms=%s new_ms=%s",
                    comparison["matches"],
                    comparison["current"].get("_rows_fetched", 0),
                    comparison["new"].get("_rows_fetched", 0),
                    comparison["current_ms"],
                    comparison["new_ms"],
                )
            if not comparison["matches"]:
                logger.warning("Wallet summary RPC mismatch for employee_id=%s; using legacy calculation", employee_id)
                return comparison["current"]
            return comparison["new"]
        except Exception as exc:
            logger.warning("Wallet summary comparison skipped: %s", exc)
    try:
        return rpc_wallet_summary(employee_id, stats, label_prefix)
    except Exception as exc:
        logger.warning("Wallet summary RPC unavailable; using legacy calculation: %s", exc)
        return legacy_wallet_summary(employee_id, stats, label_prefix)

def dashboard_wallet_summary(employee_id: str, stats: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    return wallet_summary_public(get_wallet_summary(employee_id, stats, "dashboard.wallet"))

@api_router.get("/mobile/dashboard-summary")
def get_mobile_dashboard_summary(user: Dict[str, Any] = Depends(require_user)):
    total_start = time.perf_counter()
    stats = {"db_queries": 0}
    employee_id = user.get("employee_id", "")
    if not employee_id:
        raise HTTPException(status_code=400, detail="Employee profile is required")
    assert_employee_access(employee_id, user)
    employee = get_employee_for_access(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    access = product_access_for_employee(employee)

    eligibility: Dict[str, Any]
    # The sections below are independent, so run their Supabase queries in parallel
    # instead of one after another (cuts dashboard load time roughly to the slowest section).
    def _load_eligibility():
        if access.get("early_salary", True):
            eligibility_start = time.perf_counter()
            eligibility = check_eligibility(employee_id, user)
            perf_log("Dashboard eligibility", eligibility_start)
        else:
            eligibility = {
                "eligible": False,
                "facility_disabled": True,
                "reason": "Early Salary facility is disabled by Admin for your employer",
                "monthly_salary": employee.get("monthly_salary", 0),
                "max_advance_amount": 0,
                "max_total_advance": 0,
                "total_amount_requested": 0,
            }

        return eligibility

    def _load_expenses():
        if access.get("reimbursement", True):
            expense_rows = timed_query_counted(
                stats,
                "dashboard.expenses.latest",
                lambda: supabase.table('expenses')
                .select(EXPENSE_SELECT)
                .eq('employee_id', employee_id)
                .order('submitted_at', desc=True)
                .limit(5)
                .execute()
                .data
                or [],
            )
            latest_expenses = [normalize_expense(row) for row in expense_rows]
            pending_expenses = len([row for row in latest_expenses if row.get("status") in ["pending", "pending_supervisor", "pending_employer"]])
        else:
            latest_expenses = []
            pending_expenses = 0

        return (latest_expenses, pending_expenses)

    def _load_vouchers():
        vouchers = timed_query_counted(
            stats,
            "dashboard.vouchers",
            lambda: supabase.table('vouchers')
            .select('id,employee_id,name,icon,balance,total,expiry,category,color,transactions,status,issued_at')
            .eq('employee_id', employee_id)
            .order('issued_at', desc=True)
            .limit(5)
            .execute()
            .data
            or [],
        )

        return vouchers

    def _load_cards():
        if access.get("credit_card", True):
            try:
                cards = timed_query_counted(
                    stats,
                    "dashboard.credit_cards",
                    lambda: supabase.table('credit_cards')
                    .select(CREDIT_CARD_SELECT)
                    .eq('employee_id', employee_id)
                    .order('created_at', desc=True)
                    .limit(5)
                    .execute()
                    .data
                    or [],
                )
            except Exception as e:
                logger.warning(f"Falling back to stored credit_cards read: {str(e)}")
                cards = []
            fallback_cards = list_fallback_records("credit_cards", employee_id)
            existing_ids = {card.get("id") for card in cards}
            cards.extend(card for card in fallback_cards if card.get("id") not in existing_ids)
            cards = sorted(cards, key=lambda card: card.get("created_at", ""), reverse=True)[:5]
        else:
            cards = []

        return cards

    def _load_group_health():
        group_health_enabled = False
        if employee.get("employer_id") and access.get("group_health", True):
            group_start = time.perf_counter()
            try:
                program = group_health_program(employee.get("employer_id", ""))
                group_health_enabled = bool(program.get("selected_coverage_tier"))
            finally:
                perf_log("Dashboard group health", group_start)

        return group_health_enabled

    def _load_wallet():
        wallet_start = time.perf_counter()
        wallet = dashboard_wallet_summary(employee_id, stats)
        perf_log("Dashboard wallet summary", wallet_start)
        return wallet

    with ThreadPoolExecutor(max_workers=6) as pool:
        f_eligibility = pool.submit(_load_eligibility)
        f_expenses = pool.submit(_load_expenses)
        f_vouchers = pool.submit(_load_vouchers)
        f_cards = pool.submit(_load_cards)
        f_group_health = pool.submit(_load_group_health)
        f_wallet = pool.submit(_load_wallet)
        eligibility = f_eligibility.result()
        latest_expenses, pending_expenses = f_expenses.result()
        vouchers = f_vouchers.result()
        cards = f_cards.result()
        group_health_enabled = f_group_health.result()
        wallet = f_wallet.result()

    response = {
        "success": True,
        "employee": dashboard_employee_payload(employee, stats),
        "access": {**access, "group_health": bool(employee.get("product_access", {}).get("group_health", True))},
        "wallet": wallet,
        "early_salary": eligibility,
        "counts": {
            "latest_expenses": len(latest_expenses),
            "pending_expenses": pending_expenses,
            "vouchers": len(vouchers),
            "cards": len(cards),
        },
        "latest_expenses": latest_expenses,
        "vouchers": vouchers,
        "cards": cards,
        "group_health_enabled": group_health_enabled,
    }
    if PERF_LOGS_ENABLED:
        payload_size = len(json.dumps(response, default=str))
        logger.info("[PERF] Dashboard summary payload: %s bytes db_queries=%s", payload_size, stats["db_queries"])
    perf_log("Dashboard total", total_start, f"db_queries={stats['db_queries']}")
    return response

@api_router.get("/employee/{employee_id}")
def get_employee(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    res = supabase.table('users').select(EMPLOYEE_PROFILE_SELECT).eq('employee_id', employee_id).eq('role', 'employee').limit(1).execute()
    if not res.data:
        employee = default_employee_by_id(employee_id)
        if not employee:
            raise HTTPException(status_code=404, detail="Employee not found")
    else:
        employee = res.data[0]
    employee.pop("password_hash", None)
    if employee.get("employer_id"):
        emp_res = supabase.table('users').select('id,name,email,role,company_name,company_logo_name,company_logo_type,company_logo_base64').eq('id', employee["employer_id"]).eq('role', 'employer').limit(1).execute()
        if emp_res.data:
            employer = emp_res.data[0]
            employer.pop("password_hash", None)
            merge_employer_branding(employer)
            employee["employer_name"] = employer.get("company_name") or employer.get("name", "")
            employee["company_name"] = employer.get("company_name", "")
            employee["company_logo_name"] = employer.get("employee_logo_name", "")
            employee["company_logo_type"] = employer.get("employee_logo_type", "")
            employee["company_logo_base64"] = employer.get("employee_logo_base64", "")
    merge_employee_profile(employee)
    enrich_employee_access(employee)
    return employee

def fee_range_for(settings: Dict[str, Any]) -> Dict[str, Any]:
    """What the dashboard shows as the fee, e.g. Rs. 499-999 (comes from the admin's fee settings)."""
    if settings.get("platform_fee_type") == "percentage":
        return {"type": "percentage", "percentage": float(settings.get("platform_fee_percentage") or 0)}
    fees = [float(slab.get("fee") or 0) for slab in (settings.get("fee_slabs") or []) if slab]
    return {"type": "amount", "min": min(fees) if fees else 0, "max": max(fees) if fees else 0}

@api_router.get("/early-salary/eligibility/{employee_id}")
def check_eligibility(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    """Adds the dashboard card's steps (eligibility -> KYC -> apply) and the fee range to every answer."""
    result = _check_eligibility_core(employee_id, user)
    try:
        employee = get_employee_for_access(employee_id) or {}
        employer_id = employee.get("employer_id")
        settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
        credit = credit_eligibility_state(employee_id, is_mapped=bool(employer_id))
        kyc_state = kyc_status_for(employee_id)
        rec = get_credit_record(employee_id)
        result.setdefault("fee_range", fee_range_for(settings))
        result.setdefault("is_mapped", bool(employer_id))
        result["credit_check_passed"] = bool(credit.get("passed"))
        result["credit_check_done"] = bool(credit.get("done"))
        result["credit_check_expired"] = bool(credit.get("expired"))
        result["credit_valid_until"] = credit_valid_until(rec) if rec.get("checked_at") else None
        result["recheck_days"] = get_eligibility_rules()["credit_check_valid_days"]
        result["kyc_recheck_days"] = kyc_recheck_days()
        result["kyc_status"] = kyc_state["status"]
        result["kyc_complete"] = kyc_state["complete"]
        result["kyc_missing"] = kyc_state["missing"]
        result["bank_complete"] = kyc_state["bank_complete"]
        result["bank_missing"] = kyc_state["bank_missing"]
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Eligibility extras failed for %s: %s", employee_id, exc)
    return result

def _check_eligibility_core(employee_id: str, user: Dict[str, Any]):
    assert_employee_access(employee_id, user)
    employee = get_employee_for_access(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    employer_id = employee.get("employer_id")
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    allowed_repayment_months = normalize_allowed_repayment_months(settings.get("allowed_repayment_months"))
    is_unmapped = not employer_id
    declared_salary = declared_salary_for(employee_id)
    if not product_access_for_employee(employee).get("early_salary", True):
        return {
            "eligible": False,
            "facility_disabled": True,
            "reason": "Early Salary facility is disabled by Admin for your employer",
            "monthly_salary": employee.get("monthly_salary", 0),
            "allowed_repayment_months": allowed_repayment_months,
        }
    if employee.get("is_blocked"):
        return {
            "eligible": False,
            "reason": employee.get("block_reason") or "Employee is blocked by HR and cannot apply for early salary",
            "blocked": True,
            "monthly_salary": employee.get("monthly_salary", 0),
            "allowed_repayment_months": allowed_repayment_months,
        }
    # Order: 1. KYC (PAN, Aadhaar, selfie)  2. credit check  3. bank account  4. apply
    identity = kyc_status_for(employee_id)
    if not identity["complete"]:
        return {
            "eligible": False, "kyc_required": True, "credit_check_required": True,
            "reason": "Please complete your KYC first (PAN, Aadhaar and selfie)",
            "kyc_status": identity["status"], "kyc_complete": False, "kyc_missing": identity["missing"],
            "is_mapped": not is_unmapped, "monthly_salary": employee.get("monthly_salary", 0),
            "allowed_repayment_months": allowed_repayment_months,
        }
    credit = credit_eligibility_state(employee_id, is_mapped=not is_unmapped)
    if not credit["passed"]:
        return {
            "eligible": False,
            "credit_check_required": True,
            "credit_check_done": credit["done"],
            "credit_check_expired": credit["expired"],
            "reason": credit["reason"],
            "is_mapped": not is_unmapped,
            "monthly_salary": employee.get("monthly_salary", 0),
            "allowed_repayment_months": allowed_repayment_months,
        }
    if employee.get("salary_missing") and not is_unmapped and declared_salary <= 0 and parse_money_value(employee.get("monthly_salary"), 0) <= 0:
        return salary_missing_response(employee)
    joining_date_str = employee.get("joining_date", "") or ""
    try:
        if "-" in joining_date_str:
            joining_date = datetime.fromisoformat(joining_date_str)
        elif "/" in joining_date_str:
            joining_date = datetime.strptime(joining_date_str, "%d/%m/%Y")
        else:
            joining_date = datetime.utcnow() - timedelta(days=365)
    except:
        joining_date = datetime.utcnow() - timedelta(days=365)
    tenure_years = (datetime.utcnow() - joining_date).days / 365
    if tenure_years < 0.08:
        return {"eligible": False, "reason": "Minimum 1 month employment required", "tenure_years": round(tenure_years, 2), "allowed_repayment_months": allowed_repayment_months}
    current_month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    existing_requests = supabase.table('early_salary_requests').select('advance_amount,status').eq('employee_id', employee_id).gte('request_date', current_month_start).in_('status', ['pending', 'approved', 'disbursed']).execute().data or []
    requests_this_month = len(existing_requests)
    total_amount_requested = sum(parse_money_value(r.get("advance_amount"), 0) for r in existing_requests)
    max_salary_percentage = parse_money_value(settings.get("max_salary_percentage"), 50.0)
    max_withdrawals = int(parse_money_value(settings.get("max_withdrawals_per_month"), 2))
    min_early_salary = parse_money_value(settings.get("min_early_salary_amount"), 1000)
    max_early_salary = parse_money_value(settings.get("max_early_salary_amount"), 100000)
    monthly_salary = parse_money_value(employee.get("monthly_salary"), 0)
    if monthly_salary <= 0:
        monthly_salary = declared_salary  # salary the employee entered on the eligibility check
    if is_unmapped:
        # Not linked to an employer: fixed limit (admin default Rs. 20,000, or this employee's own limit).
        max_total_advance = unmapped_limit_for(employee_id)
    else:
        max_total_advance = min(monthly_salary * (max_salary_percentage / 100), max_early_salary)
    remaining_advance_amount = max(0, max_total_advance - total_amount_requested)
    requestable_advance_amount = round_down_to_hundred(remaining_advance_amount)
    if requests_this_month >= max_withdrawals:
        return {"eligible": False, "reason": f"Maximum {max_withdrawals} early salary requests per month reached", "max_advance_amount": requestable_advance_amount, "monthly_salary": monthly_salary, "requests_this_month": requests_this_month, "max_requests_per_month": max_withdrawals, "allowed_repayment_months": allowed_repayment_months}
    if requestable_advance_amount <= 0:
        return {"eligible": False, "reason": f"You have already requested ₹{total_amount_requested:,.0f} this month", "max_advance_amount": 0, "monthly_salary": monthly_salary, "requests_this_month": requests_this_month, "max_requests_per_month": max_withdrawals}
    kyc_state = kyc_status_for(employee_id)
    return {
        "kyc_status": kyc_state["status"], "kyc_complete": kyc_state["complete"], "kyc_missing": kyc_state["missing"],
        "is_mapped": not is_unmapped, "credit_score": credit.get("credit_score"),
        "eligible": True, "max_advance_amount": requestable_advance_amount, "max_total_advance": round_down_to_hundred(max_total_advance),
        "total_amount_requested": total_amount_requested, "monthly_salary": monthly_salary,
        "bank_account": employee.get("bank_account", ""), "bank_name": employee.get("bank_name", ""),
        "max_salary_percentage": max_salary_percentage, "requests_this_month": requests_this_month,
        "max_requests_per_month": max_withdrawals, "remaining_requests": max_withdrawals - requests_this_month,
        "min_early_salary_amount": min_early_salary, "allowed_repayment_months": allowed_repayment_months
    }

@api_router.post("/early-salary/repayment-preview")
def preview_early_salary_repayment(request: EarlySalaryRepaymentPreviewRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    if not is_hundred_multiple_amount(request.advance_amount):
        raise HTTPException(status_code=400, detail="Early salary amount must be in multiples of Rs. 100 only")
    employee = assert_employee_product_enabled(request.employee_id, "early_salary", "Early Salary")
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    months = validate_repayment_month_enabled(request.repayment_months, settings)
    platform_fee = calculate_platform_fee(request.advance_amount, employee.get("employer_id"), settings) if months == 1 else 0
    processing_fee = calculate_processing_fee(request.advance_amount, settings) if months > 1 else 0
    preview = build_repayment_schedule(request.advance_amount, months, settings=settings)
    gst_amount = calculate_fee_gst(platform_fee + processing_fee, settings)
    return {
        "success": True,
        "advance_amount": request.advance_amount,
        "platform_fee": platform_fee,
        "gst_percentage": gst_percentage_for(settings),
        "gst_amount": gst_amount,
        "total_charges": round(platform_fee + processing_fee + gst_amount, 2),
        "fee_type": settings.get("platform_fee_type", "amount"),
        "platform_fee_percentage": settings.get("platform_fee_percentage", 0),
        "processing_fee": processing_fee,
        "processing_fee_type": settings.get("processing_fee_type", "amount"),
        "processing_fee_amount": settings.get("processing_fee_amount", 0),
        "processing_fee_percentage": settings.get("processing_fee_percentage", 0),
        "disbursed_amount": round(request.advance_amount - platform_fee - processing_fee - gst_amount, 2),
        **preview,
    }

@api_router.post("/early-salary/request")
def request_early_salary(request: EarlySalaryRequestCreate, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    if not is_hundred_multiple_amount(request.advance_amount):
        raise HTTPException(status_code=400, detail="Early salary amount must be in multiples of Rs. 100 only")
    eligibility = check_eligibility(request.employee_id, user)
    if eligibility.get("eligible") and not eligibility.get("kyc_complete", True):
        raise HTTPException(status_code=400, detail="Please complete your KYC (PAN, Aadhaar and selfie) before applying.")
    if eligibility.get("eligible") and not eligibility.get("bank_complete", True):
        raise HTTPException(status_code=400, detail="Please add and verify your bank account (with passbook or cheque photo) before applying.")
    if eligibility.get("facility_disabled"):
        raise HTTPException(status_code=403, detail=eligibility["reason"])
    if not eligibility["eligible"]:
        raise HTTPException(status_code=400, detail=eligibility["reason"])
    if request.advance_amount > eligibility["max_advance_amount"]:
        raise HTTPException(status_code=400, detail=f"Advance amount exceeds maximum allowed (₹{eligibility['max_advance_amount']})")
    employee = assert_employee_product_enabled(request.employee_id, "early_salary", "Early Salary")
    min_early_salary = float(eligibility.get("min_early_salary_amount") or 1000)
    if request.advance_amount < min_early_salary:
        raise HTTPException(status_code=400, detail=f"Minimum advance amount is Rs. {min_early_salary:,.0f}")
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    months = validate_repayment_month_enabled(request.repayment_months, settings)
    repayment = build_repayment_schedule(request.advance_amount, months, settings=settings)
    platform_fee = calculate_platform_fee(request.advance_amount, employee.get("employer_id"), settings) if months == 1 else 0
    processing_fee = calculate_processing_fee(request.advance_amount, settings) if months > 1 else 0
    gst_amount = calculate_fee_gst(platform_fee + processing_fee, settings)
    disbursed_amount = round(request.advance_amount - platform_fee - processing_fee - gst_amount, 2)
    early_salary = {
        "id": str(uuid.uuid4()), "employee_id": request.employee_id,
        "request_date": now_iso(), "advance_amount": request.advance_amount,
        "platform_fee": platform_fee, "disbursed_amount": disbursed_amount,
        "gst_percentage": gst_percentage_for(settings), "gst_amount": gst_amount,
        "fee_type": settings.get("platform_fee_type", "amount"),
        "platform_fee_percentage": settings.get("platform_fee_percentage", 0),
        "processing_fee": processing_fee,
        "processing_fee_type": settings.get("processing_fee_type", "amount"),
        "processing_fee_amount": settings.get("processing_fee_amount", 0),
        "processing_fee_percentage": settings.get("processing_fee_percentage", 0),
        "annual_roi_percentage": repayment["annual_roi_percentage"],
        "monthly_roi_percentage": repayment["monthly_roi_percentage"],
        "interest_amount": repayment["interest_amount"],
        "total_repayment_amount": repayment["total_repayment_amount"],
        "repayment_months": repayment["repayment_months"], "repayment_total_amount": repayment["repayment_total_amount"],
        "installment_amount": repayment["installment_amount"], "repayment_status": "pending",
        "repayment_start_date": repayment["repayment_start_date"], "repayment_end_date": repayment["repayment_end_date"],
        "status": "pending", "transfer_status": "pending", "repayment_date": repayment["repayment_end_date"], "repaid": False,
    }
    _, removed_columns = insert_early_salary_compatible(early_salary)
    save_salary_pricing_fallback(early_salary)
    early_salary["schedule"] = create_repayment_schedule_rows(early_salary, employee.get("employer_id", ""))
    notify_employee_safe(
        request.employee_id,
        title="Early Salary Application Submitted",
        body=f"Your early salary request of Rs. {request.advance_amount:,.0f} has been submitted and is awaiting employer approval.",
        category="early_salary",
        deep_link="/early-salary-history",
        priority="normal",
        icon="cash-clock",
        data={"request_id": early_salary["id"], "status": "pending"},
        dedupe_key=f"early_salary:{early_salary['id']}:submitted",
    )
    return {"success": True, "message": "Early salary request submitted successfully! Awaiting employer approval.", "request": early_salary}

@api_router.post("/early-salary/{request_id}/cancel")
def cancel_early_salary_request(request_id: str, user: Dict[str, Any] = Depends(require_user)):
    """The employee cancels their own request. Allowed only while it is still waiting for approval."""
    rows = supabase.table('early_salary_requests').select('id,employee_id,status,advance_amount').eq('id', request_id).limit(1).execute().data or []
    if not rows:
        raise HTTPException(status_code=404, detail="Request not found")
    row = rows[0]
    assert_employee_access(row.get("employee_id", ""), user)
    if user.get("role") not in ("employee", "customer", "admin"):
        raise HTTPException(status_code=403, detail="Only the employee can cancel their request")
    if row.get("status") != "pending":
        raise HTTPException(status_code=400, detail="This request is already approved, so it can't be cancelled now.")
    supabase.table('early_salary_requests').update({"status": "cancelled", "repayment_status": "cancelled", "transfer_status": "cancelled"}).eq('id', request_id).eq('status', 'pending').execute()
    try:
        supabase.table('early_salary_repayment_schedule').update({"status": "cancelled"}).eq('request_id', request_id).execute()
    except Exception as exc:
        logger.warning("Could not cancel repayment schedule for %s: %s", request_id, exc)
    notify_employee_safe(
        row.get("employee_id", ""),
        title="Early Salary Request Cancelled",
        body=f"You cancelled your early salary request of Rs. {parse_money_value(row.get('advance_amount'), 0):,.0f}.",
        category="early_salary",
        deep_link="/early-salary-history",
        priority="normal",
        icon="cash-remove",
        data={"request_id": request_id, "status": "cancelled"},
        dedupe_key=f"early_salary:{request_id}:cancelled",
    )
    return {"success": True, "message": "Your request has been cancelled"}

@api_router.post("/early-salary/initiate-transfer/{request_id}")
def initiate_transfer(request_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    res = supabase.table('early_salary_requests').select('*').eq('id', request_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Request not found")
    request_row = res.data[0]
    employee = get_employee_for_access(request_row.get("employee_id", ""))
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_employer_access(employee.get("employer_id", ""), user)
    update = {"transfer_status": "initiated", "status": "disbursed", "disbursed_at": now_iso()}
    supabase.table('early_salary_requests').update(update).eq('id', request_id).execute()
    try:
        create_early_salary_advice({**request_row, **update})
    except Exception as exc:
        logger.warning("Early salary advice generation failed for %s: %s", request_id, exc)
    notify_employee_safe(
        request_row.get("employee_id", ""),
        title="Salary Transfer Initiated",
        body=f"Your early salary transfer of Rs. {float(request_row.get('disbursed_amount') or request_row.get('advance_amount') or 0):,.0f} has been initiated.",
        category="early_salary",
        deep_link="/early-salary-history",
        priority="high",
        icon="bank-transfer",
        data={"request_id": request_id, "status": "disbursed"},
        dedupe_key=f"early_salary:{request_id}:transfer_initiated",
    )
    return {"message": "Transfer initiated successfully", "request_id": request_id}

@api_router.get("/early-salary/history/{employee_id}")
def get_early_salary_history(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    query = supabase.table('early_salary_requests').select(EARLY_SALARY_SELECT).eq('employee_id', employee_id).order('request_date', desc=True)
    requests = apply_pagination(query, page, limit).execute().data or []
    normalized = enrich_salary_requests(requests)
    return {"success": True, "history": normalized, "pagination": pagination_meta(page, limit, len(normalized))}

@api_router.get("/admin/early-salary")
def admin_get_all_salary_requests(user: Dict[str, Any] = Depends(require_admin)):
    requests = supabase.table('early_salary_requests').select('*').order('request_date', desc=True).execute().data or []
    return {"success": True, "requests": enrich_salary_requests(requests)}

@api_router.get("/admin/vouchers")
def admin_get_all_vouchers(user: Dict[str, Any] = Depends(require_admin)):
    vouchers = supabase.table('vouchers').select('*').execute().data or []
    return {"success": True, "vouchers": vouchers}

@api_router.get("/vouchers/{employee_id}")
def get_vouchers(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    query = supabase.table('vouchers').select(VOUCHER_SELECT).eq('employee_id', employee_id).order('issued_at', desc=True)
    vouchers = apply_pagination(query, page, limit).execute().data or []
    return {"success": True, "vouchers": vouchers, "pagination": pagination_meta(page, limit, len(vouchers))}

@api_router.get("/voucher/{voucher_id}")
def get_voucher(voucher_id: str, user_token: Dict[str, Any] = Depends(require_user)):
    res = supabase.table('vouchers').select(VOUCHER_SELECT).eq('id', voucher_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Voucher not found")
    assert_employee_access(res.data[0].get("employee_id", ""), user_token)
    return res.data[0]

@api_router.get("/transactions/{employee_id}")
def get_transactions(
    employee_id: str,
    category: Optional[str] = None,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    query = supabase.table('transactions').select('id,employee_id,merchant,amount,date,type,icon').eq('employee_id', employee_id)
    if category:
        query = query.eq('type', category)
    return apply_pagination(query.order('date', desc=True), page, limit).execute().data or []

@api_router.post("/expenses/submit")
def submit_expense(request: ExpenseRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    employee = assert_employee_product_enabled(request.employee_id, "reimbursement", "Reimbursement")
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    enabled_categories = settings.get("enabled_expense_categories", DEFAULT_PLATFORM_SETTINGS["enabled_expense_categories"])
    if request.category not in enabled_categories and request.category not in ["travel", "conveyance"]:
        raise HTTPException(status_code=400, detail="Expense category is not enabled")
    receipt_limit = float(settings.get("reimbursement_receipt_required_amount", 1000) or 1000)
    has_receipt = bool(request.receipt.get("name") or request.receipt.get("uri") or request.receipt.get("url"))
    if request.amount > receipt_limit and not has_receipt:
        raise HTTPException(status_code=400, detail=f"Receipt is required for reimbursements above ₹{receipt_limit:,.0f}")
    supervisor_id = employee.get("supervisor_id", "")
    supervisor_name = employee.get("supervisor_name", "")
    supervisor_role = employee.get("supervisor_role", "")
    if not supervisor_id:
        if employee_is_org_supervisor(employee.get("employer_id", ""), employee.get("employee_id", "")):
            supervisor_role = "self_head"
        else:
            raise HTTPException(status_code=400, detail="Your department/team supervisor mapping is not configured. Please ask HR to map your department or team before submitting claims.")
    branch_location = employee.get("branch_location", "")
    details = dict(request.details or {})
    details.update({
        "branch_location": branch_location,
        "department_id": employee.get("department_id", ""),
        "department_name": employee.get("department", ""),
        "team_id": employee.get("team_id", ""),
        "team_name": employee.get("team_name", ""),
        "supervisor_id": supervisor_id,
        "supervisor_name": supervisor_name,
        "supervisor_role": supervisor_role or ("team_leader" if employee.get("team_id") else "department_head"),
        "employee_name": employee.get("name", ""),
        "employee_email": employee.get("email", ""),
        "employee_mobile": employee.get("mobile", ""),
        "supervisor_status": "pending" if supervisor_id else "not_required",
        "supervisor_remarks": "",
        "supervisor_reviewed_at": "",
    })
    initial_status = "pending_supervisor" if supervisor_id else "pending_employer"
    claim_number = f"EXP-{datetime.utcnow().strftime('%Y%m%d')}-{str(uuid.uuid4())[:6].upper()}"
    expense = {
        "id": str(uuid.uuid4()), "employee_id": request.employee_id, "claim_number": claim_number,
        "category": request.category, "amount": request.amount, "description": request.description,
        "details": details, "receipt": request.receipt, "expense_date": request.expense_date,
        "status": initial_status, "submitted_at": now_iso(), "reviewed_at": "",
        "approver_remarks": "", "payout_status": "not_credited", "credited_to_wallet_at": "",
    }
    try:
        supabase.table('expenses').insert(expense).execute()
    except Exception as e:
        logger.warning(f"Extended expense insert failed, retrying legacy insert: {str(e)}")
        legacy_expense = {
            "id": expense["id"], "employee_id": request.employee_id, "category": request.category,
            "amount": request.amount, "description": request.description, "status": initial_status, "submitted_at": expense["submitted_at"],
        }
        supabase.table('expenses').insert(legacy_expense).execute()
    return {"success": True, "message": "Expense submitted successfully! Your request is pending approval.", "expense": expense}

@api_router.get("/expenses/{employee_id}")
def get_expenses(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    query = supabase.table('expenses').select(EXPENSE_SELECT).eq('employee_id', employee_id).order('submitted_at', desc=True)
    expenses = apply_pagination(query, page, limit).execute().data or []
    normalized = attach_generated_documents_bulk([normalize_expense(e) for e in expenses], "expense")
    return {"success": True, "expenses": normalized, "pagination": pagination_meta(page, limit, len(normalized))}

@api_router.get("/wallet/balance/{employee_id}")
def get_wallet_balance(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    total_start = time.perf_counter()
    stats = {"db_queries": 0}
    assert_employee_access(employee_id, user)
    raw_summary = get_wallet_summary(employee_id, stats, "wallet.balance")
    summary = wallet_summary_public(raw_summary)
    response = {"success": True, **summary}
    if PERF_LOGS_ENABLED:
        payload_size = len(json.dumps(response, default=str))
        logger.info(
            "[PERF] Wallet balance payload: %s bytes db_queries=%s rows_fetched=%s",
            payload_size,
            stats["db_queries"],
            raw_summary.get("_rows_fetched", 0),
        )
    perf_log("Wallet balance total", total_start, f"db_queries={stats['db_queries']}")
    return response

# Top-ups are marked "completed" with NO real payment, and completed top-ups count
# toward the withdrawable balance. Keep this OFF in production until a payment
# gateway confirms the money. Set ALLOW_UNPAID_WALLET_TOPUP=true only for demos.
def unpaid_wallet_topup_allowed() -> bool:
    return os.environ.get("ALLOW_UNPAID_WALLET_TOPUP", "").strip().lower() in {"1", "true", "yes"}

@api_router.post("/wallet/add-fund")
def add_wallet_fund(request: WalletTopupRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    if not unpaid_wallet_topup_allowed():
        raise HTTPException(
            status_code=503,
            detail="Adding funds is not available yet. It will be enabled once online payments are connected.",
        )
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    emp_res = supabase.table('users').select('name').eq('employee_id', request.employee_id).execute()
    if not emp_res.data and request.employee_id != DEFAULT_STAFF_EMPLOYEE_ID:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee_name = (emp_res.data[0].get("name") if emp_res.data else default_staff_user().get("name")) or "Employee"
    topup = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "employee_name": employee_name,
        "amount": request.amount,
        "payment_method": request.payment_method,
        "status": "completed",
        "note": request.note,
        "created_at": now_iso(),
    }
    save_to_table_or_memory("wallet_topups", topup, WALLET_TOPUPS_MEMORY)
    return {"success": True, "message": "Funds added to wallet successfully", "topup": topup}

@api_router.get("/wallet/topups/{employee_id}")
def get_wallet_topups(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    try:
        query = supabase.table('wallet_topups').select(WALLET_TOPUP_SELECT).eq('employee_id', employee_id).order('created_at', desc=True)
        topups = apply_pagination(query, page, limit).execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_topups history: {str(e)}")
        topups = list_fallback_records("wallet_topups", employee_id)
        if not topups:
            topups = [t for t in WALLET_TOPUPS_MEMORY.values() if t.get("employee_id") == employee_id]
        topups.sort(key=lambda t: t.get("created_at", ""), reverse=True)
        topups = paginate_rows(topups, page, limit)
    return {"success": True, "topups": topups, "pagination": pagination_meta(page, limit, len(topups))}

@api_router.get("/wallet/goal/{employee_id}")
def get_wallet_goal(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    try:
        res = supabase.table('wallet_goals').select('*').eq('employee_id', employee_id).order('updated_at', desc=True).limit(1).execute()
        goal = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_goals read: {str(e)}")
        employee_goals = list_fallback_records("wallet_goals", employee_id)
        if not employee_goals:
            employee_goals = [g for g in WALLET_GOALS_MEMORY.values() if g.get("employee_id") == employee_id]
            employee_goals.sort(key=lambda g: g.get("updated_at", ""), reverse=True)
        goal = employee_goals[0] if employee_goals else None
    return {"success": True, "goal": goal}

@api_router.post("/wallet/goal")
def save_wallet_goal(request: WalletGoalRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    if len(request.title.strip()) < 2:
        raise HTTPException(status_code=400, detail="Goal name must be at least 2 characters")
    if request.target_amount <= 0:
        raise HTTPException(status_code=400, detail="Target amount must be greater than 0")

    existing = None
    try:
        res = supabase.table('wallet_goals').select('*').eq('employee_id', request.employee_id).order('updated_at', desc=True).limit(1).execute()
        existing = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_goals lookup: {str(e)}")
        existing = next(iter(list_fallback_records("wallet_goals", request.employee_id)), None)
        if not existing:
            existing = next((g for g in WALLET_GOALS_MEMORY.values() if g.get("employee_id") == request.employee_id), None)

    goal = {
        "id": existing.get("id") if existing else str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "title": request.title.strip(),
        "target_amount": request.target_amount,
        "saved_amount": existing.get("saved_amount", 0) if existing else 0,
        "target_date": request.target_date,
        "status": "active",
        "created_at": existing.get("created_at") if existing else now_iso(),
        "updated_at": now_iso(),
    }
    try:
        supabase.table('wallet_goals').upsert(goal).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for wallet_goals: {str(e)}")
        save_fallback_record("wallet_goals", goal)
    return {"success": True, "message": "Goal saved successfully", "goal": goal}

@api_router.post("/wallet/goal/contribute")
def contribute_wallet_goal(request: WalletGoalContributionRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Contribution amount must be greater than 0")

    goal = None
    try:
        res = supabase.table('wallet_goals').select('*').eq('employee_id', request.employee_id).eq('status', 'active').order('updated_at', desc=True).limit(1).execute()
        goal = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_goals contribution lookup: {str(e)}")
        goal = next((g for g in list_fallback_records("wallet_goals", request.employee_id) if g.get("status") == "active"), None)
        if not goal:
            goal = next((g for g in WALLET_GOALS_MEMORY.values() if g.get("employee_id") == request.employee_id and g.get("status") == "active"), None)

    if not goal:
        raise HTTPException(status_code=404, detail="No active goal found")

    saved_amount = float(goal.get("saved_amount") or 0) + request.amount
    target_amount = float(goal.get("target_amount") or 0)
    update = {
        "saved_amount": saved_amount,
        "status": "completed" if target_amount and saved_amount >= target_amount else "active",
        "updated_at": now_iso(),
    }
    try:
        supabase.table('wallet_goals').update(update).eq('id', goal["id"]).execute()
        goal.update(update)
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for wallet_goals update: {str(e)}")
        goal.update(update)
        save_fallback_record("wallet_goals", goal)
    return {"success": True, "message": "Goal progress updated", "goal": goal}

@api_router.get("/wallet/networth/{employee_id}")
def get_networth_snapshot(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    try:
        res = supabase.table('networth_snapshots').select('*').eq('employee_id', employee_id).order('updated_at', desc=True).limit(1).execute()
        snapshot = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored networth_snapshots read: {str(e)}")
        snapshots = list_fallback_records("networth_snapshots", employee_id)
        if not snapshots:
            snapshots = [n for n in NETWORTH_MEMORY.values() if n.get("employee_id") == employee_id]
            snapshots.sort(key=lambda n: n.get("updated_at", ""), reverse=True)
        snapshot = snapshots[0] if snapshots else None
    return {"success": True, "snapshot": snapshot}

@api_router.post("/wallet/networth")
def save_networth_snapshot(request: NetWorthRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    asset_values = [
        request.cash,
        request.bank_balance,
        request.investments,
        request.property_value,
        request.other_assets,
    ]
    liability_values = [
        request.credit_card_debt,
        request.loans,
        request.other_liabilities,
    ]
    if any(value < 0 for value in asset_values + liability_values):
        raise HTTPException(status_code=400, detail="Amounts cannot be negative")

    existing = None
    try:
        res = supabase.table('networth_snapshots').select('*').eq('employee_id', request.employee_id).order('updated_at', desc=True).limit(1).execute()
        existing = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored networth_snapshots lookup: {str(e)}")
        existing = next(iter(list_fallback_records("networth_snapshots", request.employee_id)), None)
        if not existing:
            existing = next((n for n in NETWORTH_MEMORY.values() if n.get("employee_id") == request.employee_id), None)

    total_assets = sum(asset_values)
    total_liabilities = sum(liability_values)
    snapshot = {
        "id": existing.get("id") if existing else str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "cash": request.cash,
        "bank_balance": request.bank_balance,
        "investments": request.investments,
        "property_value": request.property_value,
        "other_assets": request.other_assets,
        "credit_card_debt": request.credit_card_debt,
        "loans": request.loans,
        "other_liabilities": request.other_liabilities,
        "total_assets": total_assets,
        "total_liabilities": total_liabilities,
        "net_worth": total_assets - total_liabilities,
        "created_at": existing.get("created_at") if existing else now_iso(),
        "updated_at": now_iso(),
    }
    try:
        supabase.table('networth_snapshots').upsert(snapshot).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for networth_snapshots: {str(e)}")
        save_fallback_record("networth_snapshots", snapshot)
    return {"success": True, "message": "Net worth saved successfully", "snapshot": snapshot}

@api_router.get("/credit-cards/{employee_id}")
def list_credit_cards(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    assert_employee_product_enabled(employee_id, "credit_card", "Credit Card")
    try:
        query = supabase.table('credit_cards').select(CREDIT_CARD_SELECT).eq('employee_id', employee_id).order('created_at', desc=True)
        res = apply_pagination(query, page, limit).execute()
        cards = res.data or []
    except Exception as e:
        logger.warning(f"Falling back to stored credit_cards read: {str(e)}")
        cards = []
    fallback_cards = list_fallback_records("credit_cards", employee_id)
    existing_ids = {card.get("id") for card in cards}
    cards.extend(card for card in fallback_cards if card.get("id") not in existing_ids)
    if not cards:
        cards = [card for card in CREDIT_CARDS_MEMORY.values() if card.get('employee_id') == employee_id]
    cards.sort(key=lambda card: card.get("created_at", ""), reverse=True)
    cards = paginate_rows(cards, page, limit)
    return {"success": True, "cards": cards, "pagination": pagination_meta(page, limit, len(cards))}

@api_router.post("/credit-cards")
def create_credit_card(request: CreditCardRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    assert_employee_product_enabled(request.employee_id, "credit_card", "Credit Card")
    record = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "cardholder_name": request.cardholder_name,
        "bank_name": request.bank_name,
        "brand": request.brand,
        "last4": request.last4,
        "expiry": request.expiry,
        "due_date": request.due_date,
        "nickname": request.nickname,
        "reminder_enabled": request.reminder_enabled,
        "reminder_days_before": request.reminder_days_before,
        "amount_due": request.amount_due,
        "created_at": now_iso(),
    }
    try:
        supabase.table('credit_cards').insert(record).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for credit_cards: {str(e)}")
        save_fallback_record("credit_cards", record)
    return {"success": True, "card": record}

@api_router.get("/credit-card-payments/{employee_id}")
def list_credit_card_payments(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    assert_employee_product_enabled(employee_id, "credit_card", "Credit Card")
    try:
        query = supabase.table('credit_card_payments').select(CREDIT_CARD_PAYMENT_SELECT).eq('employee_id', employee_id).order('created_at', desc=True)
        res = apply_pagination(query, page, limit).execute()
        payments = res.data or []
    except Exception as e:
        logger.warning(f"Falling back to stored credit_card_payments read: {str(e)}")
        payments = list_fallback_records("credit_card_payments", employee_id)
        if not payments:
            payments = [payment for payment in CREDIT_CARD_PAYMENTS_MEMORY.values() if payment.get('employee_id') == employee_id]
        payments.sort(key=lambda payment: payment.get("created_at", ""), reverse=True)
        payments = paginate_rows(payments, page, limit)
    return {"success": True, "payments": payments, "pagination": pagination_meta(page, limit, len(payments))}

@api_router.post("/credit-card-payments")
def create_credit_card_payment(request: CreditCardPaymentRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    assert_employee_product_enabled(request.employee_id, "credit_card", "Credit Card")
    card = None
    try:
        card_rows = supabase.table('credit_cards').select('*').eq('id', request.card_id).limit(1).execute().data or []
        card = card_rows[0] if card_rows else None
    except Exception as e:
        logger.warning(f"Falling back to stored credit card ownership check: {str(e)}")
    if not card:
        card = get_fallback_record("credit_cards", request.card_id) or CREDIT_CARDS_MEMORY.get(request.card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Credit card not found")
    assert_same_employee_record(card, request.employee_id, "Credit card does not belong to this employee")
    record = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "card_id": request.card_id,
        "amount": request.amount,
        "paid_at": request.paid_at,
        "status": request.status,
        "note": request.note,
        "created_at": now_iso(),
    }
    try:
        supabase.table('credit_card_payments').insert(record).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for credit_card_payments: {str(e)}")
        save_fallback_record("credit_card_payments", record)
    return {"success": True, "payment": record}

def get_employee_salary(employee_id: str) -> float:
    try:
        res = supabase.table('users').select('monthly_salary').eq('employee_id', employee_id).execute()
        if res.data:
            return parse_money_value(res.data[0].get("monthly_salary"), 0)
    except Exception as e:
        logger.warning(f"Unable to read employee salary: {str(e)}")
    default_employee = default_employee_by_id(employee_id)
    return parse_money_value(default_employee.get("monthly_salary") if default_employee else 0, 0)

def build_insurance_recommendations(monthly_salary: float) -> List[Dict[str, Any]]:
    salary = max(monthly_salary, 0)
    return [
        {
            "category": "health",
            "title": "Health Insurance",
            "recommended_cover": max(500000, salary * 12),
            "reason": "At least one year of income or Rs. 5,00,000 medical cover",
        },
        {
            "category": "life",
            "title": "Life Insurance",
            "recommended_cover": max(1000000, salary * 120),
            "reason": "About ten years of income protection for family",
        },
        {
            "category": "personal_accident",
            "title": "Personal Accident Cover",
            "recommended_cover": max(100000, salary * 6),
            "reason": "A practical accidental death and disability cover estimate",
        },
    ]

GROUP_HEALTH_TIERS = {
    "employee_only": {"label": "Employee only", "relations": []},
    "employee_spouse_children": {"label": "Employee + spouse + children", "relations": ["spouse", "child"]},
    "employee_spouse_children_parents": {"label": "Employee + spouse + children + parents", "relations": ["spouse", "child", "parent"]},
}

GROUP_HEALTH_TABLES = {
    "programs": "group_health_programs",
    "family": "group_health_family_members",
    "quotes": "group_health_quotes",
    "policies": "group_health_policy_documents",
    "cards": "group_health_cards",
}

def group_program_id(employer_id: str) -> str:
    return f"group_health_program_{employer_id}"

def allowed_group_health_relations(coverage_tier: str) -> List[str]:
    return GROUP_HEALTH_TIERS.get(coverage_tier, {"relations": []}).get("relations", [])

def group_health_table_rows(table_name: str, employer_id: str = "", employee_id: str = "") -> List[Dict[str, Any]]:
    try:
        query = supabase.table(table_name).select("*")
        if employer_id:
            query = query.eq("employer_id", employer_id)
        if employee_id:
            query = query.eq("employee_id", employee_id)
        rows = query.execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored {table_name} read: {str(e)}")
        rows = list_fallback_records_by_type(table_name)
        if employer_id:
            rows = [row for row in rows if row.get("employer_id") == employer_id]
        if employee_id:
            rows = [row for row in rows if row.get("employee_id") == employee_id]
    rows.sort(key=lambda row: row.get("updated_at") or row.get("created_at") or "", reverse=True)
    return rows

def group_health_get_record(table_name: str, record_id: str) -> Optional[Dict[str, Any]]:
    try:
        rows = supabase.table(table_name).select("*").eq("id", record_id).limit(1).execute().data or []
        if rows:
            fallback = get_fallback_record(table_name, record_id) or {}
            return {**rows[0], **fallback}
    except Exception as e:
        logger.warning(f"Falling back to stored {table_name} record read: {str(e)}")
    return get_fallback_record(table_name, record_id)

def group_health_save_record(table_name: str, row: Dict[str, Any], update: bool = False) -> Dict[str, Any]:
    row["updated_at"] = now_iso()
    try:
        if update:
            supabase.table(table_name).upsert(row).execute()
        else:
            supabase.table(table_name).insert(row).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for {table_name}: {str(e)}")
        existing = get_fallback_record(table_name, row["id"]) or {}
        save_fallback_record(table_name, {**existing, **row})
    return row

def group_health_program(employer_id: str, create: bool = False, status: str = "not_started") -> Dict[str, Any]:
    program_id = group_program_id(employer_id)
    program = group_health_get_record(GROUP_HEALTH_TABLES["programs"], program_id)
    if not program and create:
        program = {
            "id": program_id,
            "employer_id": employer_id,
            "status": status,
            "selected_coverage_tier": "",
            "department_sum_assured": {},
            "enrollment_locked": False,
            "approved_quote_id": "",
            "approval_status": "",
            "created_at": now_iso(),
            "updated_at": now_iso(),
        }
        group_health_save_record(GROUP_HEALTH_TABLES["programs"], program)
    return program or {
        "id": program_id,
        "employer_id": employer_id,
        "status": "not_started",
        "selected_coverage_tier": "",
        "department_sum_assured": {},
        "enrollment_locked": False,
        "approved_quote_id": "",
        "approval_status": "",
    }

def save_group_health_program(program: Dict[str, Any]) -> Dict[str, Any]:
    return group_health_save_record(GROUP_HEALTH_TABLES["programs"], program, update=True)

def employer_by_id(employer_id: str) -> Dict[str, Any]:
    try:
        rows = supabase.table("users").select("*").eq("id", employer_id).eq("role", "employer").limit(1).execute().data or []
        if rows:
            employer = rows[0]
            employer.pop("password_hash", None)
            merge_employer_branding(employer)
            return employer
    except Exception as e:
        logger.warning(f"Unable to read employer {employer_id}: {str(e)}")
    return {"id": employer_id, "name": employer_id, "company_name": ""}

def employees_for_employer_map(employer_id: str) -> Dict[str, Dict[str, Any]]:
    rows = get_employer_employee_rows(employer_id, "*") if employer_id else []
    result = {}
    for row in rows:
        row.pop("password_hash", None)
        merge_employee_profile(row)
        result[row.get("employee_id")] = row
    return result

def group_health_quotes(employer_id: str) -> List[Dict[str, Any]]:
    rows = group_health_table_rows(GROUP_HEALTH_TABLES["quotes"], employer_id=employer_id)
    return [{k: v for k, v in row.items() if k != "document_base64"} for row in rows]

def group_health_family(employer_id: str = "", employee_id: str = "") -> List[Dict[str, Any]]:
    return group_health_table_rows(GROUP_HEALTH_TABLES["family"], employer_id=employer_id, employee_id=employee_id)

def group_health_policy(employer_id: str) -> Optional[Dict[str, Any]]:
    rows = group_health_table_rows(GROUP_HEALTH_TABLES["policies"], employer_id=employer_id)
    return ({k: v for k, v in rows[0].items() if k != "document_base64"} if rows else None)

def group_health_card(employee_id: str) -> Optional[Dict[str, Any]]:
    rows = group_health_table_rows(GROUP_HEALTH_TABLES["cards"], employee_id=employee_id)
    return ({k: v for k, v in rows[0].items() if k != "document_base64"} if rows else None)

def group_health_facility_enabled(employer_id: str) -> bool:
    if not employer_id:
        return False
    return bool(get_employer_settings(employer_id).get("group_health_enabled", True))

def assert_group_health_facility_enabled(employer_id: str) -> None:
    if not group_health_facility_enabled(employer_id):
        raise HTTPException(status_code=403, detail="Group Health Insurance is disabled by Admin for this employer")

def normalize_department_sum_assured(value: Any) -> Dict[str, float]:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except Exception:
            value = {}
    if not isinstance(value, dict):
        return {}
    result: Dict[str, float] = {}
    for department, amount in value.items():
        try:
            result[str(department or "General")] = float(amount or 0)
        except Exception:
            result[str(department or "General")] = 0
    return result

def group_health_census(employer_id: str) -> List[Dict[str, Any]]:
    employee_map = employees_for_employer_map(employer_id)
    program = group_health_program(employer_id)
    department_sum_assured = normalize_department_sum_assured(program.get("department_sum_assured"))
    family_rows = group_health_family(employer_id=employer_id)
    by_employee: Dict[str, List[Dict[str, Any]]] = {}
    for member in family_rows:
        by_employee.setdefault(member.get("employee_id", ""), []).append(member)
    census = []
    for employee_id, employee in employee_map.items():
        department = employee.get("department", "") or "General"
        employee_sum_assured = department_sum_assured.get(department)
        if employee_sum_assured in [None, ""]:
            employee_sum_assured = department_sum_assured.get(department.lower(), 0)
        census.append({
            "employee_id": employee_id,
            "employee_name": employee.get("name", ""),
            "employee_dob": employee.get("dob") or employee.get("date_of_birth") or employee.get("birth_date") or "",
            "email": employee.get("email", ""),
            "department": department,
            "designation": employee.get("designation", ""),
            "sum_assured": employee_sum_assured or 0,
            "family_members": by_employee.get(employee_id, []),
        })
    return census

def group_health_program_payload(employer_id: str) -> Dict[str, Any]:
    program = group_health_program(employer_id)
    employer = employer_by_id(employer_id)
    facility_enabled = group_health_facility_enabled(employer_id) if employer_id else False
    return {
        "program": program,
        "employer": employer,
        "facility_enabled": facility_enabled,
        "coverage_options": GROUP_HEALTH_TIERS,
        "allowed_relations": allowed_group_health_relations(program.get("selected_coverage_tier", "")),
        "quotes": group_health_quotes(employer_id),
        "policy_document": group_health_policy(employer_id),
        "census": group_health_census(employer_id) if employer_id else [],
    }

def group_health_census_csv(employer_id: str) -> str:
    columns = ["Employee ID", "Employee Name", "Employee DOB", "Employee Email", "Department", "Designation", "Sum Assured", "Member Name", "Member DOB", "Relation"]

    def cell(value: Any) -> str:
        text = str(value or "")
        return '"' + text.replace('"', '""') + '"'

    lines = [",".join(cell(col) for col in columns)]
    for row in group_health_census(employer_id):
        members = row.get("family_members") or [{}]
        for member in members:
            lines.append(",".join(cell(value) for value in [
                row.get("employee_id", ""),
                row.get("employee_name", ""),
                row.get("employee_dob", ""),
                row.get("email", ""),
                row.get("department", ""),
                row.get("designation", ""),
                row.get("sum_assured", ""),
                member.get("name", ""),
                member.get("dob", ""),
                member.get("relation", ""),
            ]))
    return "\ufeff" + "\n".join(lines)

def stream_group_health_file(table_name: str, record_id: str, file_prefix: str):
    record = group_health_get_record(table_name, record_id)
    if not record:
        raise HTTPException(status_code=404, detail="File not found")
    try:
        file_bytes = base64.b64decode(record.get("document_base64") or "")
    except Exception:
        raise HTTPException(status_code=400, detail="File is not readable")
    filename = record.get("document_name") or f"{file_prefix}.pdf"
    return StreamingResponse(
        BytesIO(file_bytes),
        media_type=record.get("document_type") or "application/octet-stream",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )

@api_router.get("/admin/group-health")
def admin_list_group_health(employer_id: Optional[str] = None, user: Dict[str, Any] = Depends(require_admin)):
    employer_rows = get_all_employers().get("employers", []) if not employer_id else []
    employer_ids = [employer_id] if employer_id else [emp.get("id") for emp in employer_rows]
    programs = []
    for eid in [eid for eid in employer_ids if eid]:
        payload = group_health_program_payload(eid)
        programs.append({
            **payload,
            "employee_count": len(payload.get("census", [])),
            "family_member_count": sum(len(row.get("family_members", [])) for row in payload.get("census", [])),
        })
    return {"success": True, "programs": programs}

@api_router.post("/admin/group-health/{employer_id}/enable")
def admin_enable_group_health(employer_id: str, user: Dict[str, Any] = Depends(require_admin)):
    program = group_health_program(employer_id, create=True, status="enabled")
    program["status"] = "enabled"
    return {"success": True, "message": "Group health enabled", **group_health_program_payload(employer_id)}

@api_router.post("/admin/group-health/{employer_id}/quotes")
def admin_upload_group_health_quote(employer_id: str, request: GroupHealthQuoteRequest, user: Dict[str, Any] = Depends(require_admin)):
    program = group_health_program(employer_id, create=True, status="enabled")
    if not request.insurer_name.strip():
        raise HTTPException(status_code=400, detail="Insurer/company name is required")
    validate_base64_file(request.document_base64, "Quotation PDF is required")
    quote = {
        "id": str(uuid.uuid4()),
        "employer_id": employer_id,
        "insurer_name": request.insurer_name.strip(),
        "premium_amount": request.premium_amount,
        "sum_insured": request.sum_insured,
        "benefits": request.benefits,
        "notes": request.notes,
        "status": "sent",
        "document_name": request.document_name or "group-health-quotation.pdf",
        "document_type": request.document_type or "application/pdf",
        "document_base64": request.document_base64,
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    group_health_save_record(GROUP_HEALTH_TABLES["quotes"], quote)
    program["enrollment_locked"] = True
    program["status"] = "quoted"
    save_group_health_program(program)
    return {"success": True, "message": "Quotation uploaded", **group_health_program_payload(employer_id)}

@api_router.patch("/admin/group-health/quotes/{quote_id}")
def admin_update_group_health_quote(quote_id: str, request: GroupHealthQuoteStatusRequest, user: Dict[str, Any] = Depends(require_admin)):
    quote = group_health_get_record(GROUP_HEALTH_TABLES["quotes"], quote_id)
    if not quote:
        raise HTTPException(status_code=404, detail="Quotation not found")
    allowed = {"sent", "approved", "rejected", "withdrawn"}
    if request.status not in allowed:
        raise HTTPException(status_code=400, detail="Invalid quotation status")
    employer_id = quote.get("employer_id", "")
    if request.status == "approved":
        for other in group_health_table_rows(GROUP_HEALTH_TABLES["quotes"], employer_id=employer_id):
            if other.get("id") != quote_id and other.get("status") == "approved":
                other["status"] = "rejected"
                group_health_save_record(GROUP_HEALTH_TABLES["quotes"], other, update=True)
        program = group_health_program(employer_id, create=True, status="quoted")
        program["approved_quote_id"] = quote_id
        program["approval_status"] = "approved"
        program["status"] = "approved"
        save_group_health_program(program)
    quote["status"] = request.status
    group_health_save_record(GROUP_HEALTH_TABLES["quotes"], quote, update=True)
    return {"success": True, "message": "Quotation updated", **group_health_program_payload(employer_id)}

@api_router.post("/admin/group-health/{employer_id}/policy")
def admin_upload_group_health_policy(employer_id: str, request: GroupHealthPolicyRequest, user: Dict[str, Any] = Depends(require_admin)):
    program = group_health_program(employer_id)
    approved_quote_id = request.approved_quote_id or program.get("approved_quote_id", "")
    if not approved_quote_id:
        raise HTTPException(status_code=400, detail="Approve a quotation before uploading policy")
    validate_base64_file(request.document_base64, "Policy document is required")
    policy = {
        "id": f"group_health_policy_{employer_id}",
        "employer_id": employer_id,
        "approved_quote_id": approved_quote_id,
        "document_name": request.document_name or "group-health-policy.pdf",
        "document_type": request.document_type or "application/pdf",
        "document_base64": request.document_base64,
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    group_health_save_record(GROUP_HEALTH_TABLES["policies"], policy, update=True)
    program["status"] = "policy_uploaded"
    save_group_health_program(program)
    return {"success": True, "message": "Policy document uploaded", **group_health_program_payload(employer_id)}

@api_router.post("/admin/group-health/{employer_id}/cards/bulk")
def admin_bulk_upload_group_health_cards(employer_id: str, request: GroupHealthBulkCardsRequest, user: Dict[str, Any] = Depends(require_admin)):
    if not request.zip_base64:
        raise HTTPException(status_code=400, detail="ZIP file is required")
    try:
        zip_bytes = base64.b64decode(request.zip_base64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid ZIP file")
    employee_map = employees_for_employer_map(employer_id)
    uploaded, skipped = [], []
    try:
        with zipfile.ZipFile(BytesIO(zip_bytes)) as archive:
            for entry in archive.infolist():
                if entry.is_dir():
                    continue
                filename = Path(entry.filename).name
                stem = Path(filename).stem
                employee_id = stem.strip()
                if employee_id not in employee_map:
                    skipped.append(filename)
                    continue
                file_bytes = archive.read(entry)
                encoded = base64.b64encode(file_bytes).decode()
                validate_document_size(encoded)
                ext = Path(filename).suffix.lower()
                document_type = "application/pdf" if ext == ".pdf" else "image/png" if ext == ".png" else "image/jpeg" if ext in {".jpg", ".jpeg"} else "application/octet-stream"
                card = {
                    "id": f"group_health_card_{employer_id}_{employee_id}",
                    "employer_id": employer_id,
                    "employee_id": employee_id,
                    "document_name": filename,
                    "document_type": document_type,
                    "document_base64": encoded,
                    "created_at": now_iso(),
                    "updated_at": now_iso(),
                }
                group_health_save_record(GROUP_HEALTH_TABLES["cards"], card, update=True)
                uploaded.append(employee_id)
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Invalid ZIP archive")
    return {"success": True, "message": f"Uploaded {len(uploaded)} health cards", "uploaded": uploaded, "skipped": skipped, **group_health_program_payload(employer_id)}

@api_router.post("/group-health/employer/request-interest")
def employer_request_group_health_interest(employer_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_employer_access(employer_id, user)
    assert_group_health_facility_enabled(employer_id)
    program = group_health_program(employer_id, create=True, status="interested")
    if program.get("status") == "not_started":
        program["status"] = "interested"
    save_group_health_program(program)
    return {"success": True, "message": "Interest request sent to Admin", **group_health_program_payload(employer_id)}

@api_router.get("/group-health/employer/{employer_id}")
def employer_get_group_health(employer_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_employer_access(employer_id, user)
    return {"success": True, **group_health_program_payload(employer_id)}

@api_router.put("/group-health/employer/{employer_id}/coverage")
def employer_select_group_health_coverage(employer_id: str, request: GroupHealthCoverageRequest, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_employer_access(employer_id, user)
    assert_group_health_facility_enabled(employer_id)
    if request.coverage_tier not in GROUP_HEALTH_TIERS:
        raise HTTPException(status_code=400, detail="Invalid coverage option")
    program = group_health_program(employer_id, create=True, status="enabled")
    if group_health_policy(employer_id):
        raise HTTPException(status_code=403, detail="Coverage cannot be changed after final policy is uploaded")
    existing_quotes = group_health_table_rows(GROUP_HEALTH_TABLES["quotes"], employer_id=employer_id)
    if existing_quotes and program.get("selected_coverage_tier") and program.get("selected_coverage_tier") != request.coverage_tier:
        for quote in existing_quotes:
            quote["status"] = "withdrawn"
            quote["updated_at"] = now_iso()
            group_health_save_record(GROUP_HEALTH_TABLES["quotes"], quote, update=True)
        program["approved_quote_id"] = ""
        program["approval_status"] = ""
        program["enrollment_locked"] = False
    program["selected_coverage_tier"] = request.coverage_tier
    program["department_sum_assured"] = normalize_department_sum_assured(request.department_sum_assured)
    program["status"] = "enrollment_open"
    program["updated_at"] = now_iso()
    save_group_health_program(program)
    return {"success": True, "message": "Coverage option saved", **group_health_program_payload(employer_id)}

@api_router.post("/group-health/employer/{employer_id}/quotes/{quote_id}/approve")
def employer_approve_group_health_quote(employer_id: str, quote_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_employer_access(employer_id, user)
    assert_group_health_facility_enabled(employer_id)
    quote = group_health_get_record(GROUP_HEALTH_TABLES["quotes"], quote_id)
    if not quote or quote.get("employer_id") != employer_id:
        raise HTTPException(status_code=404, detail="Quotation not found")
    program = group_health_program(employer_id, create=True, status="quoted")
    if program.get("approved_quote_id") and program.get("approved_quote_id") != quote_id:
        raise HTTPException(status_code=409, detail="A quotation is already approved")
    for other in group_health_table_rows(GROUP_HEALTH_TABLES["quotes"], employer_id=employer_id):
        other["status"] = "approved" if other.get("id") == quote_id else "rejected"
        group_health_save_record(GROUP_HEALTH_TABLES["quotes"], other, update=True)
    program["approved_quote_id"] = quote_id
    program["approval_status"] = "approved"
    program["status"] = "approved"
    save_group_health_program(program)
    return {"success": True, "message": "Quotation approved", **group_health_program_payload(employer_id)}

@api_router.post("/group-health/employer/{employer_id}/quotes/{quote_id}/reject")
def employer_reject_group_health_quote(employer_id: str, quote_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_employer_access(employer_id, user)
    assert_group_health_facility_enabled(employer_id)
    quote = group_health_get_record(GROUP_HEALTH_TABLES["quotes"], quote_id)
    if not quote or quote.get("employer_id") != employer_id:
        raise HTTPException(status_code=404, detail="Quotation not found")
    quote["status"] = "rejected"
    group_health_save_record(GROUP_HEALTH_TABLES["quotes"], quote, update=True)
    return {"success": True, "message": "Quotation rejected", **group_health_program_payload(employer_id)}

@api_router.get("/group-health/employee/{employee_id}")
def employee_get_group_health(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    employee = get_employee_for_access(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    employer_id = employee.get("employer_id", "")
    if not group_health_facility_enabled(employer_id):
        return {
            "success": True,
            "enabled": False,
            "facility_disabled": True,
            "reason": "Group Health Insurance is disabled by Admin for your employer",
            "program": group_health_program(employer_id) if employer_id else group_health_program(""),
            "coverage_options": GROUP_HEALTH_TIERS,
            "allowed_relations": [],
            "family_members": [],
            "health_card": None,
        }
    program = group_health_program(employer_id) if employer_id else group_health_program("")
    enabled = bool(employer_id and program.get("selected_coverage_tier"))
    return {
        "success": True,
        "enabled": enabled,
        "program": program,
        "coverage_options": GROUP_HEALTH_TIERS,
        "allowed_relations": allowed_group_health_relations(program.get("selected_coverage_tier", "")),
        "family_members": group_health_family(employer_id=employer_id, employee_id=employee_id) if employer_id else [],
        "health_card": group_health_card(employee_id),
    }

@api_router.post("/group-health/family-members")
def employee_add_group_health_family_member(request: GroupHealthFamilyMemberRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    employee = get_employee_for_access(request.employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    employer_id = employee.get("employer_id", "")
    assert_group_health_facility_enabled(employer_id)
    program = group_health_program(employer_id)
    if not program.get("selected_coverage_tier"):
        raise HTTPException(status_code=403, detail="Group health enrollment is not open")
    if program.get("enrollment_locked"):
        raise HTTPException(status_code=403, detail="Family details are locked after quotations are sent")
    relation = request.relation.strip().lower()
    if relation not in allowed_group_health_relations(program.get("selected_coverage_tier", "")):
        raise HTTPException(status_code=400, detail="Relation is not allowed for employer selected coverage")
    if not request.name.strip() or not request.dob.strip():
        raise HTTPException(status_code=400, detail="Name and DOB are required")
    member = {
        "id": str(uuid.uuid4()),
        "employer_id": employer_id,
        "employee_id": request.employee_id,
        "name": request.name.strip(),
        "dob": request.dob.strip(),
        "relation": relation,
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    group_health_save_record(GROUP_HEALTH_TABLES["family"], member)
    return {"success": True, "message": "Family member added", "member": member}

@api_router.put("/group-health/family-members/{member_id}")
def employee_update_group_health_family_member(member_id: str, request: GroupHealthFamilyMemberRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    existing = group_health_get_record(GROUP_HEALTH_TABLES["family"], member_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Family member not found")
    assert_same_employee_record(existing, request.employee_id, "Family member does not belong to this employee")
    employee = get_employee_for_access(request.employee_id)
    employer_id = employee.get("employer_id", "") if employee else ""
    if existing.get("employer_id") and existing.get("employer_id") != employer_id:
        raise HTTPException(status_code=403, detail="Family member does not belong to this employer")
    assert_group_health_facility_enabled(employer_id)
    program = group_health_program(employer_id)
    if program.get("enrollment_locked"):
        raise HTTPException(status_code=403, detail="Family details are locked after quotations are sent")
    relation = request.relation.strip().lower()
    if relation not in allowed_group_health_relations(program.get("selected_coverage_tier", "")):
        raise HTTPException(status_code=400, detail="Relation is not allowed for employer selected coverage")
    updated = {**existing, "name": request.name.strip(), "dob": request.dob.strip(), "relation": relation}
    group_health_save_record(GROUP_HEALTH_TABLES["family"], updated, update=True)
    return {"success": True, "message": "Family member updated", "member": updated}

@api_router.delete("/group-health/family-members/{member_id}")
def employee_delete_group_health_family_member(member_id: str, employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    existing = group_health_get_record(GROUP_HEALTH_TABLES["family"], member_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Family member not found")
    employee = get_employee_for_access(employee_id)
    employer_id = employee.get("employer_id", "") if employee else ""
    assert_group_health_facility_enabled(employer_id)
    program = group_health_program(employer_id)
    if program.get("enrollment_locked"):
        raise HTTPException(status_code=403, detail="Family details are locked after quotations are sent")
    if existing.get("employee_id") != employee_id:
        raise HTTPException(status_code=403, detail="Family member does not belong to this employee")
    try:
        supabase.table(GROUP_HEALTH_TABLES["family"]).delete().eq("id", member_id).execute()
    except Exception:
        try:
            supabase.table("transactions").delete().eq("id", member_id).eq("type", fallback_type(GROUP_HEALTH_TABLES["family"])).execute()
        except Exception as e:
            logger.warning(f"Unable to delete group health family member: {str(e)}")
    return {"success": True, "message": "Family member deleted"}

@api_router.get("/group-health/{employer_id}/census/download")
def download_group_health_census(employer_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_employer_access(employer_id, user)
    csv_text = group_health_census_csv(employer_id)
    filename = f"group-health-census-{employer_id}.csv"
    return StreamingResponse(
        BytesIO(csv_text.encode("utf-8")),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )

@api_router.get("/group-health/quotes/{quote_id}/download")
def download_group_health_quote(quote_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    quote_record = group_health_get_record(GROUP_HEALTH_TABLES["quotes"], quote_id)
    if not quote_record:
        raise HTTPException(status_code=404, detail="File not found")
    assert_group_health_record_access(quote_record, user)
    return stream_group_health_file(GROUP_HEALTH_TABLES["quotes"], quote_id, "group-health-quotation")

@api_router.get("/group-health/policy/{policy_id}/download")
def download_group_health_policy(policy_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    policy_record = group_health_get_record(GROUP_HEALTH_TABLES["policies"], policy_id)
    if not policy_record:
        raise HTTPException(status_code=404, detail="File not found")
    assert_group_health_record_access(policy_record, user)
    return stream_group_health_file(GROUP_HEALTH_TABLES["policies"], policy_id, "group-health-policy")

@api_router.get("/group-health/cards/{card_id}/download")
def download_group_health_card(card_id: str, employee_id: str = "", user: Dict[str, Any] = Depends(require_user)):
    card = group_health_get_record(GROUP_HEALTH_TABLES["cards"], card_id)
    if not card:
        raise HTTPException(status_code=404, detail="Health card not found")
    assert_group_health_record_access(card, user, employee_allowed=True)
    if employee_id and card.get("employee_id") != employee_id:
        raise HTTPException(status_code=403, detail="Health card does not belong to this employee")
    return stream_group_health_file(GROUP_HEALTH_TABLES["cards"], card_id, "health-card")

@api_router.get("/insurance/recommendations/{employee_id}")
def get_insurance_recommendations(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    monthly_salary = get_employee_salary(employee_id)
    return {
        "success": True,
        "monthly_salary": monthly_salary,
        "recommendations": build_insurance_recommendations(monthly_salary),
    }

@api_router.get("/insurance/policies/{employee_id}")
def get_insurance_policies(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    try:
        query = supabase.table('insurance_policies').select(INSURANCE_POLICY_LIST_SELECT).eq('employee_id', employee_id).order('created_at', desc=True)
        policies = apply_pagination(query, page, limit).execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored insurance policies read: {str(e)}")
        policies = list_fallback_records("insurance_policies", employee_id)
        if not policies:
            policies = [p for p in INSURANCE_POLICIES_MEMORY.values() if p.get("employee_id") == employee_id]
            policies.sort(key=lambda p: p.get("created_at", ""), reverse=True)
        policies = paginate_rows(policies, page, limit)
    return {"success": True, "policies": policies, "pagination": pagination_meta(page, limit, len(policies))}

@api_router.post("/insurance/policies")
def save_insurance_policy(request: InsurancePolicyRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    allowed_categories = {"health", "life", "personal_accident", "vehicle"}
    if request.category not in allowed_categories:
        raise HTTPException(status_code=400, detail="Invalid insurance category")
    if not request.provider_name.strip():
        raise HTTPException(status_code=400, detail="Provider name is required")
    if request.coverage_amount <= 0:
        raise HTTPException(status_code=400, detail="Coverage amount must be greater than 0")
    if not request.document_name or not request.document_base64:
        raise HTTPException(status_code=400, detail="Policy document is required")
    validate_document_size(request.document_base64)
    try:
        base64.b64decode(request.document_base64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid policy document")

    policy = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "category": request.category,
        "provider_name": request.provider_name.strip(),
        "policy_number": request.policy_number.strip(),
        "coverage_amount": request.coverage_amount,
        "premium_amount": request.premium_amount,
        "payment_frequency": request.payment_frequency,
        "premium_paying_term": request.premium_paying_term if request.category == "life" else "",
        "renewal_date": request.renewal_date,
        "expiry_date": request.expiry_date if request.category != "life" else "",
        "maturity_date": request.maturity_date if request.category == "life" else "",
        "document_name": request.document_name,
        "document_type": request.document_type or "application/octet-stream",
        "document_base64": request.document_base64,
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    try:
        supabase.table('insurance_policies').insert(policy).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for insurance_policies: {str(e)}")
        save_fallback_record("insurance_policies", policy)
    notify_employee_safe(
        request.employee_id,
        title="Policy Added Successfully",
        body=f"{policy['provider_name']} policy has been saved. We will remind you before the renewal date.",
        category="insurance_management",
        deep_link=f"/my-insurance?policy_id={policy['id']}",
        priority="normal",
        icon="shield-checkmark",
        data={"policy_id": policy["id"], "renewal_date": policy.get("renewal_date", "")},
        dedupe_key=f"insurance:{policy['id']}:added",
    )
    return {"success": True, "message": "Policy saved successfully", "policy": {k: v for k, v in policy.items() if k != "document_base64"}}

@api_router.get("/insurance/policies/{policy_id}/download")
def download_insurance_policy(policy_id: str, user: Dict[str, Any] = Depends(require_user)):
    try:
        res = supabase.table('insurance_policies').select('*').eq('id', policy_id).execute()
        policy = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored insurance policy download: {str(e)}")
        policy = get_fallback_record("insurance_policies", policy_id) or INSURANCE_POLICIES_MEMORY.get(policy_id)
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found")
    assert_employee_access(policy.get("employee_id", ""), user)
    try:
        file_bytes = base64.b64decode(policy.get("document_base64") or "")
    except Exception:
        raise HTTPException(status_code=400, detail="Policy document is not readable")
    filename = policy.get("document_name") or "policy-document.pdf"
    return StreamingResponse(
        BytesIO(file_bytes),
        media_type=policy.get("document_type") or "application/octet-stream",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )

@api_router.get("/locker/documents/{employee_id}")
def get_locker_documents(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    try:
        query = supabase.table('locker_documents').select(LOCKER_DOCUMENT_LIST_SELECT).eq('employee_id', employee_id).order('created_at', desc=True)
        documents = apply_pagination(query, page, limit).execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored locker documents read: {str(e)}")
        documents = list_fallback_records("locker_documents", employee_id)
        if not documents:
            documents = [d for d in LOCKER_DOCUMENTS_MEMORY.values() if d.get("employee_id") == employee_id]
            documents.sort(key=lambda d: d.get("created_at", ""), reverse=True)
        documents = paginate_rows(documents, page, limit)
    return {"success": True, "documents": documents, "pagination": pagination_meta(page, limit, len(documents))}

@api_router.get("/locker/kyc/{employee_id}")
def locker_kyc_cards(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    """KYC details shown in the matching Document Locker fields: PAN, Aadhaar, bank passbook.
    (Only the employee or admin. Aadhaar: we keep only the last 4 digits.)"""
    assert_employee_access(employee_id, user)
    rec = get_kyc_record(employee_id)
    cards: Dict[str, Any] = {}
    if rec.get("pan_verified") and rec.get("pan_number"):
        cards["pan"] = {"title": "PAN Card", "number": rec.get("pan_number"), "name": rec.get("pan_name") or "",
                        "verified_at": rec.get("pan_verified_at")}
    if rec.get("aadhaar_verified"):
        last4 = str(rec.get("aadhaar_last4") or "")
        cards["aadhaar"] = {"title": "Aadhaar Card", "number": f"XXXX XXXX {last4}" if last4 else "", "name": rec.get("aadhaar_name") or "",
                            "verified_at": rec.get("aadhaar_verified_at")}
    if rec.get("has_bank_doc") or rec.get("bank_account_number"):
        acct = str(rec.get("bank_account_number") or "")
        cards["bank"] = {"title": "Bank passbook / cheque", "number": f"XXXX{acct[-4:]}" if acct else "",
                         "name": rec.get("bank_holder_name") or "", "bank_name": rec.get("bank_name") or "",
                         "ifsc": rec.get("bank_ifsc") or "", "has_file": bool(rec.get("has_bank_doc")),
                         "file_name": rec.get("bank_doc_name") or "passbook.jpg", "verified_at": rec.get("bank_verified_at")}
    return {"success": True, "cards": cards}

@api_router.post("/locker/documents")
def save_locker_document(request: LockerDocumentRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    allowed_categories = {"licence", "pan", "aadhaar", "passport", "insurance", "education", "other"}
    if request.category not in allowed_categories:
        raise HTTPException(status_code=400, detail="Invalid document category")
    if not request.title.strip():
        raise HTTPException(status_code=400, detail="Document title is required")
    if not request.document_name or not request.document_base64:
        raise HTTPException(status_code=400, detail="Document file is required")
    validate_document_size(request.document_base64)
    try:
        base64.b64decode(request.document_base64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid document file")

    document = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "category": request.category,
        "title": request.title.strip(),
        "document_number": request.document_number.strip(),
        "expiry_date": request.expiry_date,
        "document_name": request.document_name,
        "document_type": request.document_type or "application/octet-stream",
        "document_base64": request.document_base64,
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    try:
        supabase.table('locker_documents').insert(document).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for locker_documents: {str(e)}")
        save_fallback_record("locker_documents", document)
    return {"success": True, "message": "Document saved successfully", "document": {k: v for k, v in document.items() if k != "document_base64"}}

@api_router.get("/locker/documents/{document_id}/download")
def download_locker_document(document_id: str, disposition: str = "attachment", format: str = "file", user: Dict[str, Any] = Depends(require_user)):
    try:
        res = supabase.table('locker_documents').select('*').eq('id', document_id).execute()
        document = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored locker document download: {str(e)}")
        document = get_fallback_record("locker_documents", document_id) or LOCKER_DOCUMENTS_MEMORY.get(document_id)
    if not document:
        raise HTTPException(status_code=404, detail="Document not found")
    assert_employee_access(document.get("employee_id", ""), user)
    try:
        file_bytes = base64.b64decode(document.get("document_base64") or "")
    except Exception:
        raise HTTPException(status_code=400, detail="Document is not readable")
    filename = document.get("document_name") or "locker-document.pdf"
    if format == "json":
        # The app downloads with its login token this way (a plain link has no token), then shares or saves it.
        return {"success": True, "document_name": filename, "document_type": document.get("document_type") or "application/octet-stream",
                "file_base64": document.get("document_base64") or "", "title": document.get("title") or ""}
    content_disposition = "inline" if disposition == "inline" else "attachment"
    return StreamingResponse(
        BytesIO(file_bytes),
        media_type=document.get("document_type") or "application/octet-stream",
        headers={"Content-Disposition": f"{content_disposition}; filename*=UTF-8''{quote(filename)}"},
    )

@api_router.patch("/locker/documents/{document_id}")
def update_locker_document(document_id: str, request: LockerDocumentUpdateRequest, user: Dict[str, Any] = Depends(require_user)):
    allowed_categories = {"licence", "pan", "aadhaar", "passport", "insurance", "education", "other"}
    if request.category and request.category not in allowed_categories:
        raise HTTPException(status_code=400, detail="Invalid document category")
    if request.document_base64:
        validate_document_size(request.document_base64)
        try:
            base64.b64decode(request.document_base64)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid document file")

    existing = None
    try:
        res = supabase.table('locker_documents').select('*').eq('id', document_id).execute()
        existing = res.data[0] if res.data else None
    except Exception as e:
        logger.warning(f"Falling back to stored locker document update read: {str(e)}")

    if not existing:
        existing = get_fallback_record("locker_documents", document_id) or LOCKER_DOCUMENTS_MEMORY.get(document_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Document not found")
    assert_employee_access(existing.get("employee_id", ""), user)
    if request.employee_id and existing.get("employee_id") != request.employee_id:
        raise HTTPException(status_code=403, detail="Document does not belong to this employee")

    update = {
        "category": request.category or existing.get("category", "other"),
        "title": request.title.strip() or existing.get("title", ""),
        "document_number": request.document_number.strip(),
        "expiry_date": request.expiry_date,
        "updated_at": now_iso(),
    }
    if request.document_base64:
        update.update({
            "document_name": request.document_name or existing.get("document_name", "locker-document.pdf"),
            "document_type": request.document_type or existing.get("document_type", "application/octet-stream"),
            "document_base64": request.document_base64,
        })

    updated_document = {**existing, **update}
    try:
        supabase.table('locker_documents').update(update).eq('id', document_id).execute()
    except Exception as e:
        logger.warning(f"Falling back to transactions storage for locker document update: {str(e)}")
        save_fallback_record("locker_documents", updated_document)
    return {"success": True, "message": "Document updated successfully", "document": {k: v for k, v in updated_document.items() if k != "document_base64"}}

@api_router.delete("/locker/documents/{document_id}")
def delete_locker_document(document_id: str, employee_id: str = "", user: Dict[str, Any] = Depends(require_user)):
    found = False
    try:
        res = supabase.table('locker_documents').select('id, employee_id').eq('id', document_id).execute()
        document = res.data[0] if res.data else None
        if document:
            assert_employee_access(document.get("employee_id", ""), user)
            if employee_id and document.get("employee_id") != employee_id:
                raise HTTPException(status_code=403, detail="Document does not belong to this employee")
            supabase.table('locker_documents').delete().eq('id', document_id).execute()
            found = True
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"Falling back to stored locker document delete: {str(e)}")

    fallback_document = get_fallback_record("locker_documents", document_id) or LOCKER_DOCUMENTS_MEMORY.get(document_id)
    if fallback_document:
        assert_employee_access(fallback_document.get("employee_id", ""), user)
        if employee_id and fallback_document.get("employee_id") != employee_id:
            raise HTTPException(status_code=403, detail="Document does not belong to this employee")
        try:
            supabase.table("transactions").delete().eq("id", document_id).eq("type", fallback_type("locker_documents")).execute()
        except Exception as e:
            logger.warning(f"Unable to delete fallback locker document: {str(e)}")
        LOCKER_DOCUMENTS_MEMORY.pop(document_id, None)
        found = True

    if not found:
        raise HTTPException(status_code=404, detail="Document not found")
    return {"success": True, "message": "Document deleted successfully"}

@api_router.post("/wallet/withdraw")
def request_withdrawal(request: WithdrawalRequestCreate, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    emp_res = supabase.table('users').select('id,name,employee_id,bank_account,bank_name,ifsc_code').eq('employee_id', request.employee_id).eq('role', 'employee').limit(1).execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = emp_res.data[0]
    wallet_summary = get_wallet_summary(request.employee_id, label_prefix="wallet.withdraw")
    available_balance = money_decimal(wallet_summary.get("available_balance"))
    withdrawal_amount = money_decimal(request.amount)
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    if withdrawal_amount > available_balance:
        raise HTTPException(status_code=400, detail=f"Insufficient balance. Available: Rs. {available_balance}")
    if not employee.get("bank_account") or not employee.get("bank_name"):
        raise HTTPException(status_code=400, detail="Please update your bank details in profile before withdrawing")
    withdrawal = {
        "id": str(uuid.uuid4()), "employee_id": request.employee_id, "employee_name": employee.get("name", "Unknown"),
        "amount": request.amount, "bank_account": employee.get("bank_account", ""),
        "bank_name": employee.get("bank_name", ""), "ifsc_code": employee.get("ifsc_code", ""),
        "status": "pending", "request_date": now_iso(), "remarks": "",
    }
    supabase.table('withdrawals').insert(withdrawal).execute()
    return {"success": True, "message": "Withdrawal request submitted successfully! Awaiting approval.", "withdrawal": withdrawal}

@api_router.get("/wallet/withdrawals/{employee_id}")
def get_withdrawal_history(
    employee_id: str,
    page: int = Query(1, ge=1),
    limit: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=MAX_PAGE_SIZE),
    user: Dict[str, Any] = Depends(require_user),
):
    assert_employee_access(employee_id, user)
    query = supabase.table('withdrawals').select(WITHDRAWAL_SELECT).eq('employee_id', employee_id).order('request_date', desc=True)
    withdrawals = apply_pagination(query, page, limit).execute().data or []
    return {"success": True, "withdrawals": withdrawals, "pagination": pagination_meta(page, limit, len(withdrawals))}

# ===================== BBPS BILL PAY =====================

@api_router.get("/bbps/categories")
def get_bbps_categories(user: Dict[str, Any] = Depends(require_user)):
    return {"success": True, "provider": "mock", "categories": bbps_adapter.list_categories()}

@api_router.get("/bbps/billers")
def get_bbps_billers(category: str, user: Dict[str, Any] = Depends(require_user)):
    return {"success": True, "provider": "mock", "billers": bbps_adapter.list_billers(category)}

@api_router.post("/bbps/bill-fetch")
def create_bbps_bill_fetch(request: BbpsBillFetchRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    # V2: the BBPS provider is a mock; only the demo account may use it (no fake payments for real users).
    from extensions_v2 import assert_live_or_demo
    assert_live_or_demo(_sys_mod(), user, "bbps", "Bill payments")
    result = bbps_adapter.fetch_bill(request)
    record = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "provider": "mock",
        "provider_ref_id": result["provider_ref_id"],
        "category": request.category,
        "biller_id": request.biller_id,
        "biller_name": request.biller_name or (bbps_adapter.get_biller(request.category, request.biller_id) or {}).get("name", ""),
        "customer_params": request.customer_params,
        "status": result["status"],
        "amount": result["amount"],
        "convenience_fee": result["convenience_fee"],
        "customer_name": result["customer_name"],
        "due_date": result["due_date"],
        "bill_number": result["bill_number"],
        "failure_reason": "",
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "fetch_api_type": result["fetch_api_type"],
    }
    save_to_table_or_memory("bbps_bill_fetches", record, BBPS_MEMORY_FETCHES)
    return {"success": True, "bill_fetch": record}

@api_router.get("/bbps/bill-fetch/{fetch_id}")
def get_bbps_bill_fetch(fetch_id: str, user_token: Dict[str, Any] = Depends(require_user)):
    record = fetch_from_table_or_memory("bbps_bill_fetches", fetch_id, BBPS_MEMORY_FETCHES)
    if not record:
        raise HTTPException(status_code=404, detail="Bill fetch not found")
    assert_employee_access(record.get("employee_id", ""), user_token)
    return {"success": True, "bill_fetch": record}

@api_router.post("/bbps/payments")
def create_bbps_payment(request: BbpsPaymentRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    # V2: the BBPS provider is a mock; only the demo account may use it (no fake payments for real users).
    from extensions_v2 import assert_live_or_demo
    assert_live_or_demo(_sys_mod(), user, "bbps", "Bill payments")
    if not request.bill_fetch_id:
        raise HTTPException(status_code=400, detail="Bill fetch reference is required")
    fetch_record = fetch_from_table_or_memory("bbps_bill_fetches", request.bill_fetch_id, BBPS_MEMORY_FETCHES)
    if not fetch_record:
        raise HTTPException(status_code=404, detail="Bill fetch not found")
    assert_same_employee_record(fetch_record, request.employee_id, "Bill fetch does not belong to this employee")
    if request.amount < float(fetch_record.get("amount") or 0):
        raise HTTPException(status_code=400, detail="Payment amount cannot be below fetched bill amount")
    if request.idempotency_key:
        try:
            existing = supabase.table('bbps_payments').select('*').eq('idempotency_key', request.idempotency_key).execute()
            if existing.data:
                assert_same_employee_record(existing.data[0], request.employee_id, "Payment reference does not belong to this employee")
                return {"success": True, "payment": existing.data[0], "idempotent": True}
        except HTTPException:
            raise
        except Exception:
            existing_memory = next((p for p in BBPS_MEMORY_PAYMENTS.values() if p.get("idempotency_key") == request.idempotency_key), None)
            if existing_memory:
                assert_same_employee_record(existing_memory, request.employee_id, "Payment reference does not belong to this employee")
                return {"success": True, "payment": existing_memory, "idempotent": True}
    result = bbps_adapter.pay_bill(request)
    record = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "bill_fetch_id": request.bill_fetch_id,
        "provider": "mock",
        "provider_ref_id": result["provider_ref_id"],
        "idempotency_key": request.idempotency_key or str(uuid.uuid4()),
        "status": result["status"],
        "amount": request.amount,
        "convenience_fee": result["convenience_fee"],
        "payment_mode": request.payment_mode,
        "account_info": request.account_info,
        "receipt_number": result["receipt_number"],
        "failure_reason": "",
        "refund_status": "",
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    save_to_table_or_memory("bbps_payments", record, BBPS_MEMORY_PAYMENTS)
    return {"success": True, "payment": record}

@api_router.get("/bbps/payments/{payment_id}")
def get_bbps_payment(payment_id: str, user_token: Dict[str, Any] = Depends(require_user)):
    record = fetch_from_table_or_memory("bbps_payments", payment_id, BBPS_MEMORY_PAYMENTS)
    if not record:
        raise HTTPException(status_code=404, detail="Payment not found")
    assert_employee_access(record.get("employee_id", ""), user_token)
    return {"success": True, "payment": record}

@api_router.post("/bbps/webhook/{provider}")
def bbps_webhook(provider: str, request: BbpsWebhookRequest, user_token: Dict[str, Any] = Depends(require_admin)):
    update = {
        "status": request.status,
        "receipt_number": request.receipt_number,
        "failure_reason": request.failure_reason,
        "updated_at": now_iso(),
    }
    try:
        res = supabase.table('bbps_payments').update(update).eq('provider', provider).eq('provider_ref_id', request.provider_ref_id).execute()
        if res.data:
            return {"success": True, "payment": res.data[0]}
    except Exception:
        pass
    for payment_id, payment in BBPS_MEMORY_PAYMENTS.items():
        if payment.get("provider") == provider and payment.get("provider_ref_id") == request.provider_ref_id:
            updated = update_table_or_memory("bbps_payments", payment_id, update, BBPS_MEMORY_PAYMENTS)
            return {"success": True, "payment": updated}
    raise HTTPException(status_code=404, detail="Payment reference not found")

api_router.include_router(build_notification_router(supabase, require_user, require_admin, now_iso, logger))

# V2 additive features (activity, receipts, support, consents, approvals+). New /api/v2/* routes only.
import sys as _sys  # noqa: E402
from extensions_v2 import build_v2_router  # noqa: E402
api_router.include_router(build_v2_router(_sys.modules[__name__]))
# My Card: the Advance Money prepaid card (ledger, recharge from the wallet, limits, admin)
from prepaid_card import build_card_router  # noqa: E402
api_router.include_router(build_card_router(_sys.modules[__name__]))
# App versions for the store apps (update prompts)
from app_release import build_release_router  # noqa: E402
api_router.include_router(build_release_router(_sys.modules[__name__]))

@api_router.get("/")
def root():
    return {"message": "Employee Voucher & Early Salary API"}

@api_router.post("/init-demo-data")
def init_demo_data(user_token: Dict[str, Any] = Depends(require_admin)):
    return {"message": "Demo data initialized successfully"}

@api_router.post("/admin/init-demo-jobs")
def init_demo_jobs(user: Dict[str, Any] = Depends(require_admin)):
    return {"success": True, "message": "Demo jobs initialized"}

@api_router.get("/admin/jobs")
def admin_get_all_jobs(user: Dict[str, Any] = Depends(require_admin)):
    return {"success": True, "jobs": [], "total": 0}

# ===================== CONVEYANCE =====================
# Run schema.sql in Supabase SQL editor to create conveyance_requests and location_history tables.

@api_router.post("/conveyance/submit")
def submit_conveyance(request: ConveyanceSubmitRequest, user: Dict[str, Any] = Depends(require_user)):
    employee_id = request.employee_id
    if user.get("role") == "employee":
        employee_id = user.get("employee_id", "")
    elif user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Employee access required")
    assert_employee_access(employee_id, user)
    if request.amount_claimed <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    emp = assert_employee_not_blocked(employee_id, "claim facility")
    request_id = str(uuid.uuid4())
    record = {
        "id": request_id,
        "employee_id": employee_id,
        "employee_name": emp.get('name', ''),
        "employer_id": emp.get('employer_id', ''),
        "from_location": request.from_location,
        "to_location": request.to_location,
        "travel_date": request.travel_date,
        "mode_of_transport": request.mode_of_transport,
        "distance_km": request.distance_km,
        "amount_claimed": request.amount_claimed,
        "purpose": request.purpose,
        "return_trip": request.return_trip,
        "status": "pending_l1",
        "gps_verification": request.gps_verification or 'unavailable',
        "actual_lat": request.actual_lat,
        "actual_lon": request.actual_lon,
        "gps_distance_from_origin_m": request.gps_distance_from_origin_m,
        "receipt": request.receipt,
        "l1_status": "pending", "l1_comment": "", "l1_reviewed_at": "", "l1_reviewer_name": "",
        "l2_status": "pending", "l2_comment": "", "l2_reviewed_at": "", "l2_reviewer_name": "",
        "hr_status": "pending", "hr_comment": "", "hr_reviewed_at": "", "hr_reviewer_name": "",
        "submitted_at": now_iso(),
    }
    supabase.table('conveyance_requests').insert(record).execute()
    # Save location waypoints if provided
    if request.waypoints:
        waypoint_rows = [
            {
                "id": str(uuid.uuid4()),
                "conveyance_request_id": request_id,
                "employee_id": employee_id,
                "latitude": wp.lat,
                "longitude": wp.lon,
                "address": "",
                "captured_at": wp.captured_at or now_iso(),
            }
            for wp in request.waypoints
        ]
        supabase.table('location_history').insert(waypoint_rows).execute()
    return {"success": True, "message": "Conveyance request submitted successfully", "request": record}

@api_router.get("/conveyance/my/{employee_id}")
def get_my_conveyances(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    requests = supabase.table('conveyance_requests').select('*').eq('employee_id', employee_id).order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests}

@api_router.get("/conveyance/employer/{employer_id}")
def get_employer_conveyances(employer_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    assert_employer_access(employer_id, user)
    all_req = supabase.table('conveyance_requests').select('*').eq('employer_id', employer_id).order('submitted_at', desc=True).execute().data or []
    pending = [r for r in all_req if r.get('status') == 'pending_l1']
    return {"success": True, "requests": all_req, "pending": pending, "pending_count": len(pending)}

@api_router.get("/conveyance/pending/l2")
def get_l2_pending(user: Dict[str, Any] = Depends(require_admin)):
    requests = supabase.table('conveyance_requests').select('*').eq('status', 'pending_l2').order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests, "total": len(requests)}

@api_router.get("/conveyance/pending/hr")
def get_hr_pending(user: Dict[str, Any] = Depends(require_admin)):
    requests = supabase.table('conveyance_requests').select('*').eq('status', 'pending_hr').order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests, "total": len(requests)}

@api_router.get("/conveyance/all")
def get_all_conveyances(status: Optional[str] = None, user: Dict[str, Any] = Depends(require_admin)):
    query = supabase.table('conveyance_requests').select('*')
    if status:
        query = query.eq('status', status)
    requests = query.order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests, "total": len(requests)}

@api_router.put("/conveyance/{request_id}/review")
def review_conveyance(request_id: str, data: ConveyanceReviewRequest, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    if data.action not in ['approved', 'rejected']:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    if data.level not in ['l1', 'l2', 'hr']:
        raise HTTPException(status_code=400, detail="Level must be l1, l2, or hr")
    req_res = supabase.table('conveyance_requests').select('*').eq('id', request_id).execute()
    if not req_res.data:
        raise HTTPException(status_code=404, detail="Conveyance request not found")
    req = req_res.data[0]
    assert_conveyance_access(req, user)
    reviewer_name = user.get("email") or user.get("role") or "authenticated_user"
    update = {
        f"{data.level}_status": data.action,
        f"{data.level}_comment": data.comment,
        f"{data.level}_reviewed_at": now_iso(),
        f"{data.level}_reviewer_name": reviewer_name,
    }
    if data.level == 'l1':
        update['status'] = 'pending_l2' if data.action == 'approved' else 'rejected_l1'
    elif data.level == 'l2':
        update['status'] = 'pending_hr' if data.action == 'approved' else 'rejected_l2'
    elif data.level == 'hr':
        update['status'] = 'approved' if data.action == 'approved' else 'rejected_hr'
    supabase.table('conveyance_requests').update(update).eq('id', request_id).execute()
    return {"success": True, "message": f"Conveyance {data.action} by {data.level.upper()}"}

# ===================== LOCATION HISTORY =====================

@api_router.get("/location/history/{conveyance_request_id}")
def get_location_history(conveyance_request_id: str, user: Dict[str, Any] = Depends(require_user)):
    req_res = supabase.table('conveyance_requests').select('*').eq('id', conveyance_request_id).limit(1).execute()
    if not req_res.data:
        raise HTTPException(status_code=404, detail="Conveyance request not found")
    assert_conveyance_access(req_res.data[0], user)
    waypoints = supabase.table('location_history').select('*').eq('conveyance_request_id', conveyance_request_id).order('captured_at').execute().data or []
    return {"success": True, "waypoints": waypoints, "total": len(waypoints)}

@api_router.get("/location/employee/{employee_id}")
def get_employee_location_history(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    waypoints = supabase.table('location_history').select('*').eq('employee_id', employee_id).order('captured_at', desc=True).execute().data or []
    return {"success": True, "waypoints": waypoints, "total": len(waypoints)}


# =====================================================================================
# ELIGIBILITY (credit score via Surepass CRIF) + KYC (PAN + Aadhaar via Surepass APIs,
# bank details + passbook / cheque photo) + vehicle RC lookup (Surepass).
#
# Order for an employee:  1. Check eligibility (credit score + salary)  ->  2. KYC  ->  3. Apply.
# Everything is stored in the existing app-record store (transactions table), so no
# database change is needed.
#
# Vercel / backend\.env settings:
#   SUREPASS_TOKEN     Surepass API token (required; never put it in the app)
#   SUREPASS_BASE_URL  https://sandbox.surepass.app (default) or https://kyc-api.surepass.app for live
# =====================================================================================
import re as _re
import urllib.request as _urlreq
import urllib.error as _urlerr

KYC_TABLE = "employee_kyc"
KYC_DOC_TABLE = "employee_kyc_docs"
# Only the bank proof is a photo now. PAN and Aadhaar are checked through the APIs.
KYC_DOC_TYPES = {"bank": "Bank passbook / cancelled cheque"}
PAN_PATTERN = "^[A-Z]{5}[0-9]{4}[A-Z]$"
IFSC_PATTERN = "^[A-Z]{4}0[A-Z0-9]{6}$"
UNMAPPED_DEFAULT_LIMIT = float(os.environ.get("UNMAPPED_DEFAULT_LIMIT", "20000"))
LIMIT_TABLE = "employee_limits"
ELIGIBILITY_TABLE = "credit_eligibility"
RULES_TABLE = "eligibility_rules"
RULES_ID = "eligibility_rules_global"
CREDIT_CONSENT_TEXT = (
    "I authorise Advance Money to check my credit report with a credit information company, "
    "to assess my eligibility for an early salary advance."
)
DEFAULT_ELIGIBILITY_RULES: Dict[str, Any] = {
    "mapped": {"min_credit_score": 750, "min_monthly_salary": 0},
    "unmapped": {"min_credit_score": 750, "min_monthly_salary": 0, "default_limit": UNMAPPED_DEFAULT_LIMIT},
    # The credit check (eligibility) must be redone every 30 days. Verified KYC is kept (re-verify from Profile
    # any time); admin can set a KYC validity of 1-365 days. Admin can change both.
    "credit_check_valid_days": 30,
    "kyc_valid_days": 365,
}
# Checking again within this many days reuses the last credit score instead of paying for a new pull.
# Only a repeat of the exact same request (same PAN, name and mobile) within this time reuses the
# last score, so a double tap doesn't pay twice. Anything else is a fresh pull.
CREDIT_REUSE_HOURS = 24

# ----------------------------- Surepass -----------------------------------------------
def surepass_call(method: str, path: str, payload: Optional[Dict[str, Any]] = None, timeout: int = 50) -> Dict[str, Any]:
    """Calls Surepass and returns its `data`. Never logs the token or the person's details."""
    token = os.environ.get("SUREPASS_TOKEN", "").strip()
    if not token:
        raise HTTPException(status_code=503, detail="Verification service is not set up yet. Please try again later.")
    base = os.environ.get("SUREPASS_BASE_URL", "https://sandbox.surepass.app").strip().rstrip("/")
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = _urlreq.Request(
        f"{base}{path}", data=body, method=method,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with _urlreq.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
    except _urlerr.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="ignore") if hasattr(exc, "read") else ""
        try:
            parsed = json.loads(raw or "{}")
        except Exception:
            parsed = {}
        message = parsed.get("message") or f"Verification failed ({exc.code})"
        # Shown in the server terminal / Vercel logs so you can see exactly what Surepass said.
        logger.warning("Surepass %s %s failed: HTTP %s | %s | %s", method, path, exc.code, parsed.get("message_code") or "", message)
        if exc.code in (401, 403):
            raise HTTPException(status_code=503, detail="Verification is not available right now. Please try again later.")
        if exc.code >= 500 or str(parsed.get("message_code") or "").lower() == "backend_down":
            # The provider's own service (or the government source behind it) is down. Their raw
            # text ("Backend Down") is not shown to the user.
            raise HTTPException(status_code=503, detail="This service is temporarily down at the source. Please try again in a few minutes.")
        raise HTTPException(status_code=400, detail=message)
    except Exception as exc:
        logger.warning("Surepass %s %s unreachable: %s", method, path, type(exc).__name__)
        raise HTTPException(status_code=502, detail="Could not reach the verification service. Please try again.")
    try:
        parsed = json.loads(raw or "{}")
    except Exception:
        raise HTTPException(status_code=502, detail="Verification service sent an unreadable reply. Please try again.")
    if not parsed.get("success", False):
        logger.warning("Surepass %s %s returned success=false | %s | %s", method, path, parsed.get("message_code") or "", parsed.get("message") or "")
        raise HTTPException(status_code=400, detail=parsed.get("message") or "Verification failed")
    return parsed.get("data") or {}

# ----------------------------- Eligibility rules (admin only) --------------------------
def _num(value: Any, default: float) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return float(default)

_RULES_CACHE: Dict[str, Any] = {"at": 0.0, "value": None}

def get_eligibility_rules() -> Dict[str, Any]:
    # Read often (every KYC row), so keep it for 30 seconds; saving the rules clears it.
    if _RULES_CACHE["value"] is not None and time.time() - _RULES_CACHE["at"] < 30:
        return json.loads(json.dumps(_RULES_CACHE["value"]))
    saved = get_fallback_record(RULES_TABLE, RULES_ID) or {}
    rules = json.loads(json.dumps(DEFAULT_ELIGIBILITY_RULES))
    for group in ("mapped", "unmapped"):
        for key, default in rules[group].items():
            rules[group][key] = _num((saved.get(group) or {}).get(key, default), default)
    # Credit validity is now its own setting (default 30). An old saved value from when one number
    # covered both is kept for KYC only, so the 30-day credit rule applies straight away.
    if "kyc_valid_days" in saved:
        rules["credit_check_valid_days"] = int(_num(saved.get("credit_check_valid_days", 30), 30))
        rules["kyc_valid_days"] = int(_num(saved.get("kyc_valid_days", 365), 365))
    else:
        rules["credit_check_valid_days"] = 30
        rules["kyc_valid_days"] = 365
    rules["updated_at"] = saved.get("updated_at")
    _RULES_CACHE.update({"at": time.time(), "value": rules})
    return json.loads(json.dumps(rules))

def credit_rules_for(is_mapped: bool) -> Dict[str, Any]:
    return get_eligibility_rules()["mapped" if is_mapped else "unmapped"]

def get_credit_record(employee_id: str) -> Dict[str, Any]:
    return get_fallback_record(ELIGIBILITY_TABLE, f"elig_{employee_id}") or {}

def declared_salary_for(employee_id: str) -> float:
    """Monthly salary the employee typed in on the eligibility check (0 if none)."""
    return _num(get_credit_record(employee_id).get("declared_salary"), 0)

def _parse_when(value: Any) -> Optional[datetime]:
    text = str(value or "")
    if not text:
        return None
    try:
        when = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return when if when.tzinfo else when.replace(tzinfo=timezone.utc)
    except Exception:
        return None

def recheck_days() -> int:
    """How long a credit check (eligibility) stays valid. Default 30 days."""
    return int(get_eligibility_rules()["credit_check_valid_days"])

def kyc_recheck_days() -> int:
    """How long KYC (PAN, Aadhaar, selfie, bank) stays valid. Default 365 days (admin can change)."""
    return int(get_eligibility_rules()["kyc_valid_days"])

def is_older_than_recheck(value: Any, days: Optional[int] = None) -> bool:
    """True when a check / verification was done more than `days` ago (default: KYC days)."""
    when = _parse_when(value)
    limit = kyc_recheck_days() if days is None else days
    return when is None or datetime.now(timezone.utc) - when > timedelta(days=limit)

def credit_valid_until(rec: Dict[str, Any]) -> Optional[str]:
    when = _parse_when(rec.get("checked_at"))
    return (when + timedelta(days=recheck_days())).isoformat() if when else None

def _credit_expired(rec: Dict[str, Any]) -> bool:
    # Worked out from the check date and today's admin setting, so a change applies to everyone at once.
    return is_older_than_recheck(rec.get("checked_at"), recheck_days())

def evaluate_credit(score: Optional[int], salary_used: float, is_mapped: bool) -> Tuple[bool, List[str]]:
    rules = credit_rules_for(is_mapped)
    reasons: List[str] = []
    if score is None:
        reasons.append("No credit score was found for this PAN")
    elif score < rules["min_credit_score"]:
        reasons.append(f"Credit score {score} is below the required {int(rules['min_credit_score'])}")
    if not is_mapped and salary_used <= 0:
        reasons.append("Please enter your monthly salary")
    if rules["min_monthly_salary"] > 0 and salary_used < rules["min_monthly_salary"]:
        reasons.append(f"Monthly salary must be at least Rs. {rules['min_monthly_salary']:,.0f}")
    return (not reasons), reasons

def credit_eligibility_state(employee_id: str, is_mapped: bool) -> Dict[str, Any]:
    """Re-checks the saved result against today's admin rules, so rule changes apply straight away."""
    rec = get_credit_record(employee_id)
    if not rec.get("checked_at"):
        return {"done": False, "expired": False, "passed": False, "reason": "Please check your eligibility first"}
    if _credit_expired(rec):
        return {"done": True, "expired": True, "passed": False, "reason": "Your eligibility check has expired. Please check again."}
    employee = get_employee_for_access(employee_id) or {}
    salary_used = _num(employee.get("monthly_salary"), 0) or _num(rec.get("declared_salary"), 0)
    score = rec.get("credit_score")
    passed, reasons = evaluate_credit(int(score) if score is not None else None, salary_used, is_mapped)
    return {
        "done": True, "expired": False, "passed": passed, "credit_score": score,
        "reason": reasons[0] if reasons else "", "reasons": reasons,
    }

def credit_public(rec: Dict[str, Any], *, include_score: bool = True) -> Dict[str, Any]:
    if not rec.get("checked_at"):
        return {}
    out = {
        "checked_at": rec.get("checked_at"), "valid_until": credit_valid_until(rec), "expired": _credit_expired(rec),
        "declared_salary": rec.get("declared_salary") or 0, "salary_confirmed": bool(rec.get("salary_confirmed")),
        "pan_masked": ("XXXXX" + str(rec.get("pan") or "")[5:]) if rec.get("pan") else "",
        "first_name": rec.get("first_name", ""), "last_name": rec.get("last_name", ""),
    }
    if include_score:
        out["credit_score"] = rec.get("credit_score")
    return out

class EligibilityCheckRequest(BaseModel):
    # Name, PAN and mobile now come from the verified KYC + login mobile; these are only fallbacks.
    first_name: str = ""
    last_name: str = ""
    mobile: str = ""
    pan: str = ""
    company_name: str = ""
    monthly_salary: float = 0
    consent_credit_report: bool = False
    consent_terms: bool = False

class EligibilityRulesGroup(BaseModel):
    min_credit_score: Optional[float] = None
    min_monthly_salary: Optional[float] = None
    default_limit: Optional[float] = None

class EligibilityRulesUpdate(BaseModel):
    mapped: Optional[EligibilityRulesGroup] = None
    unmapped: Optional[EligibilityRulesGroup] = None
    credit_check_valid_days: Optional[int] = None
    kyc_valid_days: Optional[int] = None

# Text the credit bureau partner requires with every request. Sent server-side only, never shown in the app.
BUREAU_CONSENT_TEXT = (
    "We confirm and undertake that valid end-user consent has been obtained for fetching CRIF REPORT using "
    "MOBILE NUMBER, and that such consent remains active and unrevoked at the time of this request."
)
CREDIT_REPORT_TABLE = "credit_reports"

def _bureau_find_score(node: Any, depth: int = 0) -> Optional[int]:
    if depth > 8 or node is None:
        return None
    if isinstance(node, dict):
        for key, value in node.items():
            k = str(key).lower().replace("-", "_")
            if k in ("score_value", "credit_score", "creditscore", "score", "cibil_score", "bureau_score") and not isinstance(value, (dict, list)):
                digits_only = _re.sub(r"\D", "", str(value or ""))
                if digits_only and 300 <= int(digits_only) <= 900:
                    return int(digits_only)
        for value in node.values():
            found = _bureau_find_score(value, depth + 1)
            if found is not None:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _bureau_find_score(item, depth + 1)
            if found is not None:
                return found
    return None

def _bureau_pans(node: Any, found: Optional[set] = None, depth: int = 0) -> set:
    """Every PAN-looking value inside the report, to make sure it is this person's report."""
    found = set() if found is None else found
    if depth > 10:
        return found
    if isinstance(node, dict):
        for value in node.values():
            _bureau_pans(value, found, depth + 1)
    elif isinstance(node, list):
        for value in node:
            _bureau_pans(value, found, depth + 1)
    elif isinstance(node, str):
        for m in _re.findall(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b", node.upper()):
            found.add(m)
    return found

def _bureau_error(report: Dict[str, Any]) -> Optional[str]:
    data = report.get("data") if isinstance(report.get("data"), dict) else {}
    error_type = str(data.get("errorType") or "").strip()
    error_message = str(data.get("errorMessage") or "").strip()
    if report.get("error") is True:
        return error_message or error_type or "error"
    if error_type.upper() == "API_ERROR":
        return error_message or error_type
    if _re.search(r"no record found", error_message, _re.I):
        return error_message
    return None

def fetch_credit_report(first: str, last: str, mobile: str, pan: str) -> Dict[str, Any]:
    """One credit report pull for exactly this person (name + the mobile number they log in with).
    If the report carries PAN numbers, our verified PAN must be one of them, so a report can never be
    for someone else. Provider: CRIF_API_URL / CRIF_API_TOKEN (server only)."""
    token = os.environ.get("CRIF_API_TOKEN", "").strip()
    if not token:
        raise HTTPException(status_code=503, detail="Credit check is not set up yet. Please try again later.")
    url = os.environ.get("CRIF_API_URL", "").strip() or "https://bifrost.unifers.ai/enrich/get-crif-report"
    full_name = f"{first} {last}".strip()
    payload = {
        "Mobile_Number": mobile, "Full_Name": full_name,
        # field names are spelled the way the provider requires
        "Concent": "Y", "Concent_Text": BUREAU_CONSENT_TEXT,
    }
    req = _urlreq.Request(url, data=json.dumps(payload).encode("utf-8"), method="POST",
                          headers={"Content-Type": "application/json", "Authorization": token, "Accept": "application/json"})
    try:
        with _urlreq.urlopen(req, timeout=45) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
    except _urlerr.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="ignore") if hasattr(exc, "read") else ""
        try:
            parsed = json.loads(raw or "{}")
        except Exception:
            parsed = {}
        message = parsed.get("message") or parsed.get("errorMessage") or ""
        logger.warning("Credit report failed: HTTP %s | %s", exc.code, str(message)[:200])
        if exc.code in (401, 403):
            raise HTTPException(status_code=503, detail="Credit check is not available right now. Please try again later.")
        raise HTTPException(status_code=502, detail="Could not get your credit report right now. Please try again.")
    except Exception as exc:
        logger.warning("Credit report unreachable: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Could not reach the credit check service. Please try again.")
    try:
        report = json.loads(raw or "{}")
    except Exception:
        raise HTTPException(status_code=502, detail="The credit check sent an unreadable reply. Please try again.")
    if not isinstance(report, dict):
        report = {"result": report}
    problem = _bureau_error(report)
    if problem:
        logger.warning("Credit report: no usable report | %s", problem[:200])
        if _re.search(r"no record", problem, _re.I):
            raise HTTPException(status_code=400, detail="No credit history was found for your name and mobile number.")
        raise HTTPException(status_code=502, detail="Could not get your credit report right now. Please try again.")
    pans = _bureau_pans(report)
    if pan and pans and pan not in pans:
        logger.warning("Credit report PAN mismatch: asked %s***, report has %s", pan[:3], ",".join(p[:3] + "***" for p in list(pans)[:3]))
        raise HTTPException(status_code=400, detail="This credit report does not belong to your PAN. Please make sure the mobile number on your account is your own.")
    score = _bureau_find_score(report)
    ref = ""
    if isinstance(report.get("data"), dict):
        ref = str(report["data"].get("refId") or "")
    return {
        "credit_score": score, "credit_report_link": "", "bureau_client_id": ref or str(report.get("requestId") or ""),
        "bureau_name": full_name, "sandbox": False, "raw_report": report, "pan_in_report": bool(pan and pan in pans),
    }

def save_credit_report(owner_id: str, report: Dict[str, Any]) -> None:
    """Full report kept for admin only (never sent to employer or employee)."""
    try:
        text = json.dumps(report.get("raw_report") or {})
        if len(text) > 900_000:
            text = text[:900_000]
        save_fallback_record(CREDIT_REPORT_TABLE, {"id": f"crep_{owner_id}", "owner_id": owner_id,
                                                   "report_json": text, "saved_at": now_iso()})
    except Exception as exc:
        logger.warning("Could not save credit report: %s", exc)

@api_router.get("/eligibility/{employee_id}")
def eligibility_get(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    employee = get_employee_for_access(employee_id) or {}
    is_mapped = bool(employee.get("employer_id"))
    rec = get_credit_record(employee_id)
    state = credit_eligibility_state(employee_id, is_mapped)
    rules = credit_rules_for(is_mapped)
    return {
        "is_mapped": is_mapped,
        "salary_on_record": _num(employee.get("monthly_salary"), 0),
        "rules": {"min_credit_score": int(rules["min_credit_score"]), "min_monthly_salary": rules["min_monthly_salary"],
                  "credit_check_valid_days": get_eligibility_rules()["credit_check_valid_days"]},
        "state": state,
        "last_check": credit_public(rec),
        "prefill": {
            "first_name": rec.get("first_name") or str(employee.get("name") or "").split(" ")[0],
            "last_name": rec.get("last_name") or " ".join(str(employee.get("name") or "").split(" ")[1:]),
            "mobile": rec.get("mobile") or employee.get("mobile") or "",
            "pan": rec.get("pan") or get_kyc_record(employee_id).get("pan_number") or "",
            "monthly_salary": rec.get("declared_salary") or "",
        },
        "consent_text": CREDIT_CONSENT_TEXT,
        "kyc_complete": kyc_status_for(employee_id)["complete"],
    }

@api_router.post("/eligibility/{employee_id}/check")
def eligibility_check(employee_id: str, request: EligibilityCheckRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    if user.get("role") not in ("employee", "customer", "admin"):
        raise HTTPException(status_code=403, detail="Only the employee can run their own eligibility check")
    if not (request.consent_credit_report and request.consent_terms):
        raise HTTPException(status_code=400, detail="Please tick both consent boxes to continue")
    employee = get_employee_for_access(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    is_mapped = bool(employee.get("employer_id"))
    # The credit report is pulled ONLY for the verified person: PAN + name from the PAN check
    # (after Aadhaar and the selfie match), and the mobile number the account logs in with.
    assert_identity_verified(employee_id)
    kyc_now = get_kyc_record(employee_id)
    pan = str(kyc_now.get("pan_number") or "").upper()
    name_parts = str(kyc_now.get("pan_name") or "").split()
    first = name_parts[0] if name_parts else ""
    last = " ".join(name_parts[1:])
    mobile = normalize_mobile(employee.get("mobile") or kyc_now.get("phone") or "")
    if not first or not _re.match(PAN_PATTERN, pan):
        raise HTTPException(status_code=400, detail="Please verify your PAN first")
    if not valid_mobile(mobile):
        raise HTTPException(status_code=400, detail="Your account has no valid mobile number. Please contact support.")
    if request.company_name.strip() and not kyc_now.get("company_name"):
        kyc_now["company_name"] = request.company_name.strip()[:120]
        save_kyc_record(kyc_now)
    declared = round(max(0.0, float(request.monthly_salary or 0)), 2)
    if declared > 1_00_00_000:
        raise HTTPException(status_code=400, detail="Please enter your monthly salary, not yearly")
    if not is_mapped and declared <= 0:
        raise HTTPException(status_code=400, detail="Please enter your monthly salary")
    rules_all = get_eligibility_rules()
    rec = get_credit_record(employee_id)
    last_pull = _parse_when(rec.get("checked_at"))
    reuse = (
        last_pull is not None and rec.get("credit_score") is not None
        and rec.get("pan") == pan and rec.get("mobile") == mobile
        and str(rec.get("first_name") or "").upper() == first.upper() and str(rec.get("last_name") or "").upper() == last.upper()
        and datetime.now(timezone.utc) - last_pull <= timedelta(hours=CREDIT_REUSE_HOURS)
    )
    if reuse:
        score = int(rec["credit_score"])
        checked_at, valid_until = rec["checked_at"], rec.get("valid_until")
    else:
        report = fetch_credit_report(first, last, mobile, pan)
        score = report["credit_score"]
        checked_at = now_iso()
        valid_until = (datetime.utcnow() + timedelta(days=rules_all["credit_check_valid_days"])).isoformat()  # for reference
        rec["credit_report_link"] = report["credit_report_link"]  # shown to admin only
        rec["bureau_client_id"] = report["bureau_client_id"]
        rec["sandbox"] = False
        rec["pan_in_report"] = report.get("pan_in_report", False)
        save_credit_report(employee_id, report)
    salary_used = _num(employee.get("monthly_salary"), 0) or declared
    passed, reasons = evaluate_credit(score, salary_used, is_mapped)
    if declared != _num(rec.get("declared_salary"), -1):
        rec["salary_confirmed"] = False  # a new salary has to be confirmed again
    rec.update({
        "id": f"elig_{employee_id}", "employee_id": employee_id,
        "first_name": first, "last_name": last, "mobile": mobile, "pan": pan,
        "credit_score": score, "declared_salary": declared, "is_mapped": is_mapped,
        "passed": passed, "reasons": reasons, "checked_at": checked_at, "valid_until": valid_until,
        "consent_text": CREDIT_CONSENT_TEXT, "consent_at": now_iso(), "updated_at": now_iso(),
    })
    save_fallback_record(ELIGIBILITY_TABLE, rec)
    # PAN from the eligibility check is pre-filled in KYC.
    kyc = get_kyc_record(employee_id)
    if kyc.get("pan_number") != pan:
        if kyc.get("pan_number"):
            reset_kyc_identity(kyc)  # new PAN on the eligibility check -> redo KYC for that person
        kyc["pan_number"] = pan
        save_kyc_record(kyc)
    if not kyc.get("phone"):
        kyc["phone"] = mobile
        save_kyc_record(kyc)
    return {
        "success": True, "passed": passed, "reasons": reasons, "credit_score": score,
        "min_credit_score": int(credit_rules_for(is_mapped)["min_credit_score"]),
        "reused_recent_check": reuse, "last_check": credit_public(rec),
        "valid_days": recheck_days(),
    }

@api_router.get("/admin/eligibility-rules")
def admin_get_eligibility_rules(user: Dict[str, Any] = Depends(require_admin)):
    platform = get_platform_settings()
    return {
        "rules": get_eligibility_rules(),
        "mapped_limits": {
            "max_salary_percentage": platform.get("max_salary_percentage"),
            "min_early_salary_amount": platform.get("min_early_salary_amount"),
            "max_early_salary_amount": platform.get("max_early_salary_amount"),
            "max_withdrawals_per_month": platform.get("max_withdrawals_per_month"),
        },
    }

@api_router.put("/admin/eligibility-rules")
def admin_update_eligibility_rules(request: EligibilityRulesUpdate, user: Dict[str, Any] = Depends(require_admin)):
    current = get_eligibility_rules()
    saved = {"mapped": dict(current["mapped"]), "unmapped": dict(current["unmapped"]),
             "credit_check_valid_days": current["credit_check_valid_days"], "kyc_valid_days": current["kyc_valid_days"]}
    for group in ("mapped", "unmapped"):
        incoming = getattr(request, group)
        if not incoming:
            continue
        if incoming.min_credit_score is not None:
            if not 300 <= incoming.min_credit_score <= 900:
                raise HTTPException(status_code=400, detail="Credit score must be between 300 and 900")
            saved[group]["min_credit_score"] = int(incoming.min_credit_score)
        if incoming.min_monthly_salary is not None:
            if incoming.min_monthly_salary < 0 or incoming.min_monthly_salary > 1_00_00_000:
                raise HTTPException(status_code=400, detail="Minimum salary must be between 0 and 1,00,00,000")
            saved[group]["min_monthly_salary"] = round(float(incoming.min_monthly_salary), 2)
        if group == "unmapped" and incoming.default_limit is not None:
            if incoming.default_limit < 0 or incoming.default_limit > 1_00_00_000:
                raise HTTPException(status_code=400, detail="Default limit must be between 0 and 1,00,00,000")
            saved[group]["default_limit"] = round(float(incoming.default_limit), 2)
    if request.credit_check_valid_days is not None:
        if not 1 <= request.credit_check_valid_days <= 365:
            raise HTTPException(status_code=400, detail="Credit check validity must be 1 to 365 days")
        saved["credit_check_valid_days"] = int(request.credit_check_valid_days)
    if request.kyc_valid_days is not None:
        if not 1 <= request.kyc_valid_days <= 365:
            raise HTTPException(status_code=400, detail="KYC validity must be 1 to 365 days")
        saved["kyc_valid_days"] = int(request.kyc_valid_days)
    save_fallback_record(RULES_TABLE, {"id": RULES_ID, **saved, "updated_at": now_iso(), "updated_by": user.get("sub")})
    _RULES_CACHE.update({"at": 0.0, "value": None})
    return {"success": True, "rules": get_eligibility_rules()}

@api_router.get("/admin/eligibility-results")
def admin_eligibility_results(user: Dict[str, Any] = Depends(require_admin)):
    employees = supabase.table('users').select('name,email,mobile,employee_id,employer_id,employer_name,monthly_salary').eq('role', 'employee').execute().data or []
    records = {r.get("employee_id"): r for r in list_fallback_records_by_type(ELIGIBILITY_TABLE)}
    rows = []
    for emp in employees:
        eid = emp.get("employee_id")
        if not eid:
            continue
        mapped = bool(emp.get("employer_id"))
        rec = records.get(eid) or {}
        state = {"done": False, "passed": False, "reason": "Not checked yet"}
        if rec.get("checked_at"):
            salary_used = _num(emp.get("monthly_salary"), 0) or _num(rec.get("declared_salary"), 0)
            score = rec.get("credit_score")
            passed, reasons = evaluate_credit(int(score) if score is not None else None, salary_used, mapped)
            expired = _credit_expired(rec)
            state = {"done": True, "passed": passed and not expired, "expired": expired,
                     "reason": "Expired" if expired else (reasons[0] if reasons else "")}
        rows.append({
            "employee_id": eid, "name": emp.get("name", ""), "email": emp.get("email", ""),
            "is_mapped": mapped, "employer_name": emp.get("employer_name") or "",
            "salary_on_record": _num(emp.get("monthly_salary"), 0),
            "check": credit_public(rec), "state": state,
            "credit_report_link": rec.get("credit_report_link") or "",
            # admin only: lets the admin run a fresh check for this employee from the Employees tab
            "prefill": {
                "first_name": rec.get("first_name") or str(emp.get("name") or "").split(" ")[0],
                "last_name": rec.get("last_name") or " ".join(str(emp.get("name") or "").split(" ")[1:]),
                "mobile": rec.get("mobile") or emp.get("mobile") or "",
                "pan": rec.get("pan") or "",
            },
        })
    rows.sort(key=lambda r: (not r["state"].get("done"), r["name"].lower()))
    return {"mapped": [r for r in rows if r["is_mapped"]], "unmapped": [r for r in rows if not r["is_mapped"]]}

ADMIN_CREDIT_TABLE = "admin_credit_checks"

class AdminCreditCheckRequest(BaseModel):
    first_name: str
    last_name: str = ""
    mobile: str
    pan: str = ""
    employee_id: Optional[str] = None

@api_router.post("/admin/credit-check")
def admin_credit_check(request: AdminCreditCheckRequest, user: Dict[str, Any] = Depends(require_admin)):
    """Admin pulls a fresh credit score for anyone, as often as needed. Saved in the admin's own log
    only: it never changes an employee's eligibility, so an employee's KYC always stays tied to the
    person who did that employee's own eligibility check."""
    pan = request.pan.strip().upper()
    if pan and not _re.match(PAN_PATTERN, pan):
        raise HTTPException(status_code=400, detail="PAN must look like ABCDE1234F")
    mobile = _re.sub(r"\D", "", request.mobile or "")[-10:]
    if len(mobile) != 10:
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit mobile number")
    if not request.first_name.strip():
        raise HTTPException(status_code=400, detail="Please enter the first name as on PAN")
    report = fetch_credit_report(request.first_name.strip(), request.last_name.strip(), mobile, pan)
    score = report["credit_score"]
    rules = get_eligibility_rules()
    def verdict(group: str) -> Dict[str, Any]:
        need = int(rules[group]["min_credit_score"])
        return {"min_credit_score": need, "passes_score": score is not None and score >= need}
    checked_at = now_iso()
    entry = {
        "id": f"admincc_{uuid.uuid4().hex[:16]}", "checked_at": checked_at, "checked_by": user.get("sub"),
        "first_name": request.first_name.strip(), "last_name": request.last_name.strip(), "mobile": mobile, "pan": pan,
        "employee_id": request.employee_id or "", "credit_score": score,
        "credit_report_link": report["credit_report_link"], "bureau_client_id": report["bureau_client_id"],
        "sandbox": False, "pan_in_report": report.get("pan_in_report", False),
    }
    save_fallback_record(ADMIN_CREDIT_TABLE, entry)
    save_credit_report(entry["id"], report)
    return {"success": True, **entry, "mapped": verdict("mapped"), "unmapped": verdict("unmapped")}

@api_router.get("/admin/credit-checks")
def admin_credit_checks(user: Dict[str, Any] = Depends(require_admin)):
    rows = list_fallback_records_by_type(ADMIN_CREDIT_TABLE)
    rows.sort(key=lambda r: str(r.get("checked_at") or ""), reverse=True)
    return {"checks": rows[:50]}

@api_router.get("/admin/integrations-status")
def admin_integrations_status(user: Dict[str, Any] = Depends(require_admin)):
    """Which verification services are switched on for this server (never shows any key)."""
    base = os.environ.get("SUREPASS_BASE_URL", "https://sandbox.surepass.app").strip().rstrip("/")
    return {
        "kyc_service_ready": bool(os.environ.get("SUREPASS_TOKEN", "").strip()),
        "kyc_service_mode": "test" if "sandbox" in base else "live",
        "credit_service_ready": bool(os.environ.get("CRIF_API_TOKEN", "").strip()),
        "face_check": face_engine_status(),
        "sms_ready": bool(sms_provider()),
        "email_ready": bool(os.environ.get("SMTP_HOST", "").strip() and os.environ.get("SMTP_FROM_EMAIL", "").strip()),
    }

# ----------------------------- Feature tips (remembered on the server) --------------------
class FeatureTipsState(BaseModel):
    enabled: bool = True
    seen: List[str] = []
    once: List[str] = []

@api_router.get("/me/feature-tips")
def get_feature_tips(user: Dict[str, Any] = Depends(require_user)):
    """Which first-time tips this user has already seen, so they never show again on any device."""
    rec = get_fallback_record("feature_tips", f"tips_{user.get('sub')}")
    if rec is None:
        # First time this account is seen by the tips system. It counts as a new user only when it has not
        # started KYC yet, so accounts that were already in use before tips existed never get the tour.
        new_account = False
        try:
            if user.get("role") == "employee" and user.get("employee_id"):
                k = get_fallback_record(KYC_TABLE, kyc_id(user.get("employee_id"))) or {}
                new_account = not any(k.get(f) for f in ("pan_verified", "aadhaar_verified", "selfie_verified", "bank_verified", "pan_number", "aadhaar_photo"))
        except Exception:
            new_account = False
        rec = {"id": f"tips_{user.get('sub')}", "user_id": user.get("sub"), "enabled": True, "seen": [], "once": [],
               "new_account": new_account, "first_seen_at": now_iso(), "updated_at": now_iso()}
        try:
            save_fallback_record("feature_tips", rec)
        except Exception as exc:
            logger.warning("feature tips record not saved: %s", exc)
    return {"enabled": rec.get("enabled", True) is not False, "seen": rec.get("seen") or [], "once": rec.get("once") or [],
            "new_account": bool(rec.get("new_account"))}

@api_router.put("/me/feature-tips")
def put_feature_tips(request: FeatureTipsState, user: Dict[str, Any] = Depends(require_user)):
    rec = get_fallback_record("feature_tips", f"tips_{user.get('sub')}") or {}
    seen = sorted(set((rec.get("seen") or []) + [str(x)[:80] for x in request.seen][:200]))
    once = sorted(set((rec.get("once") or []) + [str(x)[:80] for x in request.once][:200]))
    enabled = bool(request.enabled) and rec.get("enabled", True) is not False
    save_fallback_record("feature_tips", {"id": f"tips_{user.get('sub')}", "user_id": user.get("sub"),
                                          "enabled": enabled, "seen": seen, "once": once, "new_account": bool(rec.get("new_account")),
                                          "first_seen_at": rec.get("first_seen_at") or now_iso(), "updated_at": now_iso()})
    return {"success": True}

@api_router.post("/employer/employee-salary/{employee_id}/confirm")
def confirm_declared_salary(employee_id: str, user: Dict[str, Any] = Depends(require_employer_or_admin)):
    """Employer (own employees) or admin accepts the salary the employee entered. Optional for the employer."""
    assert_employee_access(employee_id, user)
    rec = get_credit_record(employee_id)
    declared = _num(rec.get("declared_salary"), 0)
    if declared <= 0:
        raise HTTPException(status_code=400, detail="This employee has not entered a salary")
    update_user_compatible({"monthly_salary": declared, "salary_missing": False}, lambda q: q.eq('employee_id', employee_id))
    rec["salary_confirmed"] = True
    rec["salary_confirmed_by"] = f"{user.get('role')}:{user.get('sub')}"
    rec["updated_at"] = now_iso()
    save_fallback_record(ELIGIBILITY_TABLE, rec)
    return {"success": True, "monthly_salary": declared}

# ----------------------------- Same-person checks -------------------------------------
# PAN is the anchor: the PAN used for the eligibility check must be the PAN verified in KYC,
# and the names on PAN, Aadhaar and the bank account (from the bank's own records) must match.
_NAME_TITLES = {"MR", "MRS", "MS", "MISS", "DR", "SHRI", "SMT", "KUMARI", "KUM", "SRI", "MD", "MOHD"}

def _name_tokens(name: Any) -> List[str]:
    words = _re.sub(r"[^A-Z ]", " ", str(name or "").upper()).split()
    return [w for w in words if w not in _NAME_TITLES]

def names_match(a: Any, b: Any) -> bool:
    """Lenient match for Indian names: order, initials, extra middle names and small spelling
    differences are fine (e.g. 'Rahul K Sharma' = 'SHARMA RAHUL KUMAR'), a different person is not."""
    ta, tb = _name_tokens(a), _name_tokens(b)
    if not ta or not tb:
        return False
    short, long_ = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    import difflib as _difflib
    def tok_ok(t: str, pool: List[str]) -> bool:
        for p in pool:
            if t == p:
                return True
            if len(t) == 1 and p.startswith(t) or len(p) == 1 and t.startswith(p):
                return True
            if len(t) >= 4 and len(p) >= 4 and _difflib.SequenceMatcher(None, t, p).ratio() >= 0.8:
                return True
        return False
    full = [t for t in short if len(t) > 1]
    if not full:
        return False
    hits = sum(1 for t in short if tok_ok(t, long_))
    # every word of the shorter name must be found, and at least one full word (not just initials)
    if hits == len(short) and any(tok_ok(t, long_) for t in full):
        return True
    return _difflib.SequenceMatcher(None, " ".join(sorted(ta)), " ".join(sorted(tb))).ratio() >= 0.85

def account_name_problem(pan_name: Any, account_name: Any) -> Optional[str]:
    """Stricter check for PAN vs the name the account was created with. A first name alone
    ('Rahul') is not enough to match a full PAN name ('RAHUL SHARMA'), so nobody can use
    someone else's PAN that only shares a first name."""
    acct = [t for t in _name_tokens(account_name) if len(t) > 1]
    pan_t = [t for t in _name_tokens(pan_name) if len(t) > 1]
    if not acct:
        return None
    if len(acct) < 2 and len(pan_t) >= 2:
        return ("Your account has only one name. Please ask your employer (or Advance Money support) to update "
                "your account to your full name as on PAN, then try again.")
    if not names_match(pan_name, account_name):
        return (f"The name on this PAN ({pan_name}) does not match the name on your account ({account_name}). "
                "Please use your own PAN.")
    return None

def recheck_kyc_after_rename(employee_id: str, new_name: Any) -> bool:
    """If an employer / admin renames the account after KYC and the new name no longer matches
    the verified PAN, KYC and the eligibility check have to be done again. Returns True if reset."""
    if not employee_id or not str(new_name or "").strip():
        return False
    rec = get_kyc_record(employee_id)
    if not rec.get("pan_name") or not account_name_problem(rec.get("pan_name"), new_name):
        return False
    reset_kyc_identity(rec)
    rec["reset_reason"] = "Account name changed and no longer matches the PAN"
    save_kyc_record(rec)
    credit = get_credit_record(employee_id)
    if credit.get("checked_at"):
        credit.update({"checked_at": None, "passed": False})
        save_fallback_record(ELIGIBILITY_TABLE, credit)
    logger.warning("KYC reset for %s: account renamed, name no longer matches PAN", employee_id)
    return True

def eligibility_name(employee_id: str) -> str:
    rec = get_credit_record(employee_id)
    return f"{rec.get('first_name') or ''} {rec.get('last_name') or ''}".strip()

def reset_kyc_identity(rec: Dict[str, Any]) -> None:
    """A different PAN means a different person: everything has to be verified again."""
    for key in ("pan_verified", "aadhaar_verified", "bank_verified", "selfie_verified"):
        rec[key] = False
    for key in ("pan_name", "aadhaar_name", "aadhaar_last4", "bank_verified_name", "pan_verified_at",
                "aadhaar_verified_at", "bank_verified_at", "selfie_verified_at", "face_match_confidence"):
        rec.pop(key, None)

# ----------------------------- KYC ----------------------------------------------------
def kyc_id(employee_id: str) -> str:
    return f"kyc_{employee_id}"

def kyc_doc_id(employee_id: str, doc_type: str) -> str:
    return f"kycdoc_{employee_id}_{doc_type}"

def kyc_prefill(employee: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "phone": employee.get("mobile") or "",
        "company_name": employee.get("employer_name") or employee.get("company_name") or "",
        "bank_account_number": employee.get("bank_account") or "",
        "bank_name": employee.get("bank_name") or "",
        "bank_ifsc": employee.get("ifsc_code") or "",
        "bank_holder_name": employee.get("name") or "",
        "is_mapped": bool(employee.get("employer_id")),
    }

def kyc_missing(rec: Dict[str, Any]) -> List[str]:
    # KYC has to be redone every N days (admin setting, default 45), like the eligibility check.
    missing: List[str] = []
    if not rec.get("pan_verified"):
        missing.append("PAN verification")
    elif is_older_than_recheck(rec.get("pan_verified_at")):
        missing.append("PAN verification (expired, please verify again)")
    if not rec.get("aadhaar_verified"):
        missing.append("Aadhaar verification")
    elif is_older_than_recheck(rec.get("aadhaar_verified_at")):
        missing.append("Aadhaar verification (expired, please verify again)")
    if not rec.get("selfie_verified"):
        missing.append("Selfie (face match with Aadhaar)")
    elif is_older_than_recheck(rec.get("selfie_verified_at")):
        missing.append("Selfie (expired, please take it again)")
    return missing

def bank_missing(rec: Dict[str, Any]) -> List[str]:
    """Where the money goes. Needed after the eligibility check, before applying."""
    missing: List[str] = []
    if not rec.get("bank_verified"):
        missing.append("Bank account verification")
    elif is_older_than_recheck(rec.get("bank_verified_at")):
        missing.append("Bank account verification (expired, please verify again)")
    for doc_type, label in KYC_DOC_TYPES.items():
        if not rec.get(f"has_{doc_type}_doc"):
            missing.append(label)
        elif is_older_than_recheck(rec.get(f"{doc_type}_doc_at")):
            missing.append(f"{label} (expired, please upload again)")
    return missing

def kyc_valid_until(rec: Dict[str, Any]) -> Optional[str]:
    times = [_parse_when(rec.get(k)) for k in ("pan_verified_at", "aadhaar_verified_at", "selfie_verified_at")]
    if any(t is None for t in times):
        return None
    return (min(times) + timedelta(days=kyc_recheck_days())).isoformat()

def kyc_status_of(rec: Dict[str, Any]) -> str:
    # No manual review any more: KYC is verified as soon as the API checks pass and the bank proof is in.
    return "verified" if not kyc_missing(rec) else "incomplete"

def get_kyc_record(employee_id: str) -> Dict[str, Any]:
    rec = get_fallback_record(KYC_TABLE, kyc_id(employee_id)) or {}
    rec.setdefault("id", kyc_id(employee_id))
    rec.setdefault("employee_id", employee_id)
    rec["status"] = kyc_status_of(rec)
    return rec

def aadhaar_photo_saved(rec: Dict[str, Any]) -> bool:
    employee_id = rec.get("employee_id")
    if not employee_id:
        return False
    doc = get_fallback_record(KYC_DOC_TABLE, kyc_doc_id(employee_id, "aadhaar_photo")) or {}
    return bool(doc.get("file_base64"))

def kyc_public(rec: Dict[str, Any]) -> Dict[str, Any]:
    out = {k: v for k, v in rec.items() if not k.startswith("_")}
    # True when Aadhaar is verified but its photo is missing (e.g. verified with an older app version):
    # the employee must verify Aadhaar again before the selfie can be matched.
    out["needs_aadhaar_photo"] = bool(rec.get("aadhaar_verified") and not rec.get("selfie_verified") and not aadhaar_photo_saved(rec))
    acct = str(rec.get("bank_account_number") or "")
    out["bank_account_masked"] = ("XXXX" + acct[-4:]) if len(acct) > 4 else acct
    out["aadhaar_masked"] = f"XXXX XXXX {rec.get('aadhaar_last4')}" if rec.get("aadhaar_last4") else ""
    out["status"] = kyc_status_of(rec)
    out["missing"] = kyc_missing(rec)
    out["complete"] = not out["missing"]
    out["verified"] = out["status"] == "verified"
    out["valid_until"] = kyc_valid_until(rec) if out["verified"] else None
    out["expired_items"] = [m for m in out["missing"] if "expired" in m]
    out["recheck_days"] = kyc_recheck_days()
    out["bank_missing"] = bank_missing(rec)
    out["bank_complete"] = not out["bank_missing"]
    return out

def save_kyc_record(rec: Dict[str, Any], **_ignored: Any) -> Dict[str, Any]:
    rec["updated_at"] = now_iso()
    rec.setdefault("created_at", rec["updated_at"])
    was = rec.get("status")
    rec["status"] = kyc_status_of(rec)
    if rec["status"] == "verified" and was != "verified":
        rec["verified_at"] = rec["updated_at"]
    save_fallback_record(KYC_TABLE, rec)
    return rec

def kyc_status_for(employee_id: str) -> Dict[str, Any]:
    rec = get_kyc_record(employee_id)
    return {"status": rec["status"], "complete": not kyc_missing(rec), "missing": kyc_missing(rec),
            "bank_complete": not bank_missing(rec), "bank_missing": bank_missing(rec)}

class KycDetailsRequest(BaseModel):
    phone: str = ""
    company_name: str = ""
    bank_account_number: str = ""
    bank_ifsc: str = ""
    bank_holder_name: str = ""
    bank_name: str = ""

class KycPanRequest(BaseModel):
    pan_number: str
    consent: Optional[bool] = None  # the KYC consent tick in the app

class KycDocumentRequest(BaseModel):
    doc_type: str
    file_base64: str
    file_name: str = ""
    mime_type: str = "image/jpeg"

class EmployeeLimitRequest(BaseModel):
    limit: float

def assert_kyc_editor(employee_id: str, user: Dict[str, Any]) -> None:
    """Only the employee (or admin) can change KYC. Employers can only view it."""
    assert_employee_access(employee_id, user)
    if user.get("role") == "employer":
        raise HTTPException(status_code=403, detail="Only the employee can change their KYC.")

def assert_eligibility_passed(employee_id: str) -> None:
    employee = get_employee_for_access(employee_id) or {}
    state = credit_eligibility_state(employee_id, bool(employee.get("employer_id")))
    if not state["passed"]:
        raise HTTPException(status_code=400, detail="Please check your eligibility first.")

def assert_identity_verified(employee_id: str) -> None:
    missing = kyc_missing(get_kyc_record(employee_id))
    if missing:
        raise HTTPException(status_code=400, detail=f"Please finish verification first: {', '.join(missing)}")

@api_router.get("/kyc/{employee_id}")
def kyc_get(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    employee = get_employee_for_access(employee_id) or {}
    is_mapped = bool(employee.get("employer_id"))
    state = credit_eligibility_state(employee_id, is_mapped)
    rules = credit_rules_for(is_mapped)
    rec = get_credit_record(employee_id)
    mobile = normalize_mobile(employee.get("mobile") or "")
    return {"kyc": kyc_public(get_kyc_record(employee_id)), "prefill": kyc_prefill(employee),
            "eligibility_passed": state["passed"], "eligibility_reason": state.get("reason", ""),
            "eligibility": {**state, "last_check": credit_public(rec)},
            "rules": {"min_credit_score": int(rules["min_credit_score"]), "min_monthly_salary": rules["min_monthly_salary"],
                      "credit_check_valid_days": recheck_days()},
            "is_mapped": is_mapped, "salary_on_record": _num(employee.get("monthly_salary"), 0),
            "declared_salary": rec.get("declared_salary") or 0,
            "mobile_masked": f"+91 XXXXXX{mobile[-4:]}" if mobile else "",
            "consent_text": CREDIT_CONSENT_TEXT}

@api_router.post("/kyc/{employee_id}")
def kyc_save_details(employee_id: str, request: KycDetailsRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_kyc_editor(employee_id, user)
    rec = get_kyc_record(employee_id)
    phone = _re.sub(r"\D", "", request.phone or "")[-10:]
    if request.phone:
        if len(phone) != 10 or phone[0] not in "6789":
            raise HTTPException(status_code=400, detail="Please enter a valid 10-digit mobile number")
        rec["phone"] = phone
    if request.company_name.strip():
        rec["company_name"] = request.company_name.strip()[:120]
    elig_mobile = str(get_credit_record(employee_id).get("mobile") or "")
    if request.phone and elig_mobile and phone != elig_mobile:
        raise HTTPException(status_code=400, detail="Please use the same mobile number you used for the eligibility check")
    acct = _re.sub(r"\D", "", request.bank_account_number or "")
    if request.bank_account_number:
        if not 9 <= len(acct) <= 18:
            raise HTTPException(status_code=400, detail="Bank account number must be 9 to 18 digits")
        if rec.get("bank_account_number") and rec.get("bank_account_number") != acct:
            rec["has_bank_doc"] = False  # new account -> new passbook / cheque photo needed
            rec["bank_verified"] = False  # and the new account has to be verified again
        rec["bank_account_number"] = acct
    ifsc = (request.bank_ifsc or "").strip().upper()
    if ifsc:
        if not _re.match(IFSC_PATTERN, ifsc):
            raise HTTPException(status_code=400, detail="IFSC must look like SBIN0001234")
        if rec.get("bank_ifsc") and rec.get("bank_ifsc") != ifsc:
            rec["bank_verified"] = False
        rec["bank_ifsc"] = ifsc
    if request.bank_holder_name.strip() and not rec.get("bank_verified"):
        rec["bank_holder_name"] = request.bank_holder_name.strip()[:120]  # after verification the bank's name is kept
    if request.bank_name.strip():
        rec["bank_name"] = request.bank_name.strip()[:120]
    rec = save_kyc_record(rec)
    return {"success": True, "kyc": kyc_public(rec)}

@api_router.post("/kyc/{employee_id}/verify-pan")
def kyc_verify_pan(employee_id: str, request: KycPanRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_kyc_editor(employee_id, user)
    pan = (request.pan_number or "").strip().upper()
    if not _re.match(PAN_PATTERN, pan):
        raise HTTPException(status_code=400, detail="PAN must look like ABCDE1234F")
    # Surepass has more than one PAN product; use whichever one is enabled on the account.
    data: Dict[str, Any] = {}
    last_error: Optional[HTTPException] = None
    for path in ("/api/v1/pan/pan", "/api/v1/pan/pan-comprehensive", "/api/v1/pan/pan-adv"):
        try:
            data = surepass_call("POST", path, {"id_number": pan})
            last_error = None
            break
        except HTTPException as exc:
            last_error = exc
            if exc.status_code == 400 and "invalid" in str(exc.detail).lower():
                break  # the PAN itself is wrong; no point trying other products
    if last_error is not None:
        raise last_error
    pan_name = str(data.get("full_name") or data.get("name") or "").strip()
    account_name = str((get_employee_for_access(employee_id) or {}).get("name") or "").strip()
    if not pan_name:
        raise HTTPException(status_code=400, detail="Could not read the name on this PAN. Please check the PAN number.")
    problem = account_name_problem(pan_name, account_name) if account_name else None
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    rec = get_kyc_record(employee_id)
    # Once a PAN is verified it is locked to this account: the employee can renew it with the
    # SAME PAN, but only admin can change it to a different one (Admin -> KYC -> Edit details).
    if rec.get("pan_number") and rec.get("pan_number") != pan and rec.get("pan_name") and user.get("role") != "admin":
        raise HTTPException(status_code=400, detail=f"Your KYC is already saved with PAN {rec['pan_number'][:2]}XXXXX{rec['pan_number'][-3:]}. "
                                                    "To change it, please contact Advance Money support.")
    if rec.get("pan_number") and rec.get("pan_number") != pan:
        reset_kyc_identity(rec)
        # a different person: the old credit check no longer counts
        old = get_credit_record(employee_id)
        if old.get("checked_at"):
            old["checked_at"] = None
            old["passed"] = False
            save_fallback_record(ELIGIBILITY_TABLE, old)
    if request.consent is False:
        raise HTTPException(status_code=400, detail="Please tick the consent box to continue")
    rec.update({"pan_number": pan, "pan_verified": True, "pan_name": pan_name, "pan_verified_at": now_iso()})
    if request.consent:
        rec["kyc_consent_at"] = now_iso()
    rec = save_kyc_record(rec)
    return {"success": True, "kyc": kyc_public(rec)}

@api_router.post("/kyc/{employee_id}/digilocker/start")
def kyc_digilocker_start(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    """Starts Aadhaar verification. The app opens the returned link; the employee signs in to DigiLocker."""
    assert_kyc_editor(employee_id, user)
    if not get_kyc_record(employee_id).get("pan_verified"):
        raise HTTPException(status_code=400, detail="Please verify your PAN first")
    data = surepass_call("POST", "/api/v1/digilocker/initialize", {"data": {"signup_flow": True}})
    client_id = data.get("client_id") or ""
    url = data.get("url") or ""
    if not client_id or not url:
        raise HTTPException(status_code=502, detail="Could not start Aadhaar verification. Please try again.")
    rec = get_kyc_record(employee_id)
    rec["_digilocker_client_id"] = client_id
    rec["_digilocker_started_at"] = now_iso()
    save_fallback_record(KYC_TABLE, rec)
    return {"success": True, "url": url, "expiry_seconds": data.get("expiry_seconds") or 600}

_PHOTO_KEYS = ("profile_image", "photo", "image", "pht", "photo_base64", "profile_photo", "aadhaar_photo", "face_image")

def _looks_like_image_b64(value: Any) -> bool:
    text = str(value or "").split(",")[-1].strip()
    if len(text) < 1000:
        return False
    head = text[:16]
    # JPEG (/9j/), PNG (iVBOR), JPEG 2000 (AAAADGpQ / /0//)
    return head.startswith(("/9j/", "iVBOR", "AAAADGpQ", "/0//")) or bool(_re.match(r"^[A-Za-z0-9+/=\s]+$", text[:200]))

def find_aadhaar_photo(node: Any, depth: int = 0) -> str:
    """The Aadhaar photo is usually aadhaar_xml_data.profile_image, but look everywhere to be safe."""
    if depth > 6 or node is None:
        return ""
    if isinstance(node, dict):
        for key in _PHOTO_KEYS:
            for k, v in node.items():
                if str(k).lower() == key and _looks_like_image_b64(v):
                    return str(v).split(",")[-1].strip()
        for v in node.values():
            found = find_aadhaar_photo(v, depth + 1)
            if found:
                return found
    elif isinstance(node, list):
        for v in node:
            found = find_aadhaar_photo(v, depth + 1)
            if found:
                return found
    return ""

@api_router.post("/kyc/{employee_id}/digilocker/complete")
def kyc_digilocker_complete(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    """Called when the employee comes back from DigiLocker. Keeps only the name and the last 4 Aadhaar digits."""
    assert_kyc_editor(employee_id, user)
    rec = get_kyc_record(employee_id)
    client_id = rec.get("_digilocker_client_id")
    if not client_id:
        raise HTTPException(status_code=400, detail="Please start Aadhaar verification first")
    try:
        data = surepass_call("GET", f"/api/v1/digilocker/download-aadhaar/{client_id}")
    except HTTPException as exc:
        if exc.status_code == 400:
            raise HTTPException(status_code=400, detail="Aadhaar verification is not finished yet. Please complete it, then tap 'I've finished'.")
        raise
    xml = data.get("aadhaar_xml_data") or {}
    digits = _re.sub(r"\D", "", str(xml.get("masked_aadhaar") or xml.get("aadhaar_number") or ""))
    aadhaar_name = str(xml.get("full_name") or "").strip()
    reference = rec.get("pan_name") or eligibility_name(employee_id)
    if not aadhaar_name or not names_match(aadhaar_name, reference):
        rec.pop("_digilocker_client_id", None)
        save_fallback_record(KYC_TABLE, rec)
        raise HTTPException(status_code=400, detail=f"The name on this Aadhaar ({aadhaar_name or 'not found'}) does not match the name on your PAN ({reference}). Please use your own Aadhaar.")
    rec.update({
        "aadhaar_verified": True, "aadhaar_last4": digits[-4:] if len(digits) >= 4 else "",
        "aadhaar_name": xml.get("full_name") or "", "aadhaar_verified_at": now_iso(),
        "selfie_verified": False,  # a new Aadhaar needs a new selfie match
    })
    rec.pop("_digilocker_client_id", None)
    # Aadhaar photo is kept privately only until the selfie is matched with it.
    photo = find_aadhaar_photo(data)
    if not photo:
        logger.warning("Aadhaar reply had no photo. Keys: %s | xml keys: %s",
                       sorted(list(data.keys()))[:30], sorted(list(xml.keys()))[:40] if isinstance(xml, dict) else type(xml).__name__)
    if photo:
        save_fallback_record(KYC_DOC_TABLE, {"id": kyc_doc_id(employee_id, "aadhaar_photo"), "employee_id": employee_id,
                                             "doc_type": "aadhaar_photo", "mime_type": "image/jpeg", "file_base64": photo,
                                             "updated_at": now_iso()})
    rec["has_aadhaar_photo"] = bool(photo)
    rec = save_kyc_record(rec)
    return {"success": True, "kyc": kyc_public(rec)}

class KycSelfieRequest(BaseModel):
    file_base64: str                    # looking straight at the camera
    file2_base64: Optional[str] = None  # head turned a little (liveness)
    mime_type: str = "image/jpeg"

def _multipart(fields: Dict[str, Tuple[str, bytes, str]]) -> Tuple[bytes, str]:
    boundary = f"----advpay{uuid.uuid4().hex}"
    parts: List[bytes] = []
    for name, (filename, content, mime) in fields.items():
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{filename}\"\r\nContent-Type: {mime}\r\n\r\n".encode())
        parts.append(content)
        parts.append(b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"

def surepass_face_match(selfie: bytes, id_photo: bytes) -> Dict[str, Any]:
    token = os.environ.get("SUREPASS_TOKEN", "").strip()
    if not token:
        raise HTTPException(status_code=503, detail="Verification service is not set up yet. Please try again later.")
    base = os.environ.get("SUREPASS_BASE_URL", "https://sandbox.surepass.app").strip().rstrip("/")
    body, ctype = _multipart({"selfie": ("selfie.jpg", selfie, "image/jpeg"), "id_card": ("aadhaar.jpg", id_photo, "image/jpeg")})
    req = _urlreq.Request(f"{base}/api/v1/face/face-match", data=body, method="POST",
                          headers={"Authorization": f"Bearer {token}", "Content-Type": ctype, "Accept": "application/json"})
    try:
        with _urlreq.urlopen(req, timeout=50) as resp:
            parsed = json.loads(resp.read().decode("utf-8", errors="ignore") or "{}")
    except _urlerr.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="ignore") if hasattr(exc, "read") else ""
        try:
            parsed = json.loads(raw or "{}")
        except Exception:
            parsed = {}
        logger.warning("Surepass face-match failed: HTTP %s | %s", exc.code, parsed.get("message") or "")
        raise HTTPException(status_code=400 if exc.code < 500 else 502, detail=parsed.get("message") or f"Face check failed ({exc.code})")
    except Exception as exc:
        logger.warning("Surepass face-match unreachable: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Could not reach the verification service. Please try again.")
    if not parsed.get("success", False):
        raise HTTPException(status_code=400, detail=parsed.get("message") or "Face check failed")
    return parsed.get("data") or {}

# ----------------------------- Face check (free, runs on our own server) -----------------
# Two free OpenCV models in backend/models (no API, no per-check cost):
#   YuNet  (face_detection_yunet_2023mar.onnx)   finds the face and 5 points (eyes, nose, mouth)
#   SFace  (face_recognition_sface_2021dec.onnx) gives a "same person?" score between two faces
# Liveness: two selfies, one looking straight and one with the head turned, of the same face.
def _find_model_dir() -> Path:
    # The models live in face-service/models (used on Vercel by the separate face service).
    # On the laptop the server reads them from there too; backend/models also works.
    here = Path(__file__).resolve().parent
    for folder in (here / "models", here.parent / "face-service" / "models"):
        if (folder / os.environ.get("FACE_REC_MODEL", "face_recognition_sface_2021dec.onnx")).exists():
            return folder
    return here.parent / "face-service" / "models"

FACE_MODEL_DIR = _find_model_dir()
# On Vercel the main server is too big to also hold OpenCV (500 MB limit), so the check runs in
# a separate small Vercel project (face-service). Set FACE_SERVICE_URL + FACE_SERVICE_SECRET there.
FACE_SERVICE_URL = os.environ.get("FACE_SERVICE_URL", "").strip()
FACE_DET_FILE = os.environ.get("FACE_DET_MODEL", "face_detection_yunet_2023mar.onnx")
FACE_REC_FILE = os.environ.get("FACE_REC_MODEL", "face_recognition_sface_2021dec.onnx")
# "Same person" lines for OpenCV SFace (cosine score, higher = more alike).
# Selfie vs Aadhaar: the Aadhaar photo is small, printed and often years old, so the line is a bit
# lower than OpenCV's 0.363 for two fresh photos. Both can be changed with Vercel env variables.
FACE_ID_MATCH_SCORE = float(os.environ.get("FACE_ID_MATCH_SCORE", "0.30"))
FACE_SELFIE_PAIR_SCORE = float(os.environ.get("FACE_SELFIE_PAIR_SCORE", "0.30"))
_FACE: Dict[str, Any] = {"rec": None, "error": None}

def _face_libs():
    try:
        import cv2  # type: ignore
        import numpy as np  # type: ignore
        return cv2, np
    except Exception:
        return None, None

def face_engine_status() -> str:
    if FACE_SERVICE_URL:
        try:
            with _urlreq.urlopen(_urlreq.Request(FACE_SERVICE_URL, method="GET"), timeout=15) as resp:
                status = json.loads(resp.read().decode() or "{}").get("status", "")
            return "ready" if status == "ready" else f"face service: {status or 'no answer'}"
        except Exception as exc:
            return f"face service not reachable ({type(exc).__name__})"
    cv2, _ = _face_libs()
    if cv2 is None:
        return "opencv not installed"
    missing = [f for f in (FACE_DET_FILE, FACE_REC_FILE) if not (FACE_MODEL_DIR / f).exists()]
    if missing:
        return "model files missing in face-service/models"
    if (FACE_MODEL_DIR / FACE_REC_FILE).stat().st_size < 1_000_000:  # a broken / pointer download
        return "face model file is broken, download it again"
    return "ready"

def _face_recognizer():
    cv2, _ = _face_libs()
    if _FACE["rec"] is None:
        _FACE["rec"] = cv2.FaceRecognizerSF.create(str(FACE_MODEL_DIR / FACE_REC_FILE), "")
    return _FACE["rec"]

def _face_image(raw: bytes):
    cv2, np = _face_libs()
    img = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return None
    h, w = img.shape[:2]
    biggest = max(h, w)
    if biggest > 1280:  # phone photos: smaller is faster and just as accurate
        scale = 1280.0 / biggest
        img = cv2.resize(img, (int(w * scale), int(h * scale)))
    elif biggest < 400:  # the Aadhaar photo is tiny: enlarge so the face can be found
        scale = 400.0 / biggest
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
    return img

def _faces(img, threshold: float = 0.7):
    cv2, np = _face_libs()
    h, w = img.shape[:2]
    det = cv2.FaceDetectorYN.create(str(FACE_MODEL_DIR / FACE_DET_FILE), "", (w, h), threshold, 0.3, 5000)
    det.setInputSize((w, h))
    _, found = det.detect(img)
    if found is None:
        return []
    return sorted([f for f in found], key=lambda f: float(f[2] * f[3]), reverse=True)

def _yaw(face) -> float:
    """How far the head is turned: about 0 looking straight, bigger when turned (either side)."""
    rex, rey, lex, ley, nx = float(face[4]), float(face[5]), float(face[6]), float(face[7]), float(face[8])
    eye_gap = max(1.0, ((lex - rex) ** 2 + (ley - rey) ** 2) ** 0.5)
    return abs(nx - (rex + lex) / 2.0) / eye_gap

def _feature(img, face):
    rec = _face_recognizer()
    return rec.feature(rec.alignCrop(img, face))

def remote_face_check(selfie_b64: str, id_b64: str, turned_b64: str) -> Dict[str, Any]:
    body = json.dumps({"selfie": selfie_b64, "id_photo": id_b64, "turned": turned_b64}).encode()
    req = _urlreq.Request(FACE_SERVICE_URL, data=body, method="POST", headers={
        "Content-Type": "application/json", "x-face-secret": os.environ.get("FACE_SERVICE_SECRET", "")})
    try:
        with _urlreq.urlopen(req, timeout=40) as resp:
            return json.loads(resp.read().decode() or "{}")
    except _urlerr.HTTPError as exc:
        detail = exc.read().decode(errors="ignore")[:300] if hasattr(exc, "read") else ""
        logger.warning("Face service HTTP %s: %s", exc.code, detail)
        if exc.code == 413:
            raise HTTPException(status_code=400, detail="The photos are too large. Please take the selfies again.")
        # A short code at the end tells the admin what to fix (see the setup notes).
        if exc.code == 401 and "<html" in detail.lower():
            code = "FS-PROTECTED"   # Vercel login wall on the face project (Deployment Protection is on)
        elif exc.code == 401:
            code = "FS-SECRET"      # FACE_SERVICE_SECRET is not the same in both Vercel projects
        elif exc.code == 404:
            code = "FS-URL"         # FACE_SERVICE_URL is wrong (must end with /api/check)
        elif exc.code == 503:
            code = "FS-MODELS"      # face project is up but models / OpenCV are missing
        else:
            code = f"FS-{exc.code}"
            if exc.code == 500:
                try:
                    reason = str(json.loads(detail).get("error") or "")[:140]
                except Exception:
                    reason = "face project crashed" if "FUNCTION_INVOCATION_FAILED" in detail else detail[:80]
                if reason:
                    code = f"{code}: {reason}"
        raise HTTPException(status_code=503, detail=f"The selfie check is not available right now. Please try again in a few minutes. (Ref: {code})")
    except Exception as exc:
        logger.warning("Face service unreachable: %s", exc)
        code = "FS-TIMEOUT" if "timed out" in str(exc).lower() else "FS-UNREACHABLE"
        raise HTTPException(status_code=503, detail=f"The selfie check is not available right now. Please try again in a few minutes. (Ref: {code})")

def _enhance(img):
    """Evens out light and contrast (the Aadhaar photo is often faded; selfies are often dim)."""
    cv2, _ = _face_libs()
    l, a, b = cv2.split(cv2.cvtColor(img, cv2.COLOR_BGR2LAB))
    l = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(l)
    return cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)

def _id_faces(raw: bytes):
    """Faces on the Aadhaar photo. That photo is small and the face fills almost the whole picture,
    which face finders miss, so we add a plain border around it, enlarge it and try twice."""
    cv2, np = _face_libs()
    img = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return None, []
    h, w = img.shape[:2]
    pad_y, pad_x = int(h * 0.35), int(w * 0.35)
    img = cv2.copyMakeBorder(img, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_REPLICATE)
    h, w = img.shape[:2]
    if max(h, w) < 640:
        scale = 640.0 / max(h, w)
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
    for threshold in (0.6, 0.4, 0.25):
        found = _faces(img, threshold=threshold)
        if found:
            return img, found
    return img, []

def local_face_check(selfie: bytes, id_photo: bytes, turned: Optional[bytes]) -> Dict[str, Any]:
    """Returns {decision: match | no_match | retake | id_unreadable, score, liveness, reason}.
    The model decides on its own:
      1. liveness: the two selfies are the same face and the head really turned;
      2. identity: the best of the two selfies vs the Aadhaar photo must reach FACE_ID_MATCH_SCORE."""
    cv2, _ = _face_libs()
    s_img = _face_image(selfie)
    if s_img is None:
        return {"decision": "retake", "reason": "We could not read your selfie. Please take it again."}
    s_faces = _faces(s_img)
    if not s_faces:
        return {"decision": "retake", "reason": "No face found in your selfie. Face the camera in good light and try again."}
    if len(s_faces) > 1 and float(s_faces[1][2] * s_faces[1][3]) > 0.25 * float(s_faces[0][2] * s_faces[0][3]):
        return {"decision": "retake", "reason": "Only you should be in the selfie. Please take it again."}
    s_face = s_faces[0]
    if _yaw(s_face) > 0.45:
        return {"decision": "retake", "reason": "For the first selfie, look straight at the camera."}
    rec = _face_recognizer()
    s_feat = _feature(s_img, s_face)
    feats = [s_feat]
    liveness_ok = None
    same = None
    if turned:
        t_img = _face_image(turned)
        t_faces = _faces(t_img, threshold=0.5) if t_img is not None else []
        if not t_faces:
            return {"decision": "retake", "reason": "No face found in the second selfie. Turn your head only a little and keep your whole face in the frame."}
        if hashlib.sha256(turned).digest() == hashlib.sha256(selfie).digest():
            return {"decision": "retake", "reason": "Please take two different selfies: one straight, one with your head turned."}
        t_feat = _feature(t_img, t_faces[0])
        same = float(rec.match(s_feat, t_feat, cv2.FaceRecognizerSF_FR_COSINE))
        if same < FACE_SELFIE_PAIR_SCORE:
            return {"decision": "retake", "score_pair": round(same, 3),
                    "reason": "The two selfies look like different people. Please take both again."}
        if _yaw(t_faces[0]) - _yaw(s_face) < 0.08:
            return {"decision": "retake", "score_pair": round(same, 3),
                    "reason": "In the second selfie, turn your head a little to one side."}
        liveness_ok = True
        feats.append(t_feat)
    id_img, id_faces = _id_faces(id_photo)
    if not id_faces:
        return {"decision": "id_unreadable", "score": None, "liveness": liveness_ok,
                "reason": "The Aadhaar photo is not clear enough to compare."}
    # Compare as taken and with evened-out light; keep the best of both selfies.
    id_feats = [_feature(id_img, id_faces[0]), _feature(_enhance(id_img), id_faces[0])]
    feats = feats + [_feature(_enhance(s_img), s_face)]
    score = max(float(rec.match(f, i, cv2.FaceRecognizerSF_FR_COSINE)) for f in feats for i in id_feats)
    out = {"score": round(score, 3), "score_pair": round(same, 3) if same is not None else None, "liveness": liveness_ok}
    if score >= FACE_ID_MATCH_SCORE and liveness_ok is True:
        return {**out, "decision": "match"}
    return {**out, "decision": "no_match"}

def _save_kyc_photo(employee_id: str, doc_type: str, b64: str) -> None:
    save_fallback_record(KYC_DOC_TABLE, {"id": kyc_doc_id(employee_id, doc_type), "employee_id": employee_id, "doc_type": doc_type,
                                         "file_name": f"{doc_type}.jpg", "mime_type": "image/jpeg",
                                         "file_base64": b64, "updated_at": now_iso()})

def _drop_aadhaar_photo(employee_id: str) -> None:
    """The Aadhaar photo is only needed for the face check; remove it once the selfie is decided."""
    _save_kyc_photo(employee_id, "aadhaar_photo", "")

@api_router.post("/kyc/{employee_id}/selfie")
def kyc_selfie(employee_id: str, request: KycSelfieRequest, user: Dict[str, Any] = Depends(require_user)):
    """Step 3: two live selfies (straight + head turned) must be the same face as the Aadhaar photo."""
    assert_kyc_editor(employee_id, user)
    rec = get_kyc_record(employee_id)
    if not rec.get("aadhaar_verified"):
        raise HTTPException(status_code=400, detail="Please verify your Aadhaar first")
    ref = get_fallback_record(KYC_DOC_TABLE, kyc_doc_id(employee_id, "aadhaar_photo")) or {}
    if not ref.get("file_base64"):
        raise HTTPException(status_code=409, detail="We need your Aadhaar photo for the face match. Please tap 'Verify Aadhaar again', then take the selfies.")
    validate_document_size(request.file_base64)
    if request.file2_base64:
        validate_document_size(request.file2_base64)
    try:
        selfie_b64 = request.file_base64.split(",")[-1]
        turned_b64 = (request.file2_base64 or "").split(",")[-1]
        selfie = base64.b64decode(selfie_b64)
        turned = base64.b64decode(turned_b64) if turned_b64 else None
        id_photo = base64.b64decode(ref["file_base64"])
    except Exception:
        raise HTTPException(status_code=400, detail="Please take the selfie again")
    if not turned:
        raise HTTPException(status_code=400, detail="Please update the app, then take the two selfies again.")
    engine = "service" if FACE_SERVICE_URL else face_engine_status()
    result: Dict[str, Any]
    if engine == "service":
        result = remote_face_check(selfie_b64, ref["file_base64"], turned_b64)
        if "decision" not in result:
            raise HTTPException(status_code=503, detail="The selfie check is not available right now. Please try again in a few minutes.")
    if engine == "ready":
        try:
            result = local_face_check(selfie, id_photo, turned)
        except Exception as exc:
            logger.warning("Face check error: %s", exc)
            raise HTTPException(status_code=503, detail="The selfie check is not available right now. Please try again in a few minutes.")
    elif engine != "service":
        logger.warning("Face check engine not ready (%s); using the verification service", engine)
        try:
            data = surepass_face_match(selfie, id_photo)
        except HTTPException:
            raise HTTPException(status_code=503, detail="The selfie check is not available right now. Please try again in a few minutes.")
        ok = data.get("match_status") is True or str(data.get("match_status")).lower() == "true"
        result = {"decision": "match" if ok else "no_match", "score": data.get("confidence"), "liveness": None}
    if result.get("decision") == "id_unreadable" and result.get("liveness") is True:
        # Our model could not find the face on the Aadhaar photo: try the verification service once.
        try:
            data = surepass_face_match(selfie, id_photo)
            ok = data.get("match_status") is True or str(data.get("match_status")).lower() == "true"
            result = {"decision": "match" if ok else "no_match", "score": data.get("confidence"), "liveness": True}
        except HTTPException:
            pass
    logger.warning("Face check for %s: %s | aadhaar score=%s (needs %s) | selfie pair=%s | %s",
                   employee_id, result.get("decision"), result.get("score"), os.environ.get("FACE_ID_MATCH_SCORE", "0.30"),
                   result.get("score_pair"), result.get("reason", ""))
    rec["last_face_attempt"] = {"at": now_iso(), "decision": result.get("decision"), "score": result.get("score"),
                                "pair": result.get("score_pair")}
    if result["decision"] == "retake":
        save_kyc_record(rec)
        raise HTTPException(status_code=400, detail=result["reason"])
    if result["decision"] == "id_unreadable":
        save_kyc_record(rec)
        raise HTTPException(status_code=400, detail="Your Aadhaar photo is not clear enough to compare. Please contact support.")
    if result["decision"] != "match":
        save_kyc_record(rec)
        raise HTTPException(status_code=400, detail="We could not match your selfie with your Aadhaar photo. Please try again in good light, facing the camera, without glasses or a cap.")
    _save_kyc_photo(employee_id, "selfie", selfie_b64)
    _save_kyc_photo(employee_id, "selfie_turn", turned_b64)
    rec.update({"has_selfie_doc": True, "face_match_confidence": result.get("score"), "selfie_liveness": result.get("liveness"),
                "selfie_submitted_at": now_iso(), "selfie_verified": True, "selfie_verified_at": now_iso(),
                "selfie_review": "", "selfie_note": "", "selfie_checked_by": "auto"})
    rec = save_kyc_record(rec)
    _drop_aadhaar_photo(employee_id)
    return {"success": True, "kyc": kyc_public(rec), "review": False}

# ----------------------------- Delete photos / details ----------------------------------
# The employee can delete their own photos and bank details and add them again (KYC then
# shows that step as not done). They can never switch the identity: the PAN stays locked,
# and Aadhaar / bank must still match the PAN name. Admin can do the same, and erase all KYC.

def _clear_selfie(rec: Dict[str, Any], employee_id: str) -> None:
    _save_kyc_photo(employee_id, "selfie", "")
    _save_kyc_photo(employee_id, "selfie_turn", "")
    rec.update({"has_selfie_doc": False, "selfie_verified": False, "selfie_verified_at": None,
                "face_match_confidence": None, "selfie_liveness": None, "selfie_review": "", "selfie_note": ""})

def _clear_passbook(rec: Dict[str, Any], employee_id: str) -> None:
    save_fallback_record(KYC_DOC_TABLE, {"id": kyc_doc_id(employee_id, "bank"), "employee_id": employee_id, "doc_type": "bank",
                                         "file_name": "", "mime_type": "", "file_base64": "", "updated_at": now_iso()})
    rec.update({"has_bank_doc": False, "bank_doc_name": ""})

@api_router.delete("/kyc/{employee_id}/photo/{doc_type}")
def kyc_delete_photo(employee_id: str, doc_type: str, user: Dict[str, Any] = Depends(require_user)):
    """doc_type: selfie (both selfies), bank (passbook / cheque photo) or aadhaar (verify through DigiLocker again).
    The PAN stays locked to the account; the KYC flow then asks only for what was cleared."""
    assert_kyc_editor(employee_id, user)
    rec = get_kyc_record(employee_id)
    if doc_type == "selfie":
        _clear_selfie(rec, employee_id)
    elif doc_type == "bank":
        _clear_passbook(rec, employee_id)
    elif doc_type == "aadhaar":
        # verify Aadhaar again through DigiLocker; the selfie was matched to the Aadhaar photo, so it is taken again too
        _save_kyc_photo(employee_id, "aadhaar_photo", "")
        _clear_selfie(rec, employee_id)
        rec.update({"aadhaar_verified": False, "aadhaar_verified_at": None})
    else:
        raise HTTPException(status_code=400, detail="Only Aadhaar, the selfie or the passbook photo can be verified again")
    rec = save_kyc_record(rec)
    return {"success": True, "kyc": kyc_public(rec)}

@api_router.delete("/kyc/{employee_id}/bank")
def kyc_delete_bank(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    """Removes the saved bank account and passbook photo. A new one is asked when applying."""
    assert_kyc_editor(employee_id, user)
    rec = get_kyc_record(employee_id)
    _clear_passbook(rec, employee_id)
    rec.update({"bank_account_number": "", "bank_ifsc": "", "bank_name": "", "bank_holder_name": "",
                "bank_verified": False, "bank_verified_name": "", "bank_verified_at": None})
    rec = save_kyc_record(rec)
    return {"success": True, "kyc": kyc_public(rec)}

@api_router.delete("/kyc/{employee_id}")
def kyc_delete_mine(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    """Employee: delete my KYC (photos, Aadhaar, bank, eligibility) and start again.
    The PAN number stays locked to this account, so the identity can't be switched."""
    assert_kyc_editor(employee_id, user)
    old = get_kyc_record(employee_id)
    locked_pan, locked_name = old.get("pan_number") or "", old.get("pan_name") or ""
    erase_kyc_data(employee_id)
    rec = get_kyc_record(employee_id)
    if locked_pan and user.get("role") != "admin":
        # kept only as a lock: not verified, it must be verified again (same PAN)
        rec.update({"pan_number": locked_pan, "pan_name": locked_name, "pan_verified": False, "pan_verified_at": None})
        rec = save_kyc_record(rec)
    return {"success": True, "kyc": kyc_public(rec)}

def erase_kyc_data(employee_id: str) -> None:
    """Admin: removes every KYC detail, photo, eligibility result and credit report of one employee."""
    for doc_type in ("selfie", "selfie_turn", "aadhaar_photo", "bank"):
        save_fallback_record(KYC_DOC_TABLE, {"id": kyc_doc_id(employee_id, doc_type), "employee_id": employee_id, "doc_type": doc_type,
                                             "file_name": "", "mime_type": "", "file_base64": "", "updated_at": now_iso()})
    save_fallback_record(KYC_TABLE, {"id": kyc_id(employee_id), "employee_id": employee_id, "status": "incomplete",
                                     "erased_at": now_iso(), "updated_at": now_iso(), "created_at": now_iso()})
    save_fallback_record(ELIGIBILITY_TABLE, {"id": f"elig_{employee_id}", "employee_id": employee_id, "checked_at": None,
                                             "passed": False, "erased_at": now_iso(), "updated_at": now_iso()})
    save_fallback_record(CREDIT_REPORT_TABLE, {"id": f"crep_{employee_id}", "owner_id": employee_id, "report_json": "",
                                               "saved_at": now_iso()})

@api_router.delete("/admin/kyc/{employee_id}")
def admin_erase_kyc(employee_id: str, user: Dict[str, Any] = Depends(require_admin)):
    erase_kyc_data(employee_id)
    return {"success": True, "kyc": kyc_public(get_kyc_record(employee_id))}

@api_router.get("/admin/kyc/{employee_id}/photos")
def admin_kyc_photos(employee_id: str, user: Dict[str, Any] = Depends(require_admin)):
    """Selfies, Aadhaar photo (only until the selfie is decided) and passbook photo. Admin only."""
    out: Dict[str, Any] = {}
    for doc_type in ("selfie", "selfie_turn", "aadhaar_photo", "bank"):
        doc = get_fallback_record(KYC_DOC_TABLE, kyc_doc_id(employee_id, doc_type)) or {}
        if doc.get("file_base64"):
            out[doc_type] = {"mime_type": doc.get("mime_type") or "image/jpeg", "file_base64": doc.get("file_base64")}
    return {"photos": out}

class AdminKycEdit(BaseModel):
    pan_number: Optional[str] = None
    pan_name: Optional[str] = None
    aadhaar_name: Optional[str] = None
    aadhaar_last4: Optional[str] = None
    phone: Optional[str] = None
    company_name: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_ifsc: Optional[str] = None
    bank_name: Optional[str] = None
    bank_holder_name: Optional[str] = None
    credit_score: Optional[int] = None
    declared_salary: Optional[float] = None
    reset_credit_check: Optional[bool] = None

@api_router.put("/admin/kyc/{employee_id}")
def admin_edit_kyc(employee_id: str, request: AdminKycEdit, user: Dict[str, Any] = Depends(require_admin)):
    """Admin can correct any KYC / eligibility detail. Every change is logged in the record."""
    if not get_employee_for_access(employee_id):
        raise HTTPException(status_code=404, detail="Employee not found")
    rec = get_kyc_record(employee_id)
    changes: Dict[str, Any] = {}
    if request.pan_number is not None:
        pan = request.pan_number.strip().upper()
        if pan and not _re.match(PAN_PATTERN, pan):
            raise HTTPException(status_code=400, detail="PAN must look like ABCDE1234F")
        changes["pan_number"] = pan
    if request.aadhaar_last4 is not None:
        last4 = _re.sub(r"\D", "", request.aadhaar_last4)
        if last4 and len(last4) != 4:
            raise HTTPException(status_code=400, detail="Enter only the last 4 digits of Aadhaar")
        changes["aadhaar_last4"] = last4
    if request.phone is not None:
        phone = normalize_mobile(request.phone)
        if phone and not valid_mobile(phone):
            raise HTTPException(status_code=400, detail="Please enter a valid 10-digit mobile number")
        changes["phone"] = phone
    if request.bank_account_number is not None:
        acct = _re.sub(r"\D", "", request.bank_account_number)
        if acct and not 9 <= len(acct) <= 18:
            raise HTTPException(status_code=400, detail="Bank account number must be 9 to 18 digits")
        changes["bank_account_number"] = acct
    if request.bank_ifsc is not None:
        ifsc = request.bank_ifsc.strip().upper()
        if ifsc and not _re.match(IFSC_PATTERN, ifsc):
            raise HTTPException(status_code=400, detail="IFSC must look like SBIN0001234")
        changes["bank_ifsc"] = ifsc
    for field in ("pan_name", "aadhaar_name", "company_name", "bank_name", "bank_holder_name"):
        value = getattr(request, field)
        if value is not None:
            changes[field] = value.strip()[:120]
    stamp = now_iso()
    # Verification itself is never switched on by hand: only the automatic checks do that.
    if changes:
        rec.update(changes)
        log = list(rec.get("admin_edits") or [])[-19:]
        log.append({"at": stamp, "by": user.get("sub"), "fields": sorted(changes.keys())})
        rec["admin_edits"] = log
        rec = save_kyc_record(rec)
    credit = get_credit_record(employee_id)
    credit_changed = False
    if request.reset_credit_check:
        credit.update({"checked_at": None, "passed": False})
        credit_changed = True
    if request.credit_score is not None:
        if not 300 <= request.credit_score <= 900:
            raise HTTPException(status_code=400, detail="Credit score must be between 300 and 900")
        credit.update({"credit_score": int(request.credit_score), "checked_at": credit.get("checked_at") or stamp,
                       "score_set_by_admin": user.get("sub")})
        credit_changed = True
    if request.declared_salary is not None:
        if request.declared_salary < 0 or request.declared_salary > 1_00_00_000:
            raise HTTPException(status_code=400, detail="Salary must be between 0 and 1,00,00,000")
        credit["declared_salary"] = round(float(request.declared_salary), 2)
        credit_changed = True
    if credit_changed:
        credit.update({"id": f"elig_{employee_id}", "employee_id": employee_id, "updated_at": stamp})
        save_fallback_record(ELIGIBILITY_TABLE, credit)
    return {"success": True, "kyc": kyc_public(get_kyc_record(employee_id)), "eligibility": credit_public(get_credit_record(employee_id))}

class KycBankVerifyRequest(BaseModel):
    bank_account_number: str
    bank_ifsc: str
    consent: Optional[bool] = None

@api_router.post("/kyc/{employee_id}/verify-bank")
def kyc_verify_bank(employee_id: str, request: KycBankVerifyRequest, user: Dict[str, Any] = Depends(require_user)):
    """Asks the bank (Surepass bank verification) whose account this is; the name must match the PAN."""
    assert_kyc_editor(employee_id, user)
    assert_eligibility_passed(employee_id)
    rec = get_kyc_record(employee_id)
    if not rec.get("pan_verified"):
        raise HTTPException(status_code=400, detail="Please verify your PAN first")
    acct = _re.sub(r"\D", "", request.bank_account_number or "")
    ifsc = (request.bank_ifsc or "").strip().upper()
    if not 9 <= len(acct) <= 18:
        raise HTTPException(status_code=400, detail="Bank account number must be 9 to 18 digits")
    if not _re.match(IFSC_PATTERN, ifsc):
        raise HTTPException(status_code=400, detail="IFSC must look like SBIN0001234")
    data = surepass_call("POST", "/api/v1/bank-verification/", {"id_number": acct, "ifsc": ifsc, "ifsc_details": True})
    if data.get("account_exists") is False:
        raise HTTPException(status_code=400, detail="This bank account does not exist. Please check the account number and IFSC.")
    holder = str(data.get("full_name") or "").strip()
    reference = rec.get("pan_name") or eligibility_name(employee_id)
    if not holder or not names_match(holder, reference):
        raise HTTPException(status_code=400, detail=f"This bank account is in the name of {holder or 'someone else'}, which does not match your PAN ({reference}). Please use your own bank account.")
    if rec.get("bank_account_number") and rec.get("bank_account_number") != acct:
        rec["has_bank_doc"] = False
    bank_info = data.get("ifsc_details") or {}
    rec.update({
        "bank_account_number": acct, "bank_ifsc": ifsc, "bank_holder_name": holder,
        "bank_verified": True, "bank_verified_name": holder, "bank_verified_at": now_iso(),
    })
    if request.consent:
        rec["bank_consent_at"] = now_iso()
    if bank_info.get("bank") or bank_info.get("bank_name"):
        rec["bank_name"] = bank_info.get("bank") or bank_info.get("bank_name")
    rec = save_kyc_record(rec)
    # The verified account is also the account on the employee's profile (admin / employer views, withdrawals).
    try:
        supabase.table("users").update({"bank_account": acct, "ifsc_code": ifsc, "bank_name": rec.get("bank_name") or ""}).eq("employee_id", employee_id).execute()
    except Exception as exc:
        logger.warning("Verified bank account not copied to the profile for %s: %s", employee_id, exc)
    return {"success": True, "kyc": kyc_public(rec)}

@api_router.post("/kyc/{employee_id}/document")
def kyc_upload_document(employee_id: str, request: KycDocumentRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_kyc_editor(employee_id, user)
    if request.doc_type not in KYC_DOC_TYPES:
        raise HTTPException(status_code=400, detail="Unknown document type")
    validate_document_size(request.file_base64)
    validate_base64_file(request.file_base64, "Please choose a photo")
    save_fallback_record(KYC_DOC_TABLE, {
        "id": kyc_doc_id(employee_id, request.doc_type),
        "employee_id": employee_id,
        "doc_type": request.doc_type,
        "file_name": request.file_name or f"{request.doc_type}.jpg",
        "mime_type": request.mime_type or "image/jpeg",
        "file_base64": request.file_base64,
        "updated_at": now_iso(),
    })
    rec = get_kyc_record(employee_id)
    rec[f"has_{request.doc_type}_doc"] = True
    rec[f"{request.doc_type}_doc_name"] = request.file_name or ""
    rec[f"{request.doc_type}_doc_at"] = now_iso()
    rec = save_kyc_record(rec)
    return {"success": True, "kyc": kyc_public(rec)}

@api_router.get("/kyc/{employee_id}/document/{doc_type}")
def kyc_get_document(employee_id: str, doc_type: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    if doc_type not in ("bank", "selfie", "selfie_turn"):
        raise HTTPException(status_code=404, detail="Document not available")
    doc = get_fallback_record(KYC_DOC_TABLE, kyc_doc_id(employee_id, doc_type))
    if not doc or not doc.get("file_base64"):
        raise HTTPException(status_code=404, detail="Document not uploaded")
    return {"doc_type": doc_type, "file_name": doc.get("file_name"), "mime_type": doc.get("mime_type"), "file_base64": doc.get("file_base64")}

def _is_recent(iso_value: str, days: int) -> bool:
    if not iso_value:
        return False
    try:
        when = datetime.fromisoformat(iso_value.replace("Z", "+00:00"))
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        return datetime.now(timezone.utc) - when <= timedelta(days=days)
    except Exception:
        return False

def _kyc_rows_for(employees: List[Dict[str, Any]], *, for_admin: bool) -> List[Dict[str, Any]]:
    records = {r.get("employee_id"): r for r in list_fallback_records_by_type(KYC_TABLE)}
    limits = {r.get("employee_id"): r for r in list_fallback_records_by_type(LIMIT_TABLE)}
    credit = {r.get("employee_id"): r for r in list_fallback_records_by_type(ELIGIBILITY_TABLE)}
    default_limit = get_eligibility_rules()["unmapped"]["default_limit"]
    rows = []
    for emp in employees:
        eid = emp.get("employee_id")
        if not eid:
            continue
        rec = records.get(eid) or {}
        mapped = bool(emp.get("employer_id"))
        custom = (limits.get(eid) or {}).get("limit")
        created_at = str(emp.get("created_at") or "")
        crec = credit.get(eid) or {}
        check = credit_public(crec, include_score=for_admin)  # employers never see the credit score
        if crec.get("checked_at"):
            salary_used = _num(emp.get("monthly_salary"), 0) or _num(crec.get("declared_salary"), 0)
            score = crec.get("credit_score")
            passed, _ = evaluate_credit(int(score) if score is not None else None, salary_used, mapped)
            check["passed"] = passed and not _credit_expired(crec)
        rows.append({
            "employee_id": eid, "name": emp.get("name", ""), "email": emp.get("email", ""), "mobile": emp.get("mobile", ""),
            "user_id": emp.get("id", "") if for_admin else "",
            "created_at": created_at,
            # signed up on their own (no employer) in the last 7 days: shown as "New sign-up" to admin
            "new_signup": (not mapped) and _is_recent(created_at, days=7),
            "employer_id": emp.get("employer_id") or "", "employer_name": emp.get("employer_name") or "",
            "is_mapped": mapped,
            "salary_on_record": _num(emp.get("monthly_salary"), 0),
            "advance_limit": None if mapped else float(custom if custom is not None else default_limit),
            "eligibility": check,
            "kyc": kyc_public({**rec, "employee_id": eid}),
        })
    order = {"incomplete": 0, "verified": 1}
    rows.sort(key=lambda r: (order.get(r["kyc"].get("status"), 9), r["name"].lower()))
    return rows

@api_router.get("/admin/kyc")
def admin_kyc_list(user: Dict[str, Any] = Depends(require_admin)):
    employees = supabase.table('users').select('id,name,email,mobile,employee_id,employer_id,employer_name,created_at,monthly_salary').eq('role', 'employee').execute().data or []
    return {"employees": _kyc_rows_for(employees, for_admin=True)}

@api_router.get("/admin/unmapped-signups")
def admin_unmapped_signups(user: Dict[str, Any] = Depends(require_admin)):
    """Employees who signed up on their own (no employer) in the last 7 days. Admin only."""
    employees = supabase.table('users').select('employee_id,name,email,employer_id,created_at').eq('role', 'employee').execute().data or []
    recent = [
        {"employee_id": e.get("employee_id"), "name": e.get("name", ""), "email": e.get("email", ""), "created_at": e.get("created_at")}
        for e in employees
        if e.get("employee_id") and not e.get("employer_id") and _is_recent(str(e.get("created_at") or ""), days=7)
    ]
    return {"count": len(recent), "employees": recent}

@api_router.get("/employer/kyc")
def employer_kyc_list(user: Dict[str, Any] = Depends(require_employer_or_admin)):
    if user.get("role") == "admin":
        raise HTTPException(status_code=400, detail="Use /api/admin/kyc")
    employer_id = resolve_employer_id_for_user(user, allow_admin_all=False)
    employees = get_employer_employee_rows(employer_id, 'id,name,email,mobile,employee_id,employer_id,employer_name,monthly_salary')
    return {"employees": _kyc_rows_for(employees, for_admin=False)}

def unmapped_limit_for(employee_id: str) -> float:
    default_limit = get_eligibility_rules()["unmapped"]["default_limit"]
    rec = get_fallback_record(LIMIT_TABLE, f"limit_{employee_id}") or {}
    try:
        return float(rec.get("limit")) if rec.get("limit") is not None else default_limit
    except (TypeError, ValueError):
        return default_limit

@api_router.put("/admin/employee-limit/{employee_id}")
def admin_set_employee_limit(employee_id: str, request: EmployeeLimitRequest, user: Dict[str, Any] = Depends(require_admin)):
    employee = get_employee_for_access(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    if employee.get("employer_id"):
        raise HTTPException(status_code=400, detail="This employee is mapped to an employer; their limit comes from the employer settings.")
    if request.limit < 0 or request.limit > 1_00_00_000:
        raise HTTPException(status_code=400, detail="Limit must be between 0 and 1,00,00,000")
    save_fallback_record(LIMIT_TABLE, {"id": f"limit_{employee_id}", "employee_id": employee_id, "limit": float(request.limit), "updated_at": now_iso(), "updated_by": user.get("sub")})
    return {"success": True, "employee_id": employee_id, "advance_limit": float(request.limit)}

# ----------------------------- Vehicle (RC) lookup ------------------------------------
class VehicleLookupRequest(BaseModel):
    registration_number: str

def _fmt_vehicle_date(value: Any) -> str:
    text = str(value or "").strip()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(text[:11].strip(), fmt).strftime("%d %b %Y")
        except ValueError:
            continue
    return text

def _date_valid(value: Any) -> Optional[bool]:
    text = str(value or "").strip()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(text[:11].strip(), fmt) >= datetime.utcnow()
        except ValueError:
            continue
    return None

def _vtext(value: Any) -> str:
    """Any RC field as clean text (the provider sometimes sends numbers, nulls or nested values)."""
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        return ""
    return str(value).strip()

@api_router.post("/vehicle/lookup")
def vehicle_lookup(request: VehicleLookupRequest, user: Dict[str, Any] = Depends(require_user)):
    reg = _re.sub(r"[^A-Z0-9]", "", (request.registration_number or "").upper())
    if not _re.match(r"^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$", reg):
        raise HTTPException(status_code=400, detail="Please enter a valid registration number, like MH02AB1234")
    # Admin feature switch (Admin -> App features -> Vehicle locker); on for everyone by default.
    from extensions_v2 import assert_feature as _assert_feature
    _assert_feature(_sys_mod(), user, "vehicle_locker")
    data = surepass_call("POST", "/api/v1/rc/rc-full", {"id_number": reg})
    # Anything unexpected in the reply must come back as a normal error message. An unhandled crash
    # here used to reach the browser without CORS headers, which the app showed as "server is down".
    try:
        if not isinstance(data, dict):
            data = {}
        g = lambda k: _vtext(data.get(k))
        insurance_upto = g("insurance_upto")
        puc_upto = g("pucc_upto")
        maker = g("maker_description")
        model_name = g("maker_model")
        model = " ".join(x for x in [maker, model_name] if x).strip()
        if not (model or g("owner_name") or g("registration_date")):
            raise HTTPException(status_code=404, detail="No details found for this vehicle number. Please check the number and try again.")
        return {
            "success": True,
            "vehicle": {
                "regNo": reg,
                "model": model or g("vehicle_category_description"),
                "maker": maker,                    # e.g. MARUTI SUZUKI INDIA LTD
                "modelName": model_name,           # e.g. FRONX DELTA CNG
                "bodyType": g("body_type") or g("vehicle_category_description"),
                "vehicleClass": " ".join(x for x in [g("vehicle_category_description"), g("vehicle_category")] if x),  # car / two-wheeler
                "colour": g("color"),
                "owner": g("owner_name"),
                "fuel": g("fuel_type"),
                "regDate": _fmt_vehicle_date(g("registration_date")),
                "rcStatus": (g("rc_status") or "Active").title(),
                "insuranceDate": _fmt_vehicle_date(insurance_upto),
                "insuranceStatus": "Valid" if _date_valid(insurance_upto) else "Expired",
                "pucDate": _fmt_vehicle_date(puc_upto),
                "pucStatus": "Valid" if _date_valid(puc_upto) else "Expired",
            },
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Vehicle lookup could not read the reply: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Could not read the vehicle details. Please try again.")

app.include_router(api_router)
# Only these websites may call the API from a browser (the Android/iOS app is not affected by CORS).
# Override with ALLOWED_ORIGINS="https://a.com,https://b.com" in Vercel / backend/.env.
DEFAULT_ALLOWED_ORIGINS = "https://early-salary.vercel.app,http://localhost:8081,http://127.0.0.1:8081,http://localhost:19006"
ALLOWED_ORIGINS = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS).split(",") if o.strip()]
# Always allowed: this project's Vercel preview URLs (early-salary-xxxx.vercel.app).
# In development (ENV=development): any localhost / 127.0.0.1 / LAN address on any port,
# because Expo web may open on 8081, 8082, 8083... or your Wi-Fi IP.
ALLOWED_ORIGIN_REGEX = r"^https://early-salary(-[a-z0-9-]+)?\.vercel\.app$"
if os.environ.get("ENV", "").lower() in {"dev", "development"}:
    ALLOWED_ORIGIN_REGEX = (
        r"^(https://early-salary(-[a-z0-9-]+)?\.vercel\.app"
        r"|https?://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?)$"
    )
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=ALLOWED_ORIGIN_REGEX,
    allow_methods=["*"],
    allow_headers=["*"],
)
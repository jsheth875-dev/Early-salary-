from __future__ import annotations

from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File, Depends, Header, Request
from fastapi.responses import Response, StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from supabase import create_client, Client
import os
import logging
import hashlib
import base64
import json
import calendar
import zipfile
import jwt
import binascii
import html
import smtplib
from pathlib import Path
from pydantic import BaseModel, Field
from email.message import EmailMessage
from typing import Any, Dict, List, Optional, Tuple
import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO
from urllib.parse import quote
from notification_engine import build_notification_router, send_employee_notification
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image as PdfImage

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

def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()

def verify_password(password: str, hashed: str) -> bool:
    return hash_password(password) == hashed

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
    "/api/downloads/employee-upload-template.xlsx",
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
    if not payload.get("sub") or not payload.get("role"):
        raise HTTPException(status_code=401, detail="Invalid session")
    return assert_jwt_user_is_current(payload)

def assert_jwt_user_is_current(payload: Dict[str, Any]) -> Dict[str, Any]:
    require_database_service_role()
    try:
        rows = supabase.table('users').select('id,email,role,employee_id,employer_id,is_blocked').eq('id', payload["sub"]).limit(1).execute().data or []
    except Exception as exc:
        if is_missing_column_error(exc, "is_blocked"):
            logger.warning("users.is_blocked is missing; retrying session verification without block status")
            try:
                rows = supabase.table('users').select('id,email,role,employee_id,employer_id').eq('id', payload["sub"]).limit(1).execute().data or []
                for row in rows:
                    row["is_blocked"] = False
            except Exception as retry_exc:
                logger.warning("Unable to verify authenticated user %s after schema fallback: %s", payload.get("sub"), retry_exc)
                raise HTTPException(
                    status_code=503,
                    detail=f"Unable to verify session against Supabase. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel. Supabase error: {retry_exc}",
                )
        else:
            logger.warning("Unable to verify authenticated user %s: %s", payload.get("sub"), exc)
            raise HTTPException(
                status_code=503,
                detail=f"Unable to verify session against Supabase. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel. Supabase error: {exc}",
            )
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
    if request.method == "OPTIONS" or not path.startswith("/api") or path in PUBLIC_API_PATHS:
        return await call_next(request)
    try:
        user = assert_jwt_user_is_current(decode_authorization_header(request.headers.get("authorization", "")))
    except HTTPException as exc:
        from fastapi.responses import JSONResponse
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    if path.startswith("/api/admin"):
        if user.get("role") != "admin":
            from fastapi.responses import JSONResponse
            return JSONResponse(status_code=403, content={"detail": "Admin access required"})
    if path.startswith("/api/employer"):
        if user.get("role") not in {"employer", "admin"}:
            from fastapi.responses import JSONResponse
            return JSONResponse(status_code=403, content={"detail": "Employer access required"})
        employer_id = request.query_params.get("employer_id")
        if employer_id and user.get("role") == "employer" and user.get("sub") != employer_id:
            from fastapi.responses import JSONResponse
            return JSONResponse(status_code=403, content={"detail": "Access denied"})
    return await call_next(request)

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
    "max_salary_percentage": 50.0,
    "max_withdrawals_per_month": 2,
    "min_early_salary_amount": 1000,
    "max_early_salary_amount": 100000,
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
]

PRODUCT_ACCESS_KEYS = [
    "reimbursement_enabled",
    "early_salary_enabled",
    "credit_card_enabled",
    "group_health_enabled",
]

SETTINGS_FALLBACK_KEYS = PRICING_SETTINGS_KEYS + PRODUCT_ACCESS_KEYS

SALARY_PRICING_KEYS = [
    "advance_amount",
    "platform_fee",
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

def merge_salary_pricing_fallback(request_row: Dict[str, Any]) -> Dict[str, Any]:
    if not request_row.get("id"):
        return request_row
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
    res = supabase.table('users').select('*').eq('employee_id', employee_id).eq('role', 'employee').limit(1).execute()
    if res.data:
        employee = res.data[0]
        merge_employee_profile(employee)
        return enrich_employee_access(employee)
    default_employee = default_employee_by_id(employee_id)
    return enrich_employee_access(default_employee) if default_employee else None

def get_employer_employee_rows(employer_id: str, columns: str = "*") -> List[Dict[str, Any]]:
    if not employer_id:
        return []
    try:
        rows = supabase.table('users').select(columns).eq('employer_id', employer_id).eq('role', 'employee').execute().data or []
        if rows:
            return rows
    except Exception as e:
        logger.warning("Primary employer employee lookup failed: %s", e)
    try:
        employer_rows = supabase.table('users').select('id,name,email,company_name').eq('id', employer_id).eq('role', 'employer').execute().data or []
    except Exception as e:
        logger.warning("Employer profile lookup failed: %s", e)
        employer_rows = []
    if not employer_rows:
        return []
    employer = employer_rows[0]
    candidates = [employer.get("name"), employer.get("company_name"), employer.get("email")]
    merged: Dict[str, Dict[str, Any]] = {}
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

def normalize_repayment_months(months: int) -> int:
    months = int(months or 1)
    if months not in [1, 2, 3, 6]:
        raise HTTPException(status_code=400, detail="Repayment option must be next salary, 2 months, 3 months, or 6 months")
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
    first_due = add_months(base_date, 1)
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
        due_date = add_months(first_due, number - 1).strftime("%Y-%m-%d")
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
        return "pending"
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
        settings={"annual_roi_percentage": request_row.get("annual_roi_percentage", 0)},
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

def reconcile_early_salary_request_pricing(request_row: Dict[str, Any], employee: Optional[Dict[str, Any]] = None, schedule_rows: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    row = merge_salary_pricing_fallback(dict(request_row or {}))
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
    return row

def attach_generated_documents(row: Dict[str, Any], source_type: str) -> Dict[str, Any]:
    row["generated_documents"] = [
        document_public_payload(doc) for doc in list_generated_documents_for_source(source_type, row.get("id", ""))
    ]
    return row

def assert_generated_document_access(document: Dict[str, Any], user: Dict[str, Any]) -> None:
    if user.get("role") == "admin":
        return
    if user.get("role") == "employer" and user.get("sub") == document.get("employer_id"):
        return
    if user.get("role") in {"employee", "customer"} and user.get("employee_id") == document.get("employee_id"):
        return
    raise HTTPException(status_code=403, detail="Document access denied")

def employer_letter_pdf(document_title: str, employer: Dict[str, Any], employee: Dict[str, Any], details: List[Tuple[str, Any]], footer_note: str, repayment_schedule: Optional[List[Dict[str, Any]]] = None) -> bytes:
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
        "from_email": os.environ.get("SMTP_FROM_EMAIL", ""),
        "from_name": os.environ.get("SMTP_FROM_NAME", "Early Salary"),
        "use_tls": os.environ.get("SMTP_USE_TLS", "true").lower() not in {"0", "false", "no"},
    }
    if not config["host"] or not config["from_email"]:
        raise HTTPException(status_code=503, detail="Email service is not configured")
    return config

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
    with smtplib.SMTP(config["host"], config["port"], timeout=20) as smtp:
        if config["use_tls"]:
            smtp.starttls()
        if config["username"] and config["password"]:
            smtp.login(config["username"], config["password"])
        smtp.send_message(msg, to_addrs=recipients)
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
    password: str
    role: str = "employee"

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

class RepaymentMarkPaidRequest(BaseModel):
    paid_amount: Optional[float] = None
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
    max_salary_percentage: Optional[float] = None
    max_withdrawals_per_month: Optional[int] = None
    min_early_salary_amount: Optional[float] = None
    max_early_salary_amount: Optional[float] = None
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
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if request.role not in ["employee", "employer"]:
        raise HTTPException(status_code=400, detail="Invalid role")

    existing = supabase.table('users').select('id').ilike('email', request.email).execute()
    if existing.data:
        raise HTTPException(status_code=400, detail="Email already registered. Please login.")

    user = {
        "id": str(uuid.uuid4()),
        "name": request.name,
        "email": request.email.strip().lower(),
        "mobile": request.mobile,
        "password_hash": hash_password(request.password),
        "role": request.role,
        "employee_id": "emp_001" if request.role == "employee" else "",
        "created_at": now_iso(),
    }
    insert_user_compatible(user)
    user.pop("password_hash", None)
    return {"success": True, "message": "Account created successfully", "user": user, "token": create_access_token(user)}

@api_router.post("/login")
def login(request: LoginRequest):
    require_database_service_role()
    login_id_raw = request.email.strip()
    login_id = login_id_raw.lower()

    res = supabase.table('users').select('*').ilike('email', login_id).execute()
    users = res.data or []
    if not users and login_id_raw.isdigit():
        users = supabase.table('users').select('*').eq('mobile', login_id_raw).execute().data or []
    if not users:
        users = supabase.table('users').select('*').ilike('employee_id', login_id).execute().data or []
    if not users:
        raise HTTPException(status_code=400, detail="Invalid email or password")
    user = users[0]
    if not user.get("password_hash") or not verify_password(request.password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="Invalid email or password")
    user["must_change_password"] = must_change_password(user)
    user.pop("password_hash", None)
    if user.get("role") == "employee":
        merge_employee_profile(user)
        enrich_employee_access(user)
    token = create_access_token(user)
    return {"success": True, "message": "Login successful", "user": user, "token": token}

@api_router.post("/logout")
def logout(user: Dict[str, Any] = Depends(require_user)):
    return {"success": True, "message": "Logged out successfully"}

@api_router.post("/forgot-password")
def forgot_password(request: ForgotPasswordRequest):
    require_database_service_role()
    res = supabase.table('users').select('id,email').ilike('email', request.email.strip()).execute()
    if not res.data:
        raise HTTPException(status_code=400, detail="No account found with this email")
    token = str(uuid.uuid4())
    supabase.table('password_resets').insert({
        "id": str(uuid.uuid4()), "token": token, "email": request.email, "created_at": now_iso(), "used": False
    }).execute()
    return {"success": True, "message": "Password reset token generated", "token": token}

@api_router.post("/reset-password")
def reset_password(request: ResetPasswordRequest):
    require_database_service_role()
    if len(request.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    res = supabase.table('password_resets').select('*').eq('token', request.token).eq('used', False).execute()
    if not res.data:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    record = res.data[0]
    token_age = (datetime.utcnow() - datetime.fromisoformat(record["created_at"].replace("Z", ""))).total_seconds()
    if token_age > 3600:
        raise HTTPException(status_code=400, detail="Reset token has expired. Please request a new one.")
    user_res = supabase.table('users').select('id,email,employee_id,role').ilike('email', record["email"]).execute()
    supabase.table('users').update({"password_hash": hash_password(request.new_password)}).ilike('email', record["email"]).execute()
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
    supabase.table('users').update({"password_hash": hash_password(request.new_password)}).eq('id', user["id"]).execute()
    mark_password_change_required(user, False)
    user["must_change_password"] = False
    user.pop("password_hash", None)
    return {"success": True, "message": "Password updated successfully", "user": user, "token": create_access_token(user)}

# ===================== EMPLOYER: EMPLOYEE MANAGEMENT =====================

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
        if request.mobile and (len(request.mobile) != 10 or not request.mobile.isdigit()):
            raise HTTPException(status_code=400, detail="Mobile number must be exactly 10 digits")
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
    query = supabase.table('users').update(update).eq('id', user_id).eq('role', 'employee')
    if user_token.get("role") == "employer":
        query = query.eq('employer_id', employer_id)
    try:
        res = query.execute()
    except Exception as exc:
        if any(is_missing_column_error(exc, column) for column in ["is_blocked", "blocked_at", "blocked_by", "block_reason"]):
            raise HTTPException(
                status_code=503,
                detail="Employee block controls require the latest database schema. Run backend/schema.sql in Supabase to add users blocking columns.",
            )
        raise
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = res.data[0]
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
    query = supabase.table('users').update(update).eq('id', user_id).eq('role', 'employee')
    if user_token.get("role") == "employer":
        query = query.eq('employer_id', employer_id)
    try:
        res = query.execute()
    except Exception as exc:
        if any(is_missing_column_error(exc, column) for column in ["is_blocked", "blocked_at", "blocked_by", "block_reason"]):
            raise HTTPException(
                status_code=503,
                detail="Employee unblock controls require the latest database schema. Run backend/schema.sql in Supabase to add users blocking columns.",
            )
        raise
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = res.data[0]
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
    }
    update = {k: v for k, v in update.items() if v is not None}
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
    expenses = supabase.table('expenses').select('*').in_('employee_id', emp_ids).order('submitted_at', desc=True).execute().data or []
    for e in expenses:
        e["employee_name"] = emp_map.get(e.get("employee_id"), "Unknown")
    return {"success": True, "expenses": [attach_generated_documents(normalize_expense(e), "expense") for e in expenses]}

@api_router.put("/employer/expenses/{expense_id}/approve")
def employer_approve_expense(expense_id: str, action: str = "approved", remarks: str = "", review: Optional[ExpenseReviewRequest] = None, user_token: Dict[str, Any] = Depends(require_employer_or_admin)):
    if review:
        action = review.action
        remarks = review.remarks
    if action not in ["approved", "rejected"]:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    existing = supabase.table('expenses').select('*').eq('id', expense_id).execute()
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
def supervisor_get_expenses(supervisor_id: str = "", supervisor_employee_id: Optional[str] = None, user: Dict[str, Any] = Depends(require_user)):
    if user.get("role") != "admin":
        supervisor_id = user.get("employee_id", "")
        supervisor_employee_id = user.get("employee_id", "")
    rows = supabase.table('expenses').select('*').in_('status', ['pending_supervisor', 'pending_employer', 'pending']).order('submitted_at', desc=True).execute().data or []
    expenses = []
    emp_ids = list({row.get("employee_id") for row in rows if row.get("employee_id")})
    emp_map = {}
    profile_map = {}
    if emp_ids:
        employees = supabase.table('users').select('*').in_('employee_id', emp_ids).execute().data or []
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
    return {"success": True, "expenses": expenses}

@api_router.put("/supervisor/expenses/{expense_id}/approve")
def supervisor_approve_expense(expense_id: str, supervisor_id: str = "", supervisor_employee_id: Optional[str] = None, action: str = "approved", remarks: str = "", review: Optional[ExpenseReviewRequest] = None, user: Dict[str, Any] = Depends(require_user)):
    if review:
        action = review.action
        remarks = review.remarks
    if action not in ["approved", "rejected"]:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    existing = supabase.table('expenses').select('*').eq('id', expense_id).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Expense not found")
    current = normalize_expense(existing.data[0])
    details = dict(current.get("details") or {})
    emp_res = supabase.table('users').select('*').eq('employee_id', current.get("employee_id")).eq('role', 'employee').limit(1).execute()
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
    if request_ids:
        try:
            schedule_rows = supabase.table('early_salary_repayment_schedule').select('*').in_('request_id', request_ids).order('installment_number').execute().data or []
            for row in schedule_rows:
                schedule_rows_by_request.setdefault(row.get("request_id"), []).append(row)
        except Exception as exc:
            logger.warning("Bulk repayment schedule enrichment unavailable: %s", exc)
    enriched_rows = []
    for r in requests:
        employee = employee_map.get(r.get("employee_id"), {})
        r = reconcile_early_salary_request_pricing(r, employee, schedule_rows_by_request.get(r.get("id"), []))
        employer = employer_map.get(employee.get("employer_id"), {})
        request_schedule = schedule_rows_by_request.get(r.get("id"), [])
        pending_schedule = [{**row, "status": get_schedule_status(row)} for row in request_schedule if get_schedule_status(row) != "paid"]
        next_due = pending_schedule[0] if pending_schedule else (get_next_due_for_request(r.get("id")) if r.get("id") else {})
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
        r.setdefault("repayment_status", "pending")
        r["next_due_date"] = next_due.get("due_date", "")
        r["next_due_amount"] = next_due.get("due_amount", 0)
        r["next_installment_number"] = next_due.get("installment_number", "")
        attach_generated_documents(r, "early_salary")
        enriched_rows.append(r)
    return enriched_rows

@api_router.get("/employer/early-salary")
def employer_get_salary_requests(employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    emp_rows = get_employer_employee_rows(employer_id, "employee_id,name")
    emp_ids = [e["employee_id"] for e in emp_rows if e.get("employee_id")]
    if not emp_ids:
        return {"success": True, "requests": []}
    requests = supabase.table('early_salary_requests').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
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
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    min_early_salary = parse_money_value(settings.get("min_early_salary_amount"), 1000)
    max_early_salary = parse_money_value(settings.get("max_early_salary_amount"), 100000)
    monthly_salary = parse_money_value(employee.get("monthly_salary"), 0)
    max_salary_percentage = parse_money_value(settings.get("max_salary_percentage"), 50.0)
    max_total_advance = min(monthly_salary * (max_salary_percentage / 100), max_early_salary) if monthly_salary > 0 else max_early_salary
    current_month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    active_requests = supabase.table('early_salary_requests').select('id,advance_amount,status').eq('employee_id', request_row.get("employee_id", "")).gte('request_date', current_month_start).in_('status', ['pending', 'approved', 'disbursed']).execute().data or []
    other_active_total = sum(parse_money_value(r.get("advance_amount"), 0) for r in active_requests if r.get("id") != request_id)
    remaining_limit = max(0, max_total_advance - other_active_total)
    if amount < min_early_salary:
        raise HTTPException(status_code=400, detail=f"Minimum advance amount is Rs. {min_early_salary:,.0f}")
    if amount > remaining_limit:
        raise HTTPException(status_code=400, detail=f"Advance amount exceeds available limit (Rs. {remaining_limit:,.0f})")
    months = normalize_repayment_months(request.repayment_months)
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
    vouchers = supabase.table('vouchers').select('*').in_('employee_id', emp_ids).order('issued_at', desc=True).execute().data or []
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
    rows = []
    for row in schedule_rows:
        request_row = request_map.get(row.get("request_id"), {})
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
    if not schedule_rows:
        generated_request = {**request_row, "employer_id": employer_id}
        try:
            schedule_rows = create_repayment_schedule_rows(generated_request, employer_id)
        except Exception as exc:
            logger.warning("Repayment schedule auto-heal insert failed for %s: %s", request_id, exc)
            preview = build_repayment_schedule(
                request_row.get("advance_amount", 0),
                request_row.get("repayment_months", 1),
                settings={"annual_roi_percentage": request_row.get("annual_roi_percentage", 0)},
            )
            schedule_rows = [
                {
                    "id": f"{request_id}-{item['installment_number']}",
                    "request_id": request_id,
                    "employee_id": request_row.get("employee_id", ""),
                    "employer_id": employer_id,
                    **item,
                }
                for item in preview["schedule"]
            ]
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
        return build_repayment_report([])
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
        return build_repayment_report([])
    if due_month and due_month != "all":
        rows = [r for r in rows if (r.get("due_date") or "").startswith(due_month)]
    if status and status != "all":
        rows = [r for r in rows if get_schedule_status(r) == status]
    return build_repayment_report(rows)

def mark_repayment_paid(installment_id: str, request: RepaymentMarkPaidRequest, role: str, employer_id: Optional[str] = None):
    query = supabase.table('early_salary_repayment_schedule').select('*').eq('id', installment_id)
    if employer_id:
        query = query.eq('employer_id', employer_id)
    existing = query.execute().data or []
    if not existing:
        raise HTTPException(status_code=404, detail="Repayment installment not found")
    installment = existing[0]
    paid_amount = float(request.paid_amount if request.paid_amount is not None else installment.get("due_amount", 0))
    update = {
        "paid_amount": paid_amount,
        "status": "paid",
        "paid_date": now_iso(),
        "marked_by": request.marked_by or role,
        "remarks": request.remarks or "",
    }
    res = supabase.table('early_salary_repayment_schedule').update(update).eq('id', installment_id).execute()
    update_request_repayment_status(installment.get("request_id"))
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
    return {"success": True, "message": "Repayment installment marked paid", "repayment": res.data[0] if res.data else {**installment, **update}}

@api_router.put("/employer/repayments/{installment_id}/mark-paid")
def employer_mark_repayment_paid(installment_id: str, request: RepaymentMarkPaidRequest, employer_id: str = "", user: Dict[str, Any] = Depends(require_employer_or_admin)):
    employer_id = resolve_employer_id_for_user(user, employer_id)
    return mark_repayment_paid(installment_id, request, "employer", employer_id)

@api_router.put("/admin/repayments/{installment_id}/mark-paid")
def admin_mark_repayment_paid(installment_id: str, request: RepaymentMarkPaidRequest, user: Dict[str, Any] = Depends(require_admin)):
    return mark_repayment_paid(installment_id, request, "admin")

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
    withdrawals = supabase.table('withdrawals').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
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
    header_font = Font(bold=True, color="FFFFFF")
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
    employers = supabase.table('users').select('*').eq('role', 'employer').execute().data or []
    for emp in employers:
        emp.pop("password_hash", None)
        merge_employer_branding(emp)
        emp_id = emp["id"]
        emp_employees = supabase.table('users').select('employee_id').eq('employer_id', emp_id).eq('role', 'employee').execute().data or []
        emp_ids = [e["employee_id"] for e in emp_employees if e.get("employee_id")]
        emp["employee_count"] = len(emp_ids)
        emp["expense_count"] = len(supabase.table('expenses').select('id').in_('employee_id', emp_ids).execute().data or []) if emp_ids else 0
        emp["voucher_count"] = len(supabase.table('vouchers').select('id').in_('employee_id', emp_ids).execute().data or []) if emp_ids else 0
        emp["salary_request_count"] = len(supabase.table('early_salary_requests').select('id').in_('employee_id', emp_ids).execute().data or []) if emp_ids else 0
    return {"success": True, "employers": employers, "total": len(employers)}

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
        attach_generated_documents(normalize_expense(ex), "expense")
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

@api_router.delete("/admin/users/{user_id}")
def delete_user(user_id: str, user: Dict[str, Any] = Depends(require_admin)):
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
            "max_withdrawals_per_month": updates.max_withdrawals_per_month,
            "min_early_salary_amount": updates.min_early_salary_amount,
            "max_early_salary_amount": updates.max_early_salary_amount,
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
            "max_withdrawals_per_month": updates.max_withdrawals_per_month,
            "min_early_salary_amount": updates.min_early_salary_amount,
            "max_early_salary_amount": updates.max_early_salary_amount,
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
            supabase.table('platform_settings').upsert(settings).execute()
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

@api_router.get("/employee/{employee_id}")
def get_employee(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    res = supabase.table('users').select('*').eq('employee_id', employee_id).execute()
    if not res.data:
        employee = default_employee_by_id(employee_id)
        if not employee:
            raise HTTPException(status_code=404, detail="Employee not found")
    else:
        employee = res.data[0]
    employee.pop("password_hash", None)
    if employee.get("employer_id"):
        emp_res = supabase.table('users').select('*').eq('id', employee["employer_id"]).execute()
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

@api_router.get("/early-salary/eligibility/{employee_id}")
def check_eligibility(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    employee = get_employee_for_access(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    if employee.get("salary_missing"):
        return salary_missing_response(employee)
    if not product_access_for_employee(employee).get("early_salary", True):
        return {
            "eligible": False,
            "facility_disabled": True,
            "reason": "Early Salary facility is disabled by Admin for your employer",
            "monthly_salary": employee.get("monthly_salary", 0),
        }
    if employee.get("is_blocked"):
        return {
            "eligible": False,
            "reason": employee.get("block_reason") or "Employee is blocked by HR and cannot apply for early salary",
            "blocked": True,
            "monthly_salary": employee.get("monthly_salary", 0),
        }
    joining_date_str = employee.get("joining_date", "")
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
        return {"eligible": False, "reason": "Minimum 1 month employment required", "tenure_years": round(tenure_years, 2)}
    current_month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    existing_requests = supabase.table('early_salary_requests').select('advance_amount,status').eq('employee_id', employee_id).gte('request_date', current_month_start).in_('status', ['pending', 'approved', 'disbursed']).execute().data or []
    requests_this_month = len(existing_requests)
    total_amount_requested = sum(parse_money_value(r.get("advance_amount"), 0) for r in existing_requests)
    employer_id = employee.get("employer_id")
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    max_salary_percentage = parse_money_value(settings.get("max_salary_percentage"), 50.0)
    max_withdrawals = int(parse_money_value(settings.get("max_withdrawals_per_month"), 2))
    min_early_salary = parse_money_value(settings.get("min_early_salary_amount"), 1000)
    max_early_salary = parse_money_value(settings.get("max_early_salary_amount"), 100000)
    monthly_salary = parse_money_value(employee.get("monthly_salary"), 0)
    max_total_advance = min(monthly_salary * (max_salary_percentage / 100), max_early_salary)
    remaining_advance_amount = max(0, max_total_advance - total_amount_requested)
    if requests_this_month >= max_withdrawals:
        return {"eligible": False, "reason": f"Maximum {max_withdrawals} early salary requests per month reached", "max_advance_amount": remaining_advance_amount, "monthly_salary": monthly_salary, "requests_this_month": requests_this_month, "max_requests_per_month": max_withdrawals}
    if remaining_advance_amount <= 0:
        return {"eligible": False, "reason": f"You have already requested ₹{total_amount_requested:,.0f} this month", "max_advance_amount": 0, "monthly_salary": monthly_salary, "requests_this_month": requests_this_month, "max_requests_per_month": max_withdrawals}
    return {
        "eligible": True, "max_advance_amount": remaining_advance_amount, "max_total_advance": max_total_advance,
        "total_amount_requested": total_amount_requested, "monthly_salary": monthly_salary,
        "bank_account": employee.get("bank_account", ""), "bank_name": employee.get("bank_name", ""),
        "max_salary_percentage": max_salary_percentage, "requests_this_month": requests_this_month,
        "max_requests_per_month": max_withdrawals, "remaining_requests": max_withdrawals - requests_this_month,
        "min_early_salary_amount": min_early_salary
    }

@api_router.post("/early-salary/repayment-preview")
def preview_early_salary_repayment(request: EarlySalaryRepaymentPreviewRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    employee = assert_employee_product_enabled(request.employee_id, "early_salary", "Early Salary")
    settings = get_employer_settings(employee.get("employer_id")) if employee.get("employer_id") else get_platform_settings()
    months = normalize_repayment_months(request.repayment_months)
    platform_fee = calculate_platform_fee(request.advance_amount, employee.get("employer_id"), settings) if months == 1 else 0
    processing_fee = calculate_processing_fee(request.advance_amount, settings) if months > 1 else 0
    preview = build_repayment_schedule(request.advance_amount, months, settings=settings)
    return {
        "success": True,
        "advance_amount": request.advance_amount,
        "platform_fee": platform_fee,
        "fee_type": settings.get("platform_fee_type", "amount"),
        "platform_fee_percentage": settings.get("platform_fee_percentage", 0),
        "processing_fee": processing_fee,
        "processing_fee_type": settings.get("processing_fee_type", "amount"),
        "processing_fee_amount": settings.get("processing_fee_amount", 0),
        "processing_fee_percentage": settings.get("processing_fee_percentage", 0),
        "disbursed_amount": request.advance_amount - platform_fee - processing_fee,
        **preview,
    }

@api_router.post("/early-salary/request")
def request_early_salary(request: EarlySalaryRequestCreate, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
    eligibility = check_eligibility(request.employee_id, user)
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
    months = normalize_repayment_months(request.repayment_months)
    repayment = build_repayment_schedule(request.advance_amount, months, settings=settings)
    platform_fee = calculate_platform_fee(request.advance_amount, employee.get("employer_id"), settings) if months == 1 else 0
    processing_fee = calculate_processing_fee(request.advance_amount, settings) if months > 1 else 0
    disbursed_amount = request.advance_amount - platform_fee - processing_fee
    early_salary = {
        "id": str(uuid.uuid4()), "employee_id": request.employee_id,
        "request_date": now_iso(), "advance_amount": request.advance_amount,
        "platform_fee": platform_fee, "disbursed_amount": disbursed_amount,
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
def get_early_salary_history(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    requests = supabase.table('early_salary_requests').select('*').eq('employee_id', employee_id).order('request_date', desc=True).execute().data or []
    normalized = [attach_generated_documents(normalize_early_salary_request_amounts(merge_salary_pricing_fallback(request)), "early_salary") for request in requests]
    return {"success": True, "history": normalized}

@api_router.get("/admin/early-salary")
def admin_get_all_salary_requests(user: Dict[str, Any] = Depends(require_admin)):
    requests = supabase.table('early_salary_requests').select('*').order('request_date', desc=True).execute().data or []
    return {"success": True, "requests": enrich_salary_requests(requests)}

@api_router.get("/admin/vouchers")
def admin_get_all_vouchers(user: Dict[str, Any] = Depends(require_admin)):
    vouchers = supabase.table('vouchers').select('*').execute().data or []
    return {"success": True, "vouchers": vouchers}

@api_router.get("/vouchers/{employee_id}")
def get_vouchers(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    vouchers = supabase.table('vouchers').select('*').eq('employee_id', employee_id).execute().data or []
    return {"success": True, "vouchers": vouchers}

@api_router.get("/voucher/{voucher_id}")
def get_voucher(voucher_id: str, user_token: Dict[str, Any] = Depends(require_user)):
    res = supabase.table('vouchers').select('*').eq('id', voucher_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Voucher not found")
    assert_employee_access(res.data[0].get("employee_id", ""), user_token)
    return res.data[0]

@api_router.get("/transactions/{employee_id}")
def get_transactions(employee_id: str, category: Optional[str] = None, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    query = supabase.table('transactions').select('*').eq('employee_id', employee_id)
    if category:
        query = query.eq('type', category)
    return query.order('date', desc=True).execute().data or []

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
def get_expenses(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    expenses = supabase.table('expenses').select('*').eq('employee_id', employee_id).order('submitted_at', desc=True).execute().data or []
    return {"success": True, "expenses": [attach_generated_documents(normalize_expense(e), "expense") for e in expenses]}

@api_router.get("/wallet/balance/{employee_id}")
def get_wallet_balance(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    expenses = supabase.table('expenses').select('amount').eq('employee_id', employee_id).eq('status', 'approved').execute().data or []
    total_approved = sum(e.get("amount", 0) for e in expenses)
    try:
        topups = supabase.table('wallet_topups').select('amount').eq('employee_id', employee_id).eq('status', 'completed').execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_topups balance: {str(e)}")
        topups = list_fallback_records("wallet_topups", employee_id)
        if not topups:
            topups = [t for t in WALLET_TOPUPS_MEMORY.values() if t.get("employee_id") == employee_id]
        topups = [t for t in topups if t.get("status") == "completed"]
    total_added = sum(t.get("amount", 0) for t in topups)
    withdrawals = supabase.table('withdrawals').select('amount').eq('employee_id', employee_id).in_('status', ['pending', 'approved', 'processing', 'completed']).execute().data or []
    total_withdrawn = sum(w.get("amount", 0) for w in withdrawals)
    return {
        "success": True, "total_approved": total_approved, "total_added": total_added, "total_withdrawn": total_withdrawn,
        "available_balance": max(0, total_approved + total_added - total_withdrawn),
        "approved_expenses_count": len(expenses), "topups_count": len(topups), "withdrawals_count": len(withdrawals)
    }

@api_router.post("/wallet/add-fund")
def add_wallet_fund(request: WalletTopupRequest, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(request.employee_id, user)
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
def get_wallet_topups(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    try:
        topups = supabase.table('wallet_topups').select('*').eq('employee_id', employee_id).order('created_at', desc=True).execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_topups history: {str(e)}")
        topups = list_fallback_records("wallet_topups", employee_id)
        if not topups:
            topups = [t for t in WALLET_TOPUPS_MEMORY.values() if t.get("employee_id") == employee_id]
        topups.sort(key=lambda t: t.get("created_at", ""), reverse=True)
    return {"success": True, "topups": topups}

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
def list_credit_cards(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    assert_employee_product_enabled(employee_id, "credit_card", "Credit Card")
    try:
        res = supabase.table('credit_cards').select('*').eq('employee_id', employee_id).order('created_at', desc=True).execute()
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
    return {"success": True, "cards": cards}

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
def list_credit_card_payments(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    assert_employee_product_enabled(employee_id, "credit_card", "Credit Card")
    try:
        res = supabase.table('credit_card_payments').select('*').eq('employee_id', employee_id).order('created_at', desc=True).execute()
        payments = res.data or []
    except Exception as e:
        logger.warning(f"Falling back to stored credit_card_payments read: {str(e)}")
        payments = list_fallback_records("credit_card_payments", employee_id)
        if not payments:
            payments = [payment for payment in CREDIT_CARD_PAYMENTS_MEMORY.values() if payment.get('employee_id') == employee_id]
    return {"success": True, "payments": payments}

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
def get_insurance_policies(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    try:
        policies = supabase.table('insurance_policies').select('*').eq('employee_id', employee_id).order('created_at', desc=True).execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored insurance policies read: {str(e)}")
        policies = list_fallback_records("insurance_policies", employee_id)
        if not policies:
            policies = [p for p in INSURANCE_POLICIES_MEMORY.values() if p.get("employee_id") == employee_id]
            policies.sort(key=lambda p: p.get("created_at", ""), reverse=True)
    return {"success": True, "policies": [{k: v for k, v in p.items() if k != "document_base64"} for p in policies]}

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
def get_locker_documents(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    try:
        documents = supabase.table('locker_documents').select('*').eq('employee_id', employee_id).order('created_at', desc=True).execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored locker documents read: {str(e)}")
        documents = list_fallback_records("locker_documents", employee_id)
        if not documents:
            documents = [d for d in LOCKER_DOCUMENTS_MEMORY.values() if d.get("employee_id") == employee_id]
            documents.sort(key=lambda d: d.get("created_at", ""), reverse=True)
    return {"success": True, "documents": [{k: v for k, v in d.items() if k != "document_base64"} for d in documents]}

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
def download_locker_document(document_id: str, disposition: str = "attachment", user: Dict[str, Any] = Depends(require_user)):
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
    emp_res = supabase.table('users').select('*').eq('employee_id', request.employee_id).execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = emp_res.data[0]
    expenses = supabase.table('expenses').select('amount').eq('employee_id', request.employee_id).eq('status', 'approved').execute().data or []
    total_approved = sum(e.get("amount", 0) for e in expenses)
    try:
        topups = supabase.table('wallet_topups').select('amount').eq('employee_id', request.employee_id).eq('status', 'completed').execute().data or []
    except Exception as e:
        logger.warning(f"Falling back to stored wallet_topups withdrawal balance: {str(e)}")
        topups = list_fallback_records("wallet_topups", request.employee_id)
        if not topups:
            topups = [t for t in WALLET_TOPUPS_MEMORY.values() if t.get("employee_id") == request.employee_id]
        topups = [t for t in topups if t.get("status") == "completed"]
    total_added = sum(t.get("amount", 0) for t in topups)
    withdrawals = supabase.table('withdrawals').select('amount').eq('employee_id', request.employee_id).in_('status', ['pending', 'approved', 'processing', 'completed']).execute().data or []
    total_withdrawn = sum(w.get("amount", 0) for w in withdrawals)
    available_balance = total_approved + total_added - total_withdrawn
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    if request.amount > available_balance:
        raise HTTPException(status_code=400, detail=f"Insufficient balance. Available: ₹{available_balance}")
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
def get_withdrawal_history(employee_id: str, user: Dict[str, Any] = Depends(require_user)):
    assert_employee_access(employee_id, user)
    withdrawals = supabase.table('withdrawals').select('*').eq('employee_id', employee_id).order('request_date', desc=True).execute().data or []
    return {"success": True, "withdrawals": withdrawals}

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

app.include_router(api_router)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

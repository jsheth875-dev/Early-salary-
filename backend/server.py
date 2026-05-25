from __future__ import annotations

from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from supabase import create_client, Client
import os
import logging
import hashlib
from pathlib import Path
from pydantic import BaseModel, Field
from typing import Any, Dict, List, Optional
import uuid
from datetime import datetime, timedelta, timezone

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

SUPABASE_URL = os.environ['SUPABASE_URL']
SUPABASE_KEY = os.environ['SUPABASE_KEY']
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# ===================== HELPERS =====================

def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()

def verify_password(password: str, hashed: str) -> bool:
    return hash_password(password) == hashed

def now_iso() -> str:
    return datetime.utcnow().isoformat()

DEFAULT_ADMIN_PASSWORD = os.environ.get("DEFAULT_ADMIN_PASSWORD", "Admin123")
DEFAULT_STAFF_PASSWORD = os.environ.get("DEFAULT_STAFF_PASSWORD", "Staff123")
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
        "created_at": now_iso(),
    }

def default_login_user(login_id: str, password: str):
    if login_id in {"admin", "admin@earlysalary.local"} and password == DEFAULT_ADMIN_PASSWORD:
        return default_admin_user()
    if login_id in {"staff", "staff@earlysalary.local"} and password == DEFAULT_STAFF_PASSWORD:
        return default_staff_user()
    return None

def default_employee_by_id(employee_id: str):
    if employee_id == DEFAULT_STAFF_EMPLOYEE_ID:
        return default_staff_user()
    return None

DEFAULT_PLATFORM_SETTINGS = {
    "fee_slabs": [
        {"min_amount": 0, "max_amount": 25000, "fee": 499},
        {"min_amount": 25001, "max_amount": 50000, "fee": 699},
        {"min_amount": 50001, "max_amount": 100000, "fee": 999},
    ],
    "max_salary_percentage": 50.0,
    "max_withdrawals_per_month": 2,
    "min_early_salary_amount": 1000,
    "max_early_salary_amount": 100000,
    "reimbursement_receipt_required_amount": 1000,
    "enabled_expense_categories": ["office", "food", "client", "other"],
}

BBPS_MEMORY_FETCHES: Dict[str, Dict[str, Any]] = {}
BBPS_MEMORY_PAYMENTS: Dict[str, Dict[str, Any]] = {}

def get_platform_settings():
    res = supabase.table('platform_settings').select('*').eq('id', 'platform_settings').execute()
    if res.data:
        settings = res.data[0]
        for key, value in DEFAULT_PLATFORM_SETTINGS.items():
            settings.setdefault(key, value)
        return settings
    supabase.table('platform_settings').upsert({"id": "platform_settings", **DEFAULT_PLATFORM_SETTINGS}).execute()
    return {"id": "platform_settings", **DEFAULT_PLATFORM_SETTINGS}

def get_employer_settings(employer_id: str = None):
    if employer_id:
        res = supabase.table('employer_settings').select('*').eq('employer_id', employer_id).execute()
        if res.data:
            settings = res.data[0]
            for key, value in DEFAULT_PLATFORM_SETTINGS.items():
                settings.setdefault(key, value)
            return settings
    return {"employer_id": employer_id, **DEFAULT_PLATFORM_SETTINGS}

def calculate_platform_fee(advance_amount: float) -> float:
    settings = get_platform_settings()
    fee_slabs = settings.get("fee_slabs", DEFAULT_PLATFORM_SETTINGS["fee_slabs"])
    for slab in sorted(fee_slabs, key=lambda x: x["min_amount"]):
        if slab["min_amount"] <= advance_amount <= slab["max_amount"]:
            return slab["fee"]
    if fee_slabs:
        return max(slab["fee"] for slab in fee_slabs)
    return 999

def normalize_expense(expense: Dict[str, Any]) -> Dict[str, Any]:
    expense.setdefault("claim_number", "")
    expense.setdefault("details", {})
    expense.setdefault("receipt", {})
    expense.setdefault("expense_date", "")
    expense.setdefault("approver_remarks", "")
    expense.setdefault("payout_status", "credited" if expense.get("status") == "approved" else "not_credited")
    expense.setdefault("credited_to_wallet_at", "")
    return expense

def save_to_table_or_memory(table_name: str, row: Dict[str, Any], memory_store: Dict[str, Dict[str, Any]]) -> None:
    try:
        supabase.table(table_name).insert(row).execute()
    except Exception as e:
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
        {"id": "loan", "name": "Loan Repayment", "icon": "bank"},
    ]
    billers = {
        "electricity": [
            {"id": "mock_bses", "name": "BSES Rajdhani", "fetch_api_type": "BILL_FETCH", "customer_params": ["Consumer Number"]},
            {"id": "mock_tatapower", "name": "Tata Power", "fetch_api_type": "BILL_FETCH", "customer_params": ["CA Number"]},
        ],
        "water": [{"id": "mock_water", "name": "City Water Board", "fetch_api_type": "BILL_FETCH", "customer_params": ["K Number"]}],
        "gas": [{"id": "mock_gas", "name": "PNG Gas Utility", "fetch_api_type": "BILL_VALIDATE", "customer_params": ["BP Number"]}],
        "broadband": [{"id": "mock_broadband", "name": "Fiber Broadband", "fetch_api_type": "BILL_VALIDATE", "customer_params": ["Account Number"]}],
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

class AddEmployeeRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    monthly_salary: float
    designation: str = ""
    department: str = ""
    joining_date: str = ""
    bank_account: str = ""
    bank_name: str = ""
    ifsc_code: str = ""
    address: str = ""

class CreateEmployerRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    company_name: str = ""

class AdminAddEmployeeRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    employer_id: str
    monthly_salary: float = 0
    designation: str = ""
    department: str = ""
    joining_date: str = ""
    bank_account: str = ""
    bank_name: str = ""
    ifsc_code: str = ""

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

class WithdrawalRequestCreate(BaseModel):
    employee_id: str
    amount: float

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
    max_salary_percentage: Optional[float] = None
    max_withdrawals_per_month: Optional[int] = None
    min_early_salary_amount: Optional[float] = None
    max_early_salary_amount: Optional[float] = None
    reimbursement_receipt_required_amount: Optional[float] = None
    enabled_expense_categories: Optional[List[str]] = None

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
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if len(request.email) < 2:
        raise HTTPException(status_code=400, detail="Please enter a valid email")
    if len(request.mobile) != 10 or not request.mobile.isdigit():
        raise HTTPException(status_code=400, detail="Invalid mobile number. Please enter 10 digits.")
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if request.role not in ["employee", "employer", "admin"]:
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
    supabase.table('users').insert(user).execute()
    user.pop("password_hash", None)
    return {"success": True, "message": "Account created successfully", "user": user}

@api_router.post("/login")
def login(request: LoginRequest):
    login_id = request.email.strip().lower()
    res = supabase.table('users').select('*').ilike('email', login_id).execute()
    if not res.data:
        user = default_login_user(login_id, request.password)
        if user:
            return {"success": True, "message": "Login successful", "user": user}
        raise HTTPException(status_code=400, detail="Invalid email or password")
    user = res.data[0]
    if not verify_password(request.password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="Invalid email or password")
    user.pop("password_hash", None)
    return {"success": True, "message": "Login successful", "user": user}

@api_router.post("/logout")
def logout():
    return {"success": True, "message": "Logged out successfully"}

@api_router.post("/forgot-password")
def forgot_password(request: ForgotPasswordRequest):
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
    if len(request.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    res = supabase.table('password_resets').select('*').eq('token', request.token).eq('used', False).execute()
    if not res.data:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    record = res.data[0]
    token_age = (datetime.utcnow() - datetime.fromisoformat(record["created_at"].replace("Z", ""))).total_seconds()
    if token_age > 3600:
        raise HTTPException(status_code=400, detail="Reset token has expired. Please request a new one.")
    supabase.table('users').update({"password_hash": hash_password(request.new_password)}).ilike('email', record["email"]).execute()
    supabase.table('password_resets').update({"used": True}).eq('token', request.token).execute()
    return {"success": True, "message": "Password reset successfully. You can now login."}

# ===================== EMPLOYER: EMPLOYEE MANAGEMENT =====================

@api_router.post("/employer/employees")
def employer_add_employee(request: AddEmployeeRequest, employer_id: str = ""):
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

        existing = supabase.table('users').select('id').ilike('email', request.email.strip()).execute()
        if existing.data:
            raise HTTPException(status_code=400, detail="This email is already registered. Use a different email.")

        emp_id = f"emp_{str(uuid.uuid4())[:8]}"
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
            "department": request.department,
            "joining_date": request.joining_date or datetime.utcnow().strftime("%Y-%m-%d"),
            "bank_account": request.bank_account,
            "bank_name": request.bank_name,
            "ifsc_code": request.ifsc_code,
            "address": request.address,
            "created_at": now_iso(),
        }
        supabase.table('users').insert(user).execute()
        user.pop("password_hash", None)
        return {"success": True, "message": "Employee added successfully", "employee": user}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error adding employee: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to add employee: {str(e)}")

@api_router.get("/employer/employees")
def employer_get_employees(employer_id: str = ""):
    query = supabase.table('users').select('*').eq('role', 'employee')
    if employer_id:
        query = query.eq('employer_id', employer_id)
    res = query.order('created_at', desc=True).execute()
    users = res.data or []
    for u in users:
        u.pop("password_hash", None)
    return {"success": True, "employees": users}

@api_router.get("/employer/employees/{user_id}")
def employer_get_employee(user_id: str):
    res = supabase.table('users').select('*').eq('id', user_id).eq('role', 'employee').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    user = res.data[0]
    user.pop("password_hash", None)
    return {"success": True, "employee": user}

@api_router.put("/employer/employees/{employee_id}")
def update_employee(employee_id: str, data: dict):
    try:
        update = {}
        for field in ["name", "email", "mobile", "designation", "department", "bank_account", "bank_name", "ifsc_code", "joining_date", "address"]:
            if field in data:
                update[field] = data[field]
        if "monthly_salary" in data:
            update["monthly_salary"] = float(data["monthly_salary"])
        if update:
            supabase.table('users').update(update).eq('employee_id', employee_id).execute()
        return {"success": True, "message": "Employee updated successfully"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.delete("/employer/employees/{user_id}")
def employer_delete_employee(user_id: str):
    res = supabase.table('users').delete().eq('id', user_id).eq('role', 'employee').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    return {"success": True, "message": "Employee deleted successfully"}

# ===================== EMPLOYER: EXPENSES =====================

@api_router.get("/employer/expenses")
def employer_get_expenses(employer_id: str):
    emp_res = supabase.table('users').select('employee_id,name').eq('employer_id', employer_id).eq('role', 'employee').execute()
    emp_ids = [e["employee_id"] for e in (emp_res.data or []) if e.get("employee_id")]
    emp_map = {e["employee_id"]: e["name"] for e in (emp_res.data or [])}
    if not emp_ids:
        return {"success": True, "expenses": []}
    expenses = supabase.table('expenses').select('*').in_('employee_id', emp_ids).order('submitted_at', desc=True).execute().data or []
    for e in expenses:
        e["employee_name"] = emp_map.get(e.get("employee_id"), "Unknown")
    return {"success": True, "expenses": expenses}

@api_router.put("/employer/expenses/{expense_id}/approve")
def employer_approve_expense(expense_id: str, action: str = "approved", remarks: str = "", review: Optional[ExpenseReviewRequest] = None):
    if review:
        action = review.action
        remarks = review.remarks
    if action not in ["approved", "rejected"]:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    existing = supabase.table('expenses').select('*').eq('id', expense_id).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Expense not found")
    current = normalize_expense(existing.data[0])
    update = {
        "status": action,
        "reviewed_at": now_iso(),
        "approver_remarks": remarks,
        "payout_status": "credited" if action == "approved" else "not_credited",
    }
    if action == "approved" and not current.get("credited_to_wallet_at"):
        update["credited_to_wallet_at"] = now_iso()
    if action == "rejected":
        update["credited_to_wallet_at"] = ""
    res = supabase.table('expenses').update(update).eq('id', expense_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Expense not found")
    return {"success": True, "message": f"Expense {action} successfully", "expense": normalize_expense(res.data[0])}

# ===================== EMPLOYER: EARLY SALARY =====================

@api_router.get("/employer/early-salary")
def employer_get_salary_requests(employer_id: str):
    emp_res = supabase.table('users').select('employee_id,name').eq('employer_id', employer_id).eq('role', 'employee').execute()
    emp_ids = [e["employee_id"] for e in (emp_res.data or []) if e.get("employee_id")]
    emp_map = {e["employee_id"]: e["name"] for e in (emp_res.data or [])}
    if not emp_ids:
        return {"success": True, "requests": []}
    requests = supabase.table('early_salary_requests').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
    for r in requests:
        r["employee_name"] = emp_map.get(r.get("employee_id"), "Unknown")
    return {"success": True, "requests": requests}

@api_router.put("/employer/early-salary/{request_id}/approve")
def employer_approve_salary(request_id: str, action: str = "approved"):
    if action not in ["approved", "rejected", "disbursed"]:
        raise HTTPException(status_code=400, detail="Invalid action")
    update = {"status": action}
    if action == "disbursed":
        update["transfer_status"] = "completed"
    res = supabase.table('early_salary_requests').update(update).eq('id', request_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Request not found")
    return {"success": True, "message": f"Early salary request {action}"}

# ===================== EMPLOYER: VOUCHERS =====================

@api_router.post("/employer/vouchers/create")
def employer_create_voucher(request: CreateVoucherRequest):
    if request.total <= 0:
        raise HTTPException(status_code=400, detail="Voucher amount must be positive")
    emp_res = supabase.table('users').select('name').eq('employee_id', request.employee_id).execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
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
def employer_get_vouchers(employer_id: str):
    emp_res = supabase.table('users').select('employee_id').eq('employer_id', employer_id).eq('role', 'employee').execute()
    emp_ids = [e["employee_id"] for e in (emp_res.data or []) if e.get("employee_id")]
    if not emp_ids:
        return {"success": True, "vouchers": []}
    vouchers = supabase.table('vouchers').select('*').in_('employee_id', emp_ids).order('issued_at', desc=True).execute().data or []
    return {"success": True, "vouchers": vouchers}

# ===================== EMPLOYER: REPORTS =====================

@api_router.get("/employer/reports/early-salary")
def employer_salary_report(employer_id: str):
    emp_res = supabase.table('users').select('employee_id,name').eq('employer_id', employer_id).eq('role', 'employee').execute()
    emp_ids = [e["employee_id"] for e in (emp_res.data or []) if e.get("employee_id")]
    emp_map = {e["employee_id"]: e["name"] for e in (emp_res.data or [])}
    requests = []
    if emp_ids:
        requests = supabase.table('early_salary_requests').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
    for r in requests:
        r["employee_name"] = emp_map.get(r.get("employee_id"), "Unknown")
    total_disbursed = sum(r.get("disbursed_amount", 0) for r in requests if r.get("status") in ["approved", "disbursed"])
    total_fee = sum(r.get("platform_fee", 0) for r in requests if r.get("status") in ["approved", "disbursed"])
    return {
        "success": True, "requests": requests,
        "summary": {
            "total_requests": len(requests), "total_disbursed": total_disbursed, "total_fee": total_fee,
            "pending": len([r for r in requests if r["status"] == "pending"]),
            "approved": len([r for r in requests if r["status"] in ["approved", "disbursed"]]),
        }
    }

@api_router.get("/employer/reports/vouchers")
def employer_voucher_report(employer_id: str):
    emp_res = supabase.table('users').select('employee_id').eq('employer_id', employer_id).eq('role', 'employee').execute()
    emp_ids = [e["employee_id"] for e in (emp_res.data or []) if e.get("employee_id")]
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
def get_employer_withdrawals(employer_id: str):
    emp_res = supabase.table('users').select('employee_id').eq('employer_id', employer_id).eq('role', 'employee').execute()
    emp_ids = [e["employee_id"] for e in (emp_res.data or []) if e.get("employee_id")]
    if not emp_ids:
        return {"success": True, "withdrawals": []}
    withdrawals = supabase.table('withdrawals').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or []
    return {"success": True, "withdrawals": withdrawals}

@api_router.post("/employer/withdrawals/{withdrawal_id}/approve")
def approve_withdrawal(withdrawal_id: str):
    res = supabase.table('withdrawals').update({"status": "approved"}).eq('id', withdrawal_id).eq('status', 'pending').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found or already processed")
    return {"success": True, "message": "Withdrawal approved"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/process")
def process_withdrawal(withdrawal_id: str):
    res = supabase.table('withdrawals').update({"status": "processing"}).eq('id', withdrawal_id).eq('status', 'approved').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found or not approved")
    return {"success": True, "message": "Transfer initiated"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/complete")
def complete_withdrawal(withdrawal_id: str):
    res = supabase.table('withdrawals').update({"status": "completed", "processed_date": now_iso()}).eq('id', withdrawal_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found")
    return {"success": True, "message": "Withdrawal completed"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/reject")
def reject_withdrawal(withdrawal_id: str, remarks: str = ""):
    res = supabase.table('withdrawals').update({"status": "rejected", "remarks": remarks, "processed_date": now_iso()}).eq('id', withdrawal_id).eq('status', 'pending').execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Withdrawal not found or already processed")
    return {"success": True, "message": "Withdrawal rejected"}

# ===================== EMPLOYER: DOWNLOAD TEMPLATE =====================

@api_router.get("/employer/download-template")
def download_employee_template():
    from io import BytesIO
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Employee Template"
    headers = ["Name *", "Email *", "Mobile *", "Password *", "Monthly Salary *", "Designation", "Department", "Bank Account", "Bank Name", "IFSC Code"]
    header_fill = PatternFill(start_color="4472C4", end_color="4472C4", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    for col_num, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col_num, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    sample_data = [
        ["John Doe", "john@example.com", "9876543210", "pass123", 50000, "Developer", "Engineering", "1234567890", "HDFC Bank", "HDFC0001234"],
        ["Jane Smith", "jane@example.com", "9876543211", "pass123", 60000, "Designer", "Design", "0987654321", "ICICI Bank", "ICIC0001234"],
    ]
    for row_num, row_data in enumerate(sample_data, 2):
        for col_num, value in enumerate(row_data, 1):
            ws.cell(row=row_num, column=col_num, value=value)
    for col in ws.columns:
        max_length = max((len(str(cell.value)) for cell in col if cell.value), default=0)
        ws.column_dimensions[col[0].column_letter].width = max_length + 2
    output = BytesIO()
    wb.save(output)
    output.seek(0)
    return StreamingResponse(output, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=employee_upload_template.xlsx"})

# ===================== EMPLOYER: BULK UPLOAD =====================

@api_router.post("/employer/bulk-upload")
def bulk_upload_employees(employer_id: str, file: UploadFile = File(...)):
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

        contents = file.file.read()
        workbook = openpyxl.load_workbook(BytesIO(contents), read_only=True, data_only=True)
        worksheet = workbook["Employee Template"] if "Employee Template" in workbook.sheetnames else workbook.active
        headers = [
            str(cell.value or "").strip().replace(" *", "")
            for cell in next(worksheet.iter_rows(min_row=1, max_row=1), [])
        ]
        if not headers:
            raise HTTPException(status_code=400, detail="Excel file is missing a header row")

        required_fields = ['Name', 'Email', 'Mobile', 'Password', 'Monthly Salary']
        missing_headers = [field for field in required_fields if field not in headers]
        if missing_headers:
            raise HTTPException(status_code=400, detail=f"Missing columns: {', '.join(missing_headers)}")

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
                emp_id = f"emp_{uuid.uuid4().hex[:8]}"
                user = {
                    "id": str(uuid.uuid4()), "name": clean(row['Name']),
                    "email": email, "mobile": clean(row['Mobile']),
                    "password_hash": hash_password(clean(row['Password'])), "role": "employee",
                    "employee_id": emp_id, "employer_id": employer_id,
                    "monthly_salary": float(row['Monthly Salary']),
                    "designation": clean(row.get('Designation')),
                    "department": clean(row.get('Department')),
                    "bank_account": clean(row.get('Bank Account')),
                    "bank_name": clean(row.get('Bank Name')),
                    "ifsc_code": clean(row.get('IFSC Code')),
                    "joining_date": (datetime.utcnow() - timedelta(days=60)).strftime("%Y-%m-%d"),
                    "created_at": now_iso(),
                }
                supabase.table('users').insert(user).execute()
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
def admin_create_employer(request: CreateEmployerRequest):
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    existing = supabase.table('users').select('id').ilike('email', request.email).execute()
    if existing.data:
        raise HTTPException(status_code=400, detail="Email already registered")
    employer = {
        "id": str(uuid.uuid4()), "name": request.name, "email": request.email.strip().lower(),
        "mobile": request.mobile, "password_hash": hash_password(request.password),
        "role": "employer", "company_name": request.company_name, "employee_id": "", "created_at": now_iso(),
    }
    supabase.table('users').insert(employer).execute()
    employer.pop("password_hash", None)
    return {"success": True, "message": "Employer created successfully", "employer": employer}

@api_router.post("/admin/employees/create")
def admin_create_employee(request: AdminAddEmployeeRequest):
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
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
        "created_at": now_iso(),
    }
    supabase.table('users').insert(user).execute()
    user.pop("password_hash", None)
    return {"success": True, "message": "Employee added under employer", "employee": user}

@api_router.get("/admin/employers")
def get_all_employers():
    employers = supabase.table('users').select('*').eq('role', 'employer').execute().data or []
    for emp in employers:
        emp.pop("password_hash", None)
        emp_id = emp["id"]
        emp_employees = supabase.table('users').select('employee_id').eq('employer_id', emp_id).eq('role', 'employee').execute().data or []
        emp_ids = [e["employee_id"] for e in emp_employees if e.get("employee_id")]
        emp["employee_count"] = len(emp_ids)
        emp["expense_count"] = len(supabase.table('expenses').select('id').in_('employee_id', emp_ids).execute().data or []) if emp_ids else 0
        emp["voucher_count"] = len(supabase.table('vouchers').select('id').in_('employee_id', emp_ids).execute().data or []) if emp_ids else 0
        emp["salary_request_count"] = len(supabase.table('early_salary_requests').select('id').in_('employee_id', emp_ids).execute().data or []) if emp_ids else 0
    return {"success": True, "employers": employers, "total": len(employers)}

@api_router.get("/admin/employer/{employer_id}/data")
def admin_get_employer_data(employer_id: str):
    emp_res = supabase.table('users').select('*').eq('id', employer_id).eq('role', 'employer').execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employer not found")
    employer = emp_res.data[0]
    employer.pop("password_hash", None)
    employees = supabase.table('users').select('*').eq('employer_id', employer_id).eq('role', 'employee').execute().data or []
    for e in employees:
        e.pop("password_hash", None)
    emp_ids = [e["employee_id"] for e in employees if e.get("employee_id")]
    emp_map = {e["employee_id"]: e["name"] for e in employees}
    expenses = supabase.table('expenses').select('*').in_('employee_id', emp_ids).order('submitted_at', desc=True).execute().data or [] if emp_ids else []
    for ex in expenses:
        ex["employee_name"] = emp_map.get(ex.get("employee_id"), "Unknown")
    salary_requests = supabase.table('early_salary_requests').select('*').in_('employee_id', emp_ids).order('request_date', desc=True).execute().data or [] if emp_ids else []
    for r in salary_requests:
        r["employee_name"] = emp_map.get(r.get("employee_id"), "Unknown")
    vouchers = supabase.table('vouchers').select('*').in_('employee_id', emp_ids).execute().data or [] if emp_ids else []
    return {
        "success": True, "employer": employer, "employees": employees,
        "expenses": expenses, "salary_requests": salary_requests, "vouchers": vouchers,
        "analytics": {
            "total_employees": len(employees), "total_expenses": len(expenses),
            "pending_expenses": len([e for e in expenses if e.get("status") == "pending"]),
            "total_salary_requests": len(salary_requests),
            "pending_salary": len([r for r in salary_requests if r.get("status") == "pending"]),
            "total_salary_disbursed": sum(r.get("disbursed_amount", 0) for r in salary_requests if r.get("status") in ["approved", "disbursed"]),
            "total_expenses_approved": sum(e.get("amount", 0) for e in expenses if e.get("status") == "approved"),
            "total_vouchers": len(vouchers),
            "total_voucher_issued": sum(v.get("total", 0) for v in vouchers),
        }
    }

@api_router.get("/admin/users")
def get_all_users():
    users = supabase.table('users').select('*').execute().data or []
    for u in users:
        u.pop("password_hash", None)
    return {"success": True, "users": users, "total": len(users)}

@api_router.get("/admin/users/{user_id}")
def get_user(user_id: str):
    res = supabase.table('users').select('*').eq('id', user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="User not found")
    user = res.data[0]
    user.pop("password_hash", None)
    return {"success": True, "user": user}

@api_router.put("/admin/users/{user_id}/role")
def update_user_role(user_id: str, role: str):
    if role not in ["employee", "employer", "admin"]:
        raise HTTPException(status_code=400, detail="Invalid role")
    res = supabase.table('users').update({"role": role}).eq('id', user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="User not found")
    return {"success": True, "message": f"User role updated to {role}"}

@api_router.put("/admin/users/{user_id}")
def admin_update_user(user_id: str, data: dict):
    try:
        update = {}
        for field in ["name", "email", "mobile", "designation", "department", "joining_date",
                      "bank_account", "bank_name", "ifsc_code", "address", "employer_id", "employer_name"]:
            if field in data:
                update[field] = data[field]
        if "monthly_salary" in data:
            update["monthly_salary"] = float(data["monthly_salary"])
        if not update:
            raise HTTPException(status_code=400, detail="No valid fields to update")
        supabase.table('users').update(update).eq('id', user_id).execute()
        return {"success": True, "message": "Employee updated successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/admin/users/{user_id}/reset-password")
def admin_reset_password(user_id: str, data: dict):
    new_password = data.get("new_password", "")
    if len(new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    supabase.table('users').update({"password_hash": hash_password(new_password)}).eq('id', user_id).execute()
    return {"success": True, "message": "Password updated successfully"}

@api_router.delete("/admin/users/{user_id}")
def delete_user(user_id: str):
    res = supabase.table('users').delete().eq('id', user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="User not found")
    return {"success": True, "message": "User deleted successfully"}

@api_router.delete("/admin/employers/delete/{employer_id}")
def delete_employer(employer_id: str):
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
def get_analytics():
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
def get_admin_settings_deprecated():
    return get_platform_settings()

@api_router.get("/admin/platform-settings")
def get_platform_settings_api(employer_id: str = None):
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    return {"success": True, "settings": settings}

@api_router.get("/admin/employer-settings/{employer_id}")
def get_employer_settings_api(employer_id: str):
    return {"success": True, "settings": get_employer_settings(employer_id)}

@api_router.put("/admin/platform-settings")
def update_platform_settings_api(updates: PlatformSettingsUpdate, employer_id: str = None):
    if employer_id:
        existing = get_employer_settings(employer_id)
        update = {k: v for k, v in {
            "fee_slabs": updates.fee_slabs, "max_salary_percentage": updates.max_salary_percentage,
            "max_withdrawals_per_month": updates.max_withdrawals_per_month,
            "min_early_salary_amount": updates.min_early_salary_amount,
            "max_early_salary_amount": updates.max_early_salary_amount,
            "reimbursement_receipt_required_amount": updates.reimbursement_receipt_required_amount,
            "enabled_expense_categories": updates.enabled_expense_categories,
        }.items() if v is not None}
        existing.update(update)
        existing["employer_id"] = employer_id
        existing["updated_at"] = now_iso()
        existing.setdefault("id", str(uuid.uuid4()))
        supabase.table('employer_settings').upsert(existing, on_conflict="employer_id").execute()
        return {"success": True, "message": "Employer settings updated successfully", "settings": existing}
    else:
        settings = get_platform_settings()
        update = {k: v for k, v in {
            "fee_slabs": updates.fee_slabs, "max_salary_percentage": updates.max_salary_percentage,
            "max_withdrawals_per_month": updates.max_withdrawals_per_month,
            "min_early_salary_amount": updates.min_early_salary_amount,
            "max_early_salary_amount": updates.max_early_salary_amount,
            "reimbursement_receipt_required_amount": updates.reimbursement_receipt_required_amount,
            "enabled_expense_categories": updates.enabled_expense_categories,
        }.items() if v is not None}
        settings.update(update)
        supabase.table('platform_settings').upsert(settings).execute()
        return {"success": True, "message": "Settings updated successfully", "settings": settings}

@api_router.post("/admin/platform-settings/add-slab")
def add_fee_slab(slab: dict, employer_id: str = None):
    if not all(k in slab for k in ["min_amount", "max_amount", "fee"]):
        raise HTTPException(status_code=400, detail="Slab must have min_amount, max_amount, and fee")
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    fee_slabs = settings.get("fee_slabs", [])
    fee_slabs.append({"min_amount": slab["min_amount"], "max_amount": slab["max_amount"], "fee": slab["fee"]})
    fee_slabs = sorted(fee_slabs, key=lambda x: x["min_amount"])
    if employer_id:
        settings["fee_slabs"] = fee_slabs
        settings["employer_id"] = employer_id
        settings.setdefault("id", str(uuid.uuid4()))
        supabase.table('employer_settings').upsert(settings, on_conflict="employer_id").execute()
    else:
        supabase.table('platform_settings').update({"fee_slabs": fee_slabs}).eq('id', 'platform_settings').execute()
    return {"success": True, "message": "Fee slab added", "fee_slabs": fee_slabs}

@api_router.delete("/admin/platform-settings/remove-slab/{index}")
def remove_fee_slab(index: int, employer_id: str = None):
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    fee_slabs = settings.get("fee_slabs", [])
    if index < 0 or index >= len(fee_slabs):
        raise HTTPException(status_code=400, detail="Invalid slab index")
    fee_slabs.pop(index)
    if employer_id:
        settings["fee_slabs"] = fee_slabs
        settings.setdefault("id", str(uuid.uuid4()))
        supabase.table('employer_settings').upsert(settings, on_conflict="employer_id").execute()
    else:
        supabase.table('platform_settings').update({"fee_slabs": fee_slabs}).eq('id', 'platform_settings').execute()
    return {"success": True, "message": "Fee slab removed", "fee_slabs": fee_slabs}

@api_router.post("/admin/platform-settings/reset")
def reset_platform_settings():
    new_settings = {"id": "platform_settings", **DEFAULT_PLATFORM_SETTINGS}
    supabase.table('platform_settings').upsert(new_settings).execute()
    return {"success": True, "message": "Settings reset to defaults", "settings": new_settings}

# ===================== EMPLOYEE ENDPOINTS =====================

@api_router.get("/employee/{employee_id}")
def get_employee(employee_id: str):
    res = supabase.table('users').select('*').eq('employee_id', employee_id).execute()
    if not res.data:
        employee = default_employee_by_id(employee_id)
        if not employee:
            raise HTTPException(status_code=404, detail="Employee not found")
    else:
        employee = res.data[0]
    employee.pop("password_hash", None)
    if employee.get("employer_id"):
        emp_res = supabase.table('users').select('name').eq('id', employee["employer_id"]).execute()
        if emp_res.data:
            employee["employer_name"] = emp_res.data[0]["name"]
    return employee

@api_router.get("/early-salary/eligibility/{employee_id}")
def check_eligibility(employee_id: str):
    res = supabase.table('users').select('*').eq('employee_id', employee_id).execute()
    if not res.data:
        employee = default_employee_by_id(employee_id)
        if not employee:
            raise HTTPException(status_code=404, detail="Employee not found")
    else:
        employee = res.data[0]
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
    total_amount_requested = sum(r.get("advance_amount", 0) for r in existing_requests)
    employer_id = employee.get("employer_id")
    settings = get_employer_settings(employer_id) if employer_id else get_platform_settings()
    max_salary_percentage = settings.get("max_salary_percentage", 50.0)
    max_withdrawals = settings.get("max_withdrawals_per_month", 2)
    max_early_salary = settings.get("max_early_salary_amount", 100000)
    max_total_advance = min(employee["monthly_salary"] * (max_salary_percentage / 100), max_early_salary)
    remaining_advance_amount = max(0, max_total_advance - total_amount_requested)
    if requests_this_month >= max_withdrawals:
        return {"eligible": False, "reason": f"Maximum {max_withdrawals} early salary requests per month reached", "max_advance_amount": remaining_advance_amount, "monthly_salary": employee["monthly_salary"], "requests_this_month": requests_this_month, "max_requests_per_month": max_withdrawals}
    if remaining_advance_amount <= 0:
        return {"eligible": False, "reason": f"You have already requested ₹{total_amount_requested:,.0f} this month", "max_advance_amount": 0, "monthly_salary": employee["monthly_salary"], "requests_this_month": requests_this_month, "max_requests_per_month": max_withdrawals}
    return {
        "eligible": True, "max_advance_amount": remaining_advance_amount, "max_total_advance": max_total_advance,
        "total_amount_requested": total_amount_requested, "monthly_salary": employee["monthly_salary"],
        "bank_account": employee.get("bank_account", ""), "bank_name": employee.get("bank_name", ""),
        "max_salary_percentage": max_salary_percentage, "requests_this_month": requests_this_month,
        "max_requests_per_month": max_withdrawals, "remaining_requests": max_withdrawals - requests_this_month
    }

@api_router.post("/early-salary/request")
def request_early_salary(request: EarlySalaryRequestCreate):
    eligibility = check_eligibility(request.employee_id)
    if not eligibility["eligible"]:
        raise HTTPException(status_code=400, detail=eligibility["reason"])
    if request.advance_amount > eligibility["max_advance_amount"]:
        raise HTTPException(status_code=400, detail=f"Advance amount exceeds maximum allowed (₹{eligibility['max_advance_amount']})")
    if request.advance_amount < 1000:
        raise HTTPException(status_code=400, detail="Minimum advance amount is ₹1,000")
    platform_fee = calculate_platform_fee(request.advance_amount)
    disbursed_amount = request.advance_amount - platform_fee
    early_salary = {
        "id": str(uuid.uuid4()), "employee_id": request.employee_id,
        "request_date": now_iso(), "advance_amount": request.advance_amount,
        "platform_fee": platform_fee, "disbursed_amount": disbursed_amount,
        "status": "pending", "transfer_status": "pending", "repayment_date": "", "repaid": False,
    }
    supabase.table('early_salary_requests').insert(early_salary).execute()
    return {"success": True, "message": "Early salary request submitted successfully! Awaiting employer approval.", "request": early_salary}

@api_router.post("/early-salary/initiate-transfer/{request_id}")
def initiate_transfer(request_id: str):
    res = supabase.table('early_salary_requests').select('id').eq('id', request_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Request not found")
    supabase.table('early_salary_requests').update({"transfer_status": "initiated", "status": "disbursed"}).eq('id', request_id).execute()
    return {"message": "Transfer initiated successfully", "request_id": request_id}

@api_router.get("/early-salary/history/{employee_id}")
def get_early_salary_history(employee_id: str):
    requests = supabase.table('early_salary_requests').select('*').eq('employee_id', employee_id).order('request_date', desc=True).execute().data or []
    return {"success": True, "history": requests}

@api_router.get("/admin/early-salary")
def admin_get_all_salary_requests():
    requests = supabase.table('early_salary_requests').select('*').order('request_date', desc=True).execute().data or []
    return {"success": True, "requests": requests}

@api_router.get("/admin/vouchers")
def admin_get_all_vouchers():
    vouchers = supabase.table('vouchers').select('*').execute().data or []
    return {"success": True, "vouchers": vouchers}

@api_router.get("/vouchers/{employee_id}")
def get_vouchers(employee_id: str):
    vouchers = supabase.table('vouchers').select('*').eq('employee_id', employee_id).execute().data or []
    return {"success": True, "vouchers": vouchers}

@api_router.get("/voucher/{voucher_id}")
def get_voucher(voucher_id: str):
    res = supabase.table('vouchers').select('*').eq('id', voucher_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Voucher not found")
    return res.data[0]

@api_router.get("/transactions/{employee_id}")
def get_transactions(employee_id: str, category: Optional[str] = None):
    query = supabase.table('transactions').select('*').eq('employee_id', employee_id)
    if category:
        query = query.eq('type', category)
    return query.order('date', desc=True).execute().data or []

@api_router.post("/expenses/submit")
def submit_expense(request: ExpenseRequest):
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    settings = get_platform_settings()
    enabled_categories = settings.get("enabled_expense_categories", DEFAULT_PLATFORM_SETTINGS["enabled_expense_categories"])
    if request.category not in enabled_categories and request.category not in ["travel", "conveyance"]:
        raise HTTPException(status_code=400, detail="Expense category is not enabled")
    receipt_limit = float(settings.get("reimbursement_receipt_required_amount", 1000) or 1000)
    has_receipt = bool(request.receipt.get("name") or request.receipt.get("uri") or request.receipt.get("url"))
    if request.amount > receipt_limit and not has_receipt:
        raise HTTPException(status_code=400, detail=f"Receipt is required for reimbursements above ₹{receipt_limit:,.0f}")
    claim_number = f"EXP-{datetime.utcnow().strftime('%Y%m%d')}-{str(uuid.uuid4())[:6].upper()}"
    expense = {
        "id": str(uuid.uuid4()), "employee_id": request.employee_id, "claim_number": claim_number,
        "category": request.category, "amount": request.amount, "description": request.description,
        "details": request.details, "receipt": request.receipt, "expense_date": request.expense_date,
        "status": "pending", "submitted_at": now_iso(), "reviewed_at": "",
        "approver_remarks": "", "payout_status": "not_credited", "credited_to_wallet_at": "",
    }
    try:
        supabase.table('expenses').insert(expense).execute()
    except Exception as e:
        logger.warning(f"Extended expense insert failed, retrying legacy insert: {str(e)}")
        legacy_expense = {
            "id": expense["id"], "employee_id": request.employee_id, "category": request.category,
            "amount": request.amount, "description": request.description, "status": "pending", "submitted_at": expense["submitted_at"],
        }
        supabase.table('expenses').insert(legacy_expense).execute()
    return {"success": True, "message": "Expense submitted successfully! Your request is pending approval.", "expense": expense}

@api_router.get("/expenses/{employee_id}")
def get_expenses(employee_id: str):
    expenses = supabase.table('expenses').select('*').eq('employee_id', employee_id).order('submitted_at', desc=True).execute().data or []
    return {"success": True, "expenses": [normalize_expense(e) for e in expenses]}

@api_router.get("/wallet/balance/{employee_id}")
def get_wallet_balance(employee_id: str):
    expenses = supabase.table('expenses').select('amount').eq('employee_id', employee_id).eq('status', 'approved').execute().data or []
    total_approved = sum(e.get("amount", 0) for e in expenses)
    withdrawals = supabase.table('withdrawals').select('amount').eq('employee_id', employee_id).in_('status', ['pending', 'approved', 'processing', 'completed']).execute().data or []
    total_withdrawn = sum(w.get("amount", 0) for w in withdrawals)
    return {
        "success": True, "total_approved": total_approved, "total_withdrawn": total_withdrawn,
        "available_balance": max(0, total_approved - total_withdrawn),
        "approved_expenses_count": len(expenses), "withdrawals_count": len(withdrawals)
    }

@api_router.post("/wallet/withdraw")
def request_withdrawal(request: WithdrawalRequestCreate):
    emp_res = supabase.table('users').select('*').eq('employee_id', request.employee_id).execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee = emp_res.data[0]
    expenses = supabase.table('expenses').select('amount').eq('employee_id', request.employee_id).eq('status', 'approved').execute().data or []
    total_approved = sum(e.get("amount", 0) for e in expenses)
    withdrawals = supabase.table('withdrawals').select('amount').eq('employee_id', request.employee_id).in_('status', ['pending', 'approved', 'processing', 'completed']).execute().data or []
    total_withdrawn = sum(w.get("amount", 0) for w in withdrawals)
    available_balance = total_approved - total_withdrawn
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
def get_withdrawal_history(employee_id: str):
    withdrawals = supabase.table('withdrawals').select('*').eq('employee_id', employee_id).order('request_date', desc=True).execute().data or []
    return {"success": True, "withdrawals": withdrawals}

# ===================== BBPS BILL PAY =====================

@api_router.get("/bbps/categories")
def get_bbps_categories():
    return {"success": True, "provider": "mock", "categories": bbps_adapter.list_categories()}

@api_router.get("/bbps/billers")
def get_bbps_billers(category: str):
    return {"success": True, "provider": "mock", "billers": bbps_adapter.list_billers(category)}

@api_router.post("/bbps/bill-fetch")
def create_bbps_bill_fetch(request: BbpsBillFetchRequest):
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
def get_bbps_bill_fetch(fetch_id: str):
    record = fetch_from_table_or_memory("bbps_bill_fetches", fetch_id, BBPS_MEMORY_FETCHES)
    if not record:
        raise HTTPException(status_code=404, detail="Bill fetch not found")
    return {"success": True, "bill_fetch": record}

@api_router.post("/bbps/payments")
def create_bbps_payment(request: BbpsPaymentRequest):
    fetch_record = fetch_from_table_or_memory("bbps_bill_fetches", request.bill_fetch_id, BBPS_MEMORY_FETCHES) if request.bill_fetch_id else None
    if fetch_record and request.amount < float(fetch_record.get("amount") or 0):
        raise HTTPException(status_code=400, detail="Payment amount cannot be below fetched bill amount")
    if request.idempotency_key:
        try:
            existing = supabase.table('bbps_payments').select('*').eq('idempotency_key', request.idempotency_key).execute()
            if existing.data:
                return {"success": True, "payment": existing.data[0], "idempotent": True}
        except Exception:
            existing_memory = next((p for p in BBPS_MEMORY_PAYMENTS.values() if p.get("idempotency_key") == request.idempotency_key), None)
            if existing_memory:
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
def get_bbps_payment(payment_id: str):
    record = fetch_from_table_or_memory("bbps_payments", payment_id, BBPS_MEMORY_PAYMENTS)
    if not record:
        raise HTTPException(status_code=404, detail="Payment not found")
    return {"success": True, "payment": record}

@api_router.post("/bbps/webhook/{provider}")
def bbps_webhook(provider: str, request: BbpsWebhookRequest):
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

@api_router.get("/")
def root():
    return {"message": "Employee Voucher & Early Salary API"}

@api_router.post("/init-demo-data")
def init_demo_data():
    return {"message": "Demo data initialized successfully"}

@api_router.post("/admin/init-demo-jobs")
def init_demo_jobs():
    return {"success": True, "message": "Demo jobs initialized"}

@api_router.get("/admin/jobs")
def admin_get_all_jobs():
    return {"success": True, "jobs": [], "total": 0}

# ===================== CONVEYANCE =====================
# Run schema.sql in Supabase SQL editor to create conveyance_requests and location_history tables.

@api_router.post("/conveyance/submit")
def submit_conveyance(request: ConveyanceSubmitRequest):
    if request.amount_claimed <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    emp_res = supabase.table('users').select('name,employer_id').eq('employee_id', request.employee_id).execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    emp = emp_res.data[0]
    request_id = str(uuid.uuid4())
    record = {
        "id": request_id,
        "employee_id": request.employee_id,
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
                "employee_id": request.employee_id,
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
def get_my_conveyances(employee_id: str):
    requests = supabase.table('conveyance_requests').select('*').eq('employee_id', employee_id).order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests}

@api_router.get("/conveyance/employer/{employer_id}")
def get_employer_conveyances(employer_id: str):
    all_req = supabase.table('conveyance_requests').select('*').eq('employer_id', employer_id).order('submitted_at', desc=True).execute().data or []
    pending = [r for r in all_req if r.get('status') == 'pending_l1']
    return {"success": True, "requests": all_req, "pending": pending, "pending_count": len(pending)}

@api_router.get("/conveyance/pending/l2")
def get_l2_pending():
    requests = supabase.table('conveyance_requests').select('*').eq('status', 'pending_l2').order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests, "total": len(requests)}

@api_router.get("/conveyance/pending/hr")
def get_hr_pending():
    requests = supabase.table('conveyance_requests').select('*').eq('status', 'pending_hr').order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests, "total": len(requests)}

@api_router.get("/conveyance/all")
def get_all_conveyances(status: Optional[str] = None):
    query = supabase.table('conveyance_requests').select('*')
    if status:
        query = query.eq('status', status)
    requests = query.order('submitted_at', desc=True).execute().data or []
    return {"success": True, "requests": requests, "total": len(requests)}

@api_router.put("/conveyance/{request_id}/review")
def review_conveyance(request_id: str, data: ConveyanceReviewRequest):
    if data.action not in ['approved', 'rejected']:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    if data.level not in ['l1', 'l2', 'hr']:
        raise HTTPException(status_code=400, detail="Level must be l1, l2, or hr")
    req_res = supabase.table('conveyance_requests').select('*').eq('id', request_id).execute()
    if not req_res.data:
        raise HTTPException(status_code=404, detail="Conveyance request not found")
    req = req_res.data[0]
    update = {
        f"{data.level}_status": data.action,
        f"{data.level}_comment": data.comment,
        f"{data.level}_reviewed_at": now_iso(),
        f"{data.level}_reviewer_name": data.reviewer_name,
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
def get_location_history(conveyance_request_id: str):
    waypoints = supabase.table('location_history').select('*').eq('conveyance_request_id', conveyance_request_id).order('captured_at').execute().data or []
    return {"success": True, "waypoints": waypoints, "total": len(waypoints)}

@api_router.get("/location/employee/{employee_id}")
def get_employee_location_history(employee_id: str):
    waypoints = supabase.table('location_history').select('*').eq('employee_id', employee_id).order('captured_at', desc=True).execute().data or []
    return {"success": True, "waypoints": waypoints, "total": len(waypoints)}

app.include_router(api_router)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

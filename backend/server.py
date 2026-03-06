from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
import uuid
import random
from datetime import datetime, timedelta, timezone
from bson import ObjectId
import pandas as pd
from io import BytesIO
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Password hashing (simple for demo - use bcrypt in production)
import hashlib

def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()

def verify_password(password: str, hashed: str) -> bool:
    return hash_password(password) == hashed

# Define Models
class Employee(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    email: str
    monthly_salary: float
    joining_date: str  # ISO format date
    bank_account: str
    bank_name: str
    ifsc_code: str

class EarlySalaryRequest(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    employee_id: str
    request_date: datetime = Field(default_factory=datetime.utcnow)
    advance_amount: float
    platform_fee: float
    disbursed_amount: float  # advance_amount - platform_fee
    status: str = "approved"  # approved, disbursed, repaid
    transfer_status: str = "pending"  # pending, initiated, completed
    repayment_date: Optional[str] = None
    repaid: bool = False

class EarlySalaryRequestCreate(BaseModel):
    employee_id: str
    advance_amount: float

class Voucher(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    employee_id: str
    name: str
    icon: str
    balance: float
    total: float
    expiry: str
    category: str
    color: str
    transactions: int

class Transaction(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    employee_id: str
    merchant: str
    amount: float
    date: str
    type: str
    icon: str

# Withdrawal Models
class WithdrawalRequest(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    employee_id: str
    amount: float
    bank_account: str
    bank_name: str
    ifsc_code: str
    status: str = "pending"  # pending, approved, processing, completed, rejected
    request_date: datetime = Field(default_factory=datetime.utcnow)
    processed_date: Optional[datetime] = None
    remarks: Optional[str] = None

class WithdrawalRequestCreate(BaseModel):
    employee_id: str
    amount: float

# Platform Settings Models
class FeeSlab(BaseModel):
    min_amount: float
    max_amount: float
    fee: float

class PlatformSettings(BaseModel):
    # Early Salary Settings
    fee_slabs: List[FeeSlab] = [
        FeeSlab(min_amount=0, max_amount=25000, fee=499),
        FeeSlab(min_amount=25001, max_amount=50000, fee=699),
        FeeSlab(min_amount=50001, max_amount=100000, fee=999),
    ]
    max_salary_percentage: float = 50.0  # Maximum % of salary allowed for early salary
    max_withdrawals_per_month: int = 2  # Maximum withdrawals allowed per month
    min_early_salary_amount: float = 1000  # Minimum amount for early salary
    max_early_salary_amount: float = 100000  # Maximum amount for early salary

class PlatformSettingsUpdate(BaseModel):
    fee_slabs: Optional[List[dict]] = None
    max_salary_percentage: Optional[float] = None
    max_withdrawals_per_month: Optional[int] = None
    min_early_salary_amount: Optional[float] = None
    max_early_salary_amount: Optional[float] = None

# Default platform settings (used when no employer-specific settings exist)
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
}

# Helper function to get employer-specific settings
async def get_employer_settings(employer_id: str = None):
    """Get settings for a specific employer, or default if no employer specified"""
    if employer_id:
        # Try to get employer-specific settings
        settings = await db.employer_settings.find_one({"employer_id": employer_id})
        if settings:
            settings.pop("_id", None)
            return settings
    
    # Return default settings if no employer-specific settings exist
    return {
        "employer_id": employer_id,
        **DEFAULT_PLATFORM_SETTINGS
    }

# Helper function to get platform settings (kept for backward compatibility)
async def get_platform_settings():
    # Clean up old format settings
    await db.platform_settings.delete_many({"type": "platform"})
    
    # Check for default global settings
    settings = await db.platform_settings.find_one({"id": "platform_settings"})
    
    if not settings or "fee_slabs" not in settings:
        new_settings = {
            "id": "platform_settings",
            **DEFAULT_PLATFORM_SETTINGS
        }
        await db.platform_settings.update_one(
            {"id": "platform_settings"},
            {"$set": new_settings},
            upsert=True
        )
        settings = new_settings
    
    settings.pop("_id", None)
    return settings

# Helper function to calculate platform fee based on settings
async def calculate_platform_fee_dynamic(advance_amount: float) -> float:
    settings = await get_platform_settings()
    fee_slabs = settings.get("fee_slabs", DEFAULT_PLATFORM_SETTINGS["fee_slabs"])
    
    for slab in sorted(fee_slabs, key=lambda x: x["min_amount"]):
        if slab["min_amount"] <= advance_amount <= slab["max_amount"]:
            return slab["fee"]
    
    # If no matching slab, use highest slab fee
    if fee_slabs:
        return max(slab["fee"] for slab in fee_slabs)
    return 999  # Default fee

# Helper function to calculate platform fee (synchronous fallback)
def calculate_platform_fee(advance_amount: float) -> float:
    if advance_amount <= 25000:
        return 499
    elif advance_amount <= 50000:
        return 699
    elif advance_amount <= 100000:
        return 999
    else:
        raise ValueError("Advance amount exceeds maximum limit of ₹1,00,000")

# Auth Models
class SignupRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    role: str = "employee"  # employee, employer, admin

class LoginRequest(BaseModel):
    email: str
    password: str

class UserModel(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    email: str
    mobile: str
    password_hash: str
    role: str = "employee"  # employee, employer, admin
    employee_id: str = "emp_001"  # Link to employee
    company_name: Optional[str] = None  # For employers
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Job Models
class JobPost(BaseModel):
    title: str
    company: str
    location: str
    salary_range: str
    job_type: str  # full-time, part-time, contract
    description: str
    requirements: List[str]
    
class JobApplication(BaseModel):
    job_id: str
    applicant_name: str
    applicant_email: str
    applicant_phone: str
    resume_url: Optional[str] = None
    cover_letter: Optional[str] = None

# Push Notification Models
class PushTokenRegister(BaseModel):
    userId: str
    expoPushToken: str
    devicePlatform: Optional[str] = None

class NotificationPayload(BaseModel):
    userId: str
    title: str
    body: str
    data: Optional[dict] = None

class BroadcastNotification(BaseModel):
    title: str
    body: str
    data: Optional[dict] = None
    targetRole: Optional[str] = None  # employee, employer, or None for all

# Auth Endpoints
@api_router.post("/signup")
async def signup(request: SignupRequest):
    """Register a new user"""
    # Validate inputs
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    
    if len(request.email) < 2:
        raise HTTPException(status_code=400, detail="Please enter a valid user ID or email")
    
    if len(request.mobile) != 10 or not request.mobile.isdigit():
        raise HTTPException(status_code=400, detail="Invalid mobile number. Please enter 10 digits.")
    
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    
    if request.role not in ["employee", "employer", "admin"]:
        raise HTTPException(status_code=400, detail="Invalid role")
    
    # Check if user already exists (only check email for demo)
    existing_user = await db.users.find_one({"email": request.email})
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered. Please login.")
    
    # Create user
    user = {
        "id": str(uuid.uuid4()),
        "name": request.name,
        "email": request.email,
        "mobile": request.mobile,
        "password_hash": hash_password(request.password),
        "role": request.role,
        "employee_id": "emp_001" if request.role == "employee" else None,
        "created_at": datetime.utcnow()
    }
    
    await db.users.insert_one(user)
    
    # Remove password hash from response
    user.pop("_id", None)
    user.pop("password_hash", None)
    
    logging.info(f"New user registered: {request.email} as {request.role}")
    
    return {
        "success": True,
        "message": "Account created successfully",
        "user": user
    }

@api_router.post("/login")
async def login(request: LoginRequest):
    """Login with email/username and password"""
    # Find user by email (case-insensitive)
    login_id = request.email.strip()
    user = await db.users.find_one({"email": {"$regex": f"^{login_id}$", "$options": "i"}})
    
    if not user:
        raise HTTPException(status_code=400, detail="Invalid email or password")
    
    # Verify password
    if not verify_password(request.password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="Invalid email or password")
    
    # Remove sensitive data from response
    user.pop("_id", None)
    user.pop("password_hash", None)
    
    logging.info(f"User logged in: {request.email}")
    
    return {
        "success": True,
        "message": "Login successful",
        "user": user
    }

@api_router.post("/logout")
async def logout():
    """Logout user (clears session on client side)"""
    return {"success": True, "message": "Logged out successfully"}

# Forgot Password Endpoints
class ForgotPasswordRequest(BaseModel):
    email: str

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

@api_router.post("/forgot-password")
async def forgot_password(request: ForgotPasswordRequest):
    """Generate a password reset token"""
    login_id = request.email.strip()
    user = await db.users.find_one({"email": {"$regex": f"^{login_id}$", "$options": "i"}})
    if not user:
        raise HTTPException(status_code=400, detail="No account found with this email")
    
    token = str(uuid.uuid4())
    await db.password_resets.insert_one({
        "token": token,
        "email": request.email,
        "created_at": datetime.utcnow(),
        "used": False
    })
    
    return {
        "success": True,
        "message": "Password reset token generated",
        "token": token
    }

@api_router.post("/reset-password")
async def reset_password(request: ResetPasswordRequest):
    """Reset password using token"""
    if len(request.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    
    reset_record = await db.password_resets.find_one({
        "token": request.token,
        "used": False
    })
    
    if not reset_record:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    
    token_age = (datetime.utcnow() - reset_record["created_at"]).total_seconds()
    if token_age > 3600:
        raise HTTPException(status_code=400, detail="Reset token has expired. Please request a new one.")
    
    result = await db.users.update_one(
        {"email": reset_record["email"]},
        {"$set": {"password_hash": hash_password(request.new_password)}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=400, detail="Failed to update password")
    
    await db.password_resets.update_one(
        {"token": request.token},
        {"$set": {"used": True}}
    )
    
    return {"success": True, "message": "Password reset successfully. You can now login."}

# ===================== ADMIN SETTINGS =====================

@api_router.get("/admin/settings")
async def get_admin_settings_deprecated():
    """DEPRECATED: Use /admin/platform-settings instead"""
    settings = await get_platform_settings()
    return settings

@api_router.put("/admin/settings")
async def update_admin_settings_deprecated(platform_fee: float, employee_fee: float):
    """DEPRECATED: Use /admin/platform-settings instead"""
    return {"success": True, "message": "Please use /admin/platform-settings endpoint instead"}

# ===================== EMPLOYER ENDPOINTS =====================

# --- Employer: Employee Management ---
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

@api_router.put("/employer/employees/{employee_id}")
async def update_employee(employee_id: str, data: dict):
    """Update employee details"""
    try:
        user_update = {}
        if "name" in data: user_update["name"] = data["name"]
        if "email" in data: user_update["email"] = data["email"]
        if "mobile" in data: user_update["mobile"] = data["mobile"]
        if "monthly_salary" in data: user_update["monthly_salary"] = float(data["monthly_salary"])
        if "designation" in data: user_update["designation"] = data["designation"]
        if "department" in data: user_update["department"] = data["department"]
        if "bank_account" in data: user_update["bank_account"] = data["bank_account"]
        if "bank_name" in data: user_update["bank_name"] = data["bank_name"]
        if "ifsc_code" in data: user_update["ifsc_code"] = data["ifsc_code"]
        if "joining_date" in data: user_update["joining_date"] = data["joining_date"]
        
        if user_update:
            await db.users.update_one({"employee_id": employee_id}, {"$set": user_update})
        
        emp_update = {}
        if "name" in data: emp_update["name"] = data["name"]
        if "email" in data: emp_update["email"] = data["email"]
        if "mobile" in data: emp_update["mobile"] = data["mobile"]
        if "monthly_salary" in data: emp_update["monthly_salary"] = float(data["monthly_salary"])
        if "bank_account" in data: emp_update["bank_account"] = data["bank_account"]
        if "bank_name" in data: emp_update["bank_name"] = data["bank_name"]
        if "ifsc_code" in data: emp_update["ifsc_code"] = data["ifsc_code"]
        if "joining_date" in data: emp_update["joining_date"] = data["joining_date"]
        
        if emp_update:
            await db.employees.update_one({"id": employee_id}, {"$set": emp_update})
        
        return {"success": True, "message": "Employee updated successfully"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/employer/employees")
async def employer_add_employee(request: AddEmployeeRequest, employer_id: str = ""):
    """Employer: Add a new employee"""
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if len(request.email) < 2:
        raise HTTPException(status_code=400, detail="Please enter a valid email")
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    
    existing = await db.users.find_one({"email": {"$regex": f"^{request.email}$", "$options": "i"}})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    emp_id = f"emp_{str(uuid.uuid4())[:8]}"
    user = {
        "id": str(uuid.uuid4()),
        "name": request.name,
        "email": request.email,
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
        "created_at": datetime.utcnow(),
    }
    await db.users.insert_one(user)
    
    # Also create in employees collection for profile/eligibility endpoints
    employee_profile = {
        "id": emp_id,
        "name": request.name,
        "email": request.email,
        "mobile": request.mobile,
        "monthly_salary": request.monthly_salary,
        "joining_date": request.joining_date or datetime.utcnow().strftime("%Y-%m-%d"),
        "bank_account": request.bank_account,
        "bank_name": request.bank_name,
        "ifsc_code": request.ifsc_code,
        "created_at": datetime.utcnow(),
    }
    # Check if employee already exists in employees collection
    existing = await db.employees.find_one({"id": emp_id})
    if not existing:
        await db.employees.insert_one(employee_profile)
    
    user.pop("_id", None)
    user.pop("password_hash", None)
    return {"success": True, "message": "Employee added successfully", "employee": user}

@api_router.get("/employer/employees")
async def employer_get_employees(employer_id: str = ""):
    """Get all employees (optionally filtered by employer)"""
    query = {"role": "employee"}
    if employer_id:
        query["employer_id"] = employer_id
    users = await db.users.find(query).sort("created_at", -1).to_list(500)
    for u in users:
        u.pop("_id", None)
        u.pop("password_hash", None)
    return {"success": True, "employees": users}

@api_router.get("/employer/employees/{user_id}")
async def employer_get_employee(user_id: str):
    """Get single employee profile"""
    user = await db.users.find_one({"id": user_id, "role": "employee"})
    if not user:
        raise HTTPException(status_code=404, detail="Employee not found")
    user.pop("_id", None)
    user.pop("password_hash", None)
    return {"success": True, "employee": user}

@api_router.delete("/employer/employees/{user_id}")
async def employer_delete_employee(user_id: str):
    """Delete an employee"""
    result = await db.users.delete_one({"id": user_id, "role": "employee"})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Employee not found")
    return {"success": True, "message": "Employee deleted successfully"}

# --- Employer: Expense Approval ---
@api_router.get("/employer/expenses")
async def employer_get_expenses(employer_id: str):
    """Get all expenses for approval (filtered by employer)"""
    # Get employee_ids for this employer
    employees = await db.users.find({"employer_id": employer_id, "role": "employee"}).to_list(500)
    emp_ids = [e.get("employee_id") for e in employees if e.get("employee_id")]
    
    # Filter expenses by these employee_ids
    if emp_ids:
        expenses = await db.expenses.find({"employee_id": {"$in": emp_ids}}).sort("submitted_at", -1).to_list(500)
    else:
        expenses = []
    
    for e in expenses:
        e.pop("_id", None)
    
    # Fetch all employees in bulk to avoid N+1 queries
    if emp_ids:
        employees = await db.users.find({"employee_id": {"$in": emp_ids}}, {"_id": 0, "employee_id": 1, "name": 1}).to_list(500)
        emp_map = {emp["employee_id"]: emp["name"] for emp in employees}
    else:
        emp_map = {}
    
    # Attach employee name using lookup
    for e in expenses:
        e["employee_name"] = emp_map.get(e.get("employee_id"), "Unknown")
    return {"success": True, "expenses": expenses}

@api_router.put("/employer/expenses/{expense_id}/approve")
async def employer_approve_expense(expense_id: str, action: str = "approved"):
    """Approve or reject an expense"""
    if action not in ["approved", "rejected"]:
        raise HTTPException(status_code=400, detail="Action must be 'approved' or 'rejected'")
    result = await db.expenses.update_one(
        {"id": expense_id},
        {"$set": {"status": action, "reviewed_at": datetime.utcnow().isoformat()}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Expense not found")
    return {"success": True, "message": f"Expense {action} successfully"}

# --- Employer: Early Salary Approval ---
@api_router.get("/employer/early-salary")
async def employer_get_salary_requests(employer_id: str):
    """Get all early salary requests (filtered by employer)"""
    # Get employee_ids for this employer
    employees = await db.users.find({"employer_id": employer_id, "role": "employee"}).to_list(500)
    emp_ids = [e.get("employee_id") for e in employees if e.get("employee_id")]
    
    # Filter salary requests by these employee_ids
    if emp_ids:
        requests = await db.early_salary_requests.find({"employee_id": {"$in": emp_ids}}).sort("request_date", -1).to_list(500)
    else:
        requests = []
    
    for r in requests:
        r.pop("_id", None)
        if isinstance(r.get("request_date"), datetime):
            r["request_date"] = r["request_date"].isoformat()
    
    # Fetch all employees in bulk to avoid N+1 queries
    if emp_ids:
        employees = await db.users.find({"employee_id": {"$in": emp_ids}}, {"_id": 0, "employee_id": 1, "name": 1}).to_list(500)
        emp_map = {emp["employee_id"]: emp["name"] for emp in employees}
    else:
        emp_map = {}
    
    # Attach employee name using lookup
    for r in requests:
        r["employee_name"] = emp_map.get(r.get("employee_id"), "Unknown")
    return {"success": True, "requests": requests}

@api_router.put("/employer/early-salary/{request_id}/approve")
async def employer_approve_salary(request_id: str, action: str = "approved"):
    """Approve or reject early salary request"""
    if action not in ["approved", "rejected", "disbursed"]:
        raise HTTPException(status_code=400, detail="Invalid action")
    update = {"status": action}
    if action == "disbursed":
        update["transfer_status"] = "completed"
    result = await db.early_salary_requests.update_one(
        {"id": request_id}, {"$set": update}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Request not found")
    return {"success": True, "message": f"Early salary request {action}"}

# --- Employer: UPI Voucher Management ---
class CreateVoucherRequest(BaseModel):
    employee_id: str
    name: str
    category: str
    total: float
    expiry: str = ""
    upi_id: str = ""

@api_router.post("/employer/vouchers/create")
async def employer_create_voucher(request: CreateVoucherRequest):
    """Create and issue a UPI voucher to an employee"""
    if request.total <= 0:
        raise HTTPException(status_code=400, detail="Voucher amount must be positive")
    
    emp = await db.users.find_one({"employee_id": request.employee_id})
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    
    colors = ["#f97316", "#3b82f6", "#22c55e", "#a855f7", "#ec4899"]
    icons = ["food", "car-outline", "medical-bag", "gift", "shopping"]
    
    voucher = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "employee_name": emp.get("name", "Unknown"),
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
        "issued_at": datetime.utcnow().isoformat(),
    }
    await db.vouchers.insert_one(voucher)
    voucher.pop("_id", None)
    return {"success": True, "message": "Voucher created and issued", "voucher": voucher}

@api_router.get("/employer/vouchers")
async def employer_get_vouchers(employer_id: str):
    """Get all vouchers issued by this employer"""
    # Get employee_ids for this employer
    employees = await db.users.find({"employer_id": employer_id, "role": "employee"}).to_list(500)
    emp_ids = [e.get("employee_id") for e in employees if e.get("employee_id")]
    
    # Filter vouchers by these employee_ids
    if emp_ids:
        vouchers = await db.vouchers.find({"employee_id": {"$in": emp_ids}}).sort("issued_at", -1).to_list(500)
    else:
        vouchers = []
    
    for v in vouchers:
        v.pop("_id", None)
    return {"success": True, "vouchers": vouchers}

# --- Employer: Reports ---
@api_router.get("/employer/reports/early-salary")
async def employer_salary_report(employer_id: str):
    """Early salary report with summary (filtered by employer)"""
    # Get employee_ids for this employer
    employees = await db.users.find({"employer_id": employer_id, "role": "employee"}).to_list(500)
    emp_ids = [e.get("employee_id") for e in employees if e.get("employee_id")]
    
    # Filter salary requests by these employee_ids
    if emp_ids:
        requests = await db.early_salary_requests.find({"employee_id": {"$in": emp_ids}}).sort("request_date", -1).to_list(500)
    else:
        requests = []
    
    # Bulk fetch employee names to avoid N+1 queries
    employee_lookup = {e.get("employee_id"): e.get("name", "Unknown") for e in employees}
    
    for r in requests:
        r.pop("_id", None)
        if isinstance(r.get("request_date"), datetime):
            r["request_date"] = r["request_date"].isoformat()
        r["employee_name"] = employee_lookup.get(r.get("employee_id"), "Unknown")
    
    total_disbursed = sum(r.get("disbursed_amount", 0) for r in requests if r.get("status") in ["approved", "disbursed"])
    total_fee = sum(r.get("platform_fee", 0) for r in requests if r.get("status") in ["approved", "disbursed"])
    
    return {
        "success": True,
        "requests": requests,
        "summary": {
            "total_requests": len(requests),
            "total_disbursed": total_disbursed,
            "total_fee": total_fee,
            "pending": len([r for r in requests if r["status"] == "pending"]),
            "approved": len([r for r in requests if r["status"] in ["approved", "disbursed"]]),
        }
    }

@api_router.get("/employer/reports/vouchers")
async def employer_voucher_report(employer_id: str):
    """Voucher report with summary (filtered by employer)"""
    # Get employee_ids for this employer
    employees = await db.users.find({"employer_id": employer_id, "role": "employee"}).to_list(500)
    emp_ids = [e.get("employee_id") for e in employees if e.get("employee_id")]
    
    # Filter vouchers by these employee_ids
    if emp_ids:
        vouchers = await db.vouchers.find({"employee_id": {"$in": emp_ids}}).to_list(500)
    else:
        vouchers = []
    
    for v in vouchers:
        v.pop("_id", None)
    
    total_issued = sum(v.get("total", 0) for v in vouchers)
    total_balance = sum(v.get("balance", 0) for v in vouchers)
    total_used = total_issued - total_balance
    
    return {
        "success": True,
        "vouchers": vouchers,
        "summary": {
            "total_vouchers": len(vouchers),
            "total_issued": total_issued,
            "total_balance": total_balance,
            "total_used": total_used,
            "active": len([v for v in vouchers if v.get("status") == "active" or v.get("balance", 0) > 0]),
        }
    }
    return {"success": True, "message": f"Application status updated to {status}"}

# ===================== ADMIN ENDPOINTS =====================

# --- Admin: Employer Management ---
class CreateEmployerRequest(BaseModel):
    name: str
    email: str
    mobile: str
    password: str
    company_name: str = ""

@api_router.post("/admin/employers/create")
async def admin_create_employer(request: CreateEmployerRequest):
    """Admin: Create a new employer"""
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    if len(request.email) < 2:
        raise HTTPException(status_code=400, detail="Email is required")
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    
    existing = await db.users.find_one({"email": {"$regex": f"^{request.email}$", "$options": "i"}})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    employer = {
        "id": str(uuid.uuid4()),
        "name": request.name,
        "email": request.email,
        "mobile": request.mobile,
        "password_hash": hash_password(request.password),
        "role": "employer",
        "company_name": request.company_name,
        "employee_id": None,
        "created_at": datetime.utcnow(),
    }
    await db.users.insert_one(employer)
    employer.pop("_id", None)
    employer.pop("password_hash", None)
    return {"success": True, "message": "Employer created successfully", "employer": employer}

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

@api_router.post("/admin/employees/create")
async def admin_create_employee(request: AdminAddEmployeeRequest):
    """Admin: Add employee under a specific employer"""
    if len(request.name) < 2:
        raise HTTPException(status_code=400, detail="Name must be at least 2 characters")
    
    employer = await db.users.find_one({"id": request.employer_id, "role": "employer"})
    if not employer:
        raise HTTPException(status_code=404, detail="Employer not found")
    
    existing = await db.users.find_one({"email": {"$regex": f"^{request.email}$", "$options": "i"}})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    emp_id = f"emp_{str(uuid.uuid4())[:8]}"
    user = {
        "id": str(uuid.uuid4()),
        "name": request.name,
        "email": request.email,
        "mobile": request.mobile,
        "password_hash": hash_password(request.password),
        "role": "employee",
        "employee_id": emp_id,
        "employer_id": request.employer_id,
        "employer_name": employer.get("name", ""),
        "monthly_salary": request.monthly_salary,
        "designation": request.designation,
        "department": request.department,
        "created_at": datetime.utcnow(),
    }
    await db.users.insert_one(user)
    
    # Also create in employees collection for profile/eligibility endpoints
    employee_profile = {
        "id": emp_id,
        "name": request.name,
        "email": request.email,
        "mobile": request.mobile,
        "monthly_salary": request.monthly_salary,
        "joining_date": request.joining_date or datetime.utcnow().strftime("%Y-%m-%d"),
        "bank_account": request.bank_account,
        "bank_name": request.bank_name,
        "ifsc_code": request.ifsc_code,
        "employer_id": request.employer_id,
        "designation": request.designation,
        "department": request.department,
        "created_at": datetime.utcnow(),
    }
    # Check if employee already exists in employees collection
    existing = await db.employees.find_one({"id": emp_id})
    if not existing:
        await db.employees.insert_one(employee_profile)
    
    user.pop("_id", None)
    user.pop("password_hash", None)
    return {"success": True, "message": "Employee added under employer", "employee": user}

# --- Employer: Download Excel Template ---
@api_router.get("/employer/download-template")
async def download_employee_template():
    """Download Excel template for bulk employee upload"""
    # Create workbook
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Employee Template"
    
    # Define headers
    headers = [
        "Name *", "Email *", "Mobile *", "Password *", 
        "Monthly Salary *", "Designation", "Department",
        "Bank Account", "Bank Name", "IFSC Code"
    ]
    
    # Style headers
    header_fill = PatternFill(start_color="4472C4", end_color="4472C4", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    
    for col_num, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col_num, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    
    # Add sample data
    sample_data = [
        ["John Doe", "john@example.com", "9876543210", "pass123", 50000, "Developer", "Engineering", "1234567890", "HDFC Bank", "HDFC0001234"],
        ["Jane Smith", "jane@example.com", "9876543211", "pass123", 60000, "Designer", "Design", "0987654321", "ICICI Bank", "ICIC0001234"],
    ]
    
    for row_num, row_data in enumerate(sample_data, 2):
        for col_num, value in enumerate(row_data, 1):
            ws.cell(row=row_num, column=col_num, value=value)
    
    # Adjust column widths
    for col in ws.columns:
        max_length = 0
        column = col[0].column_letter
        for cell in col:
            try:
                if len(str(cell.value)) > max_length:
                    max_length = len(str(cell.value))
            except:
                pass
        adjusted_width = (max_length + 2)
        ws.column_dimensions[column].width = adjusted_width
    
    # Add instructions sheet
    ws2 = wb.create_sheet("Instructions")
    instructions = [
        ["Employee Bulk Upload Template", ""],
        ["", ""],
        ["Instructions:", ""],
        ["1.", "Fill in the employee details in the 'Employee Template' sheet"],
        ["2.", "Fields marked with * are mandatory"],
        ["3.", "Email must be unique for each employee"],
        ["4.", "Mobile number should be 10 digits"],
        ["5.", "Monthly salary should be a number (e.g., 50000)"],
        ["6.", "Delete the sample rows before uploading"],
        ["7.", "Save the file and upload it in the Employer Panel"],
        ["", ""],
        ["Field Descriptions:", ""],
        ["Name", "Full name of the employee"],
        ["Email", "Unique email address (used for login)"],
        ["Mobile", "10-digit mobile number"],
        ["Password", "Initial password (employee can change later)"],
        ["Monthly Salary", "Gross monthly salary in INR"],
        ["Designation", "Job title (optional)"],
        ["Department", "Department name (optional)"],
        ["Bank Account", "Bank account number (optional)"],
        ["Bank Name", "Name of the bank (optional)"],
        ["IFSC Code", "Bank IFSC code (optional)"],
    ]
    
    for row_num, (key, value) in enumerate(instructions, 1):
        ws2.cell(row=row_num, column=1, value=key)
        ws2.cell(row=row_num, column=2, value=value)
        if row_num == 1:
            ws2.cell(row=row_num, column=1).font = Font(bold=True, size=14)
    
    ws2.column_dimensions['A'].width = 20
    ws2.column_dimensions['B'].width = 60
    
    # Save to BytesIO
    output = BytesIO()
    wb.save(output)
    output.seek(0)
    
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=employee_upload_template.xlsx"}
    )

# --- Employer: Bulk Upload Employees from Excel ---
@api_router.post("/employer/bulk-upload")
async def bulk_upload_employees(employer_id: str, file: UploadFile = File(...)):
    """Bulk upload employees from Excel file"""
    if not file.filename.endswith(('.xlsx', '.xls')):
        raise HTTPException(status_code=400, detail="Only Excel files (.xlsx, .xls) are supported")
    
    try:
        # Read Excel file
        contents = await file.read()
        df = pd.read_excel(BytesIO(contents), sheet_name="Employee Template")
        
        # Clean column names
        df.columns = df.columns.str.strip().str.replace(' *', '', regex=False)
        
        results = {
            "success": [],
            "failed": [],
            "total": len(df)
        }
        
        for index, row in df.iterrows():
            try:
                # Skip empty rows
                if pd.isna(row.get('Name')) or pd.isna(row.get('Email')):
                    continue
                
                # Validate required fields
                required_fields = ['Name', 'Email', 'Mobile', 'Password', 'Monthly Salary']
                missing_fields = [field for field in required_fields if pd.isna(row.get(field))]
                
                if missing_fields:
                    results["failed"].append({
                        "row": index + 2,
                        "email": str(row.get('Email', 'N/A')),
                        "reason": f"Missing required fields: {', '.join(missing_fields)}"
                    })
                    continue
                
                # Check if email already exists
                existing_user = await db.users.find_one({"email": str(row['Email']).strip()})
                if existing_user:
                    results["failed"].append({
                        "row": index + 2,
                        "email": str(row['Email']),
                        "reason": "Email already exists"
                    })
                    continue
                
                # Create employee
                emp_id = f"emp_{uuid.uuid4().hex[:8]}"
                password_hash = hashlib.sha256(str(row['Password']).encode()).hexdigest()
                
                user = {
                    "id": str(uuid.uuid4()),
                    "name": str(row['Name']).strip(),
                    "email": str(row['Email']).strip().lower(),
                    "mobile": str(row['Mobile']).strip(),
                    "password_hash": password_hash,
                    "role": "employee",
                    "employee_id": emp_id,
                    "employer_id": employer_id,
                    "monthly_salary": float(row['Monthly Salary']),
                    "designation": str(row.get('Designation', '')).strip() if not pd.isna(row.get('Designation')) else '',
                    "department": str(row.get('Department', '')).strip() if not pd.isna(row.get('Department')) else '',
                    "bank_account": str(row.get('Bank Account', '')).strip() if not pd.isna(row.get('Bank Account')) else '',
                    "bank_name": str(row.get('Bank Name', '')).strip() if not pd.isna(row.get('Bank Name')) else '',
                    "ifsc_code": str(row.get('IFSC Code', '')).strip() if not pd.isna(row.get('IFSC Code')) else '',
                    "created_at": datetime.utcnow(),
                }
                await db.users.insert_one(user)
                
                # Also create in employees collection
                joining_date = (datetime.utcnow() - timedelta(days=60)).strftime("%Y-%m-%d")
                employee_profile = {
                    "id": emp_id,
                    "name": user["name"],
                    "email": user["email"],
                    "mobile": user["mobile"],
                    "monthly_salary": user["monthly_salary"],
                    "joining_date": joining_date,
                    "bank_account": user["bank_account"],
                    "bank_name": user["bank_name"],
                    "ifsc_code": user["ifsc_code"],
                    "created_at": datetime.utcnow(),
                }
                await db.employees.insert_one(employee_profile)
                
                results["success"].append({
                    "row": index + 2,
                    "name": user["name"],
                    "email": user["email"],
                    "employee_id": emp_id
                })
                
            except Exception as e:
                results["failed"].append({
                    "row": index + 2,
                    "email": str(row.get('Email', 'N/A')),
                    "reason": str(e)
                })
        
        return {
            "success": True,
            "message": f"Processed {results['total']} rows. {len(results['success'])} succeeded, {len(results['failed'])} failed.",
            "results": results
        }
        
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Error processing Excel file: {str(e)}")


@api_router.get("/admin/employers")
async def get_all_employers():
    """Get all employers with stats"""
    employers = await db.users.find({"role": "employer"}).to_list(100)
    
    # Collect all employer IDs
    employer_ids = [emp["id"] for emp in employers]
    
    # Bulk fetch all employee counts per employer
    all_employees = await db.users.find({"employer_id": {"$in": employer_ids}, "role": "employee"}).to_list(5000)
    
    # Build lookup structures
    employees_by_employer = {}
    all_emp_ids = []
    for e in all_employees:
        emp_id = e.get("employer_id")
        if emp_id not in employees_by_employer:
            employees_by_employer[emp_id] = []
        employees_by_employer[emp_id].append(e.get("employee_id"))
        if e.get("employee_id"):
            all_emp_ids.append(e.get("employee_id"))
    
    # Bulk fetch counts for all employee_ids at once
    expense_counts = {}
    voucher_counts = {}
    salary_counts = {}
    
    if all_emp_ids:
        # Use aggregation for expense counts by employee_id
        expense_agg = await db.expenses.aggregate([
            {"$match": {"employee_id": {"$in": all_emp_ids}}},
            {"$group": {"_id": "$employee_id", "count": {"$sum": 1}}}
        ]).to_list(5000)
        for item in expense_agg:
            expense_counts[item["_id"]] = item["count"]
        
        # Voucher counts
        voucher_agg = await db.vouchers.aggregate([
            {"$match": {"employee_id": {"$in": all_emp_ids}}},
            {"$group": {"_id": "$employee_id", "count": {"$sum": 1}}}
        ]).to_list(5000)
        for item in voucher_agg:
            voucher_counts[item["_id"]] = item["count"]
        
        # Salary request counts
        salary_agg = await db.early_salary_requests.aggregate([
            {"$match": {"employee_id": {"$in": all_emp_ids}}},
            {"$group": {"_id": "$employee_id", "count": {"$sum": 1}}}
        ]).to_list(5000)
        for item in salary_agg:
            salary_counts[item["_id"]] = item["count"]
    
    # Now populate employer stats using the precomputed data
    for emp in employers:
        emp.pop("_id", None)
        emp.pop("password_hash", None)
        emp_id = emp["id"]
        emp_employee_ids = employees_by_employer.get(emp_id, [])
        emp["employee_count"] = len(emp_employee_ids)
        emp["expense_count"] = sum(expense_counts.get(eid, 0) for eid in emp_employee_ids)
        emp["voucher_count"] = sum(voucher_counts.get(eid, 0) for eid in emp_employee_ids)
        emp["salary_request_count"] = sum(salary_counts.get(eid, 0) for eid in emp_employee_ids)
    
    return {"success": True, "employers": employers, "total": len(employers)}

@api_router.get("/admin/employer/{employer_id}/data")
async def admin_get_employer_data(employer_id: str):
    """Get all data for a specific employer"""
    employer = await db.users.find_one({"id": employer_id, "role": "employer"})
    if not employer:
        raise HTTPException(status_code=404, detail="Employer not found")
    employer.pop("_id", None)
    employer.pop("password_hash", None)
    
    # Get employees under this employer
    employees = await db.users.find({"employer_id": employer_id, "role": "employee"}).to_list(500)
    emp_ids = [e.get("employee_id") for e in employees if e.get("employee_id")]
    for e in employees:
        e.pop("_id", None)
        e.pop("password_hash", None)
    
    # Get expenses for these employees
    expenses = await db.expenses.find({"employee_id": {"$in": emp_ids}}).sort("submitted_at", -1).to_list(500) if emp_ids else []
    for ex in expenses:
        ex.pop("_id", None)
        emp = next((e for e in employees if e.get("employee_id") == ex.get("employee_id")), None)
        ex["employee_name"] = emp.get("name", "Unknown") if emp else "Unknown"
    
    # Get early salary requests
    salary_requests = await db.early_salary_requests.find({"employee_id": {"$in": emp_ids}}).sort("request_date", -1).to_list(500) if emp_ids else []
    for r in salary_requests:
        r.pop("_id", None)
        if isinstance(r.get("request_date"), datetime):
            r["request_date"] = r["request_date"].isoformat()
        emp = next((e for e in employees if e.get("employee_id") == r.get("employee_id")), None)
        r["employee_name"] = emp.get("name", "Unknown") if emp else "Unknown"
    
    # Get vouchers
    vouchers = await db.vouchers.find({"employee_id": {"$in": emp_ids}}).to_list(500) if emp_ids else []
    for v in vouchers:
        v.pop("_id", None)
    
    # Analytics
    total_salary_disbursed = sum(r.get("disbursed_amount", 0) for r in salary_requests if r.get("status") in ["approved", "disbursed"])
    total_expenses_approved = sum(ex.get("amount", 0) for ex in expenses if ex.get("status") == "approved")
    total_voucher_issued = sum(v.get("total", 0) for v in vouchers)
    
    return {
        "success": True,
        "employer": employer,
        "employees": employees,
        "expenses": expenses,
        "salary_requests": salary_requests,
        "vouchers": vouchers,
        "analytics": {
            "total_employees": len(employees),
            "total_expenses": len(expenses),
            "pending_expenses": len([e for e in expenses if e.get("status") == "pending"]),
            "total_salary_requests": len(salary_requests),
            "pending_salary": len([r for r in salary_requests if r.get("status") == "pending"]),
            "total_salary_disbursed": total_salary_disbursed,
            "total_expenses_approved": total_expenses_approved,
            "total_vouchers": len(vouchers),
            "total_voucher_issued": total_voucher_issued,
        }
    }

@api_router.get("/admin/users")
async def get_all_users():
    """Get all users (Admin only)"""
    users = await db.users.find().to_list(500)
    for user in users:
        user.pop("_id", None)
        user.pop("password_hash", None)
    return {"success": True, "users": users, "total": len(users)}

@api_router.get("/admin/users/{user_id}")
async def get_user(user_id: str):
    """Get a specific user (Admin only)"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.pop("_id", None)
    user.pop("password_hash", None)
    return {"success": True, "user": user}

@api_router.put("/admin/users/{user_id}/role")
async def update_user_role(user_id: str, role: str):
    """Update user role (Admin only)"""
    if role not in ["employee", "employer", "admin"]:
        raise HTTPException(status_code=400, detail="Invalid role")
    
    result = await db.users.update_one({"id": user_id}, {"$set": {"role": role}})
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"success": True, "message": f"User role updated to {role}"}

@api_router.delete("/admin/users/{user_id}")
async def delete_user(user_id: str):
    """Delete a user (Admin only)"""
    result = await db.users.delete_one({"id": user_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"success": True, "message": "User deleted successfully"}

@api_router.delete("/admin/employers/delete/{employer_id}")
async def delete_employer(employer_id: str):
    """Delete an employer and all associated data (Admin only)"""
    # First check if employer exists
    employer = await db.users.find_one({"id": employer_id, "role": "employer"})
    if not employer:
        raise HTTPException(status_code=404, detail="Employer not found")
    
    # Delete all employees of this employer
    await db.users.delete_many({"employer_id": employer_id})
    await db.employees.delete_many({"employer_id": employer_id})
    
    # Delete all related data
    await db.expenses.delete_many({"employer_id": employer_id})
    await db.early_salary_requests.delete_many({"employer_id": employer_id})
    await db.vouchers.delete_many({"employer_id": employer_id})
    
    # Finally delete the employer
    await db.users.delete_one({"id": employer_id})
    
    return {"success": True, "message": "Employer and all associated data deleted successfully"}

@api_router.get("/admin/employers")
async def get_all_employers():
    """Get all employers (Admin only)"""
    employers = await db.users.find({"role": "employer"}).to_list(100)
    for emp in employers:
        emp.pop("_id", None)
        emp.pop("password_hash", None)
        # Get job count for each employer
        job_count = await db.jobs.count_documents({"employer_id": emp["id"]})
        emp["job_count"] = job_count
    return {"success": True, "employers": employers, "total": len(employers)}

@api_router.get("/admin/jobs")
async def admin_get_all_jobs():
    """Get all jobs including inactive (Admin only)"""
    jobs = await db.jobs.find().to_list(500)
    for job in jobs:
        job.pop("_id", None)
    return {"success": True, "jobs": jobs, "total": len(jobs)}

@api_router.get("/admin/analytics")
async def get_analytics():
    """Get platform analytics (Admin only)"""
    total_users = await db.users.count_documents({})
    total_employees = await db.users.count_documents({"role": "employee"})
    total_employers = await db.users.count_documents({"role": "employer"})
    total_jobs = await db.jobs.count_documents({})
    active_jobs = await db.jobs.count_documents({"status": "active"})
    total_applications = await db.applications.count_documents({})
    total_early_salary_requests = await db.early_salary_requests.count_documents({})
    
    # Get application status breakdown
    pending_apps = await db.applications.count_documents({"status": "pending"})
    hired_apps = await db.applications.count_documents({"status": "hired"})
    
    # Get recent activity
    recent_users = await db.users.find().sort("created_at", -1).limit(5).to_list(5)
    for user in recent_users:
        user.pop("_id", None)
        user.pop("password_hash", None)
    
    return {
        "success": True,
        "analytics": {
            "users": {
                "total": total_users,
                "employees": total_employees,
                "employers": total_employers,
                "admins": total_users - total_employees - total_employers
            },
            "jobs": {
                "total": total_jobs,
                "active": active_jobs,
                "inactive": total_jobs - active_jobs
            },
            "applications": {
                "total": total_applications,
                "pending": pending_apps,
                "hired": hired_apps
            },
            "early_salary": {
                "total_requests": total_early_salary_requests
            },
            "recent_users": recent_users
        }
    }

# ==================== ADMIN PLATFORM SETTINGS ====================

@api_router.get("/admin/platform-settings")
async def get_platform_settings_api(employer_id: str = None):
    """Get platform settings - global or employer-specific"""
    if employer_id:
        settings = await get_employer_settings(employer_id)
    else:
        settings = await get_platform_settings()
    return {"success": True, "settings": settings}

@api_router.get("/admin/employer-settings/{employer_id}")
async def get_employer_settings_api(employer_id: str):
    """Get settings for a specific employer"""
    settings = await get_employer_settings(employer_id)
    return {"success": True, "settings": settings}

@api_router.put("/admin/platform-settings")
async def update_platform_settings_api(updates: PlatformSettingsUpdate, employer_id: str = None):
    """Update platform settings - global or employer-specific"""
    if employer_id:
        # Update employer-specific settings
        existing = await get_employer_settings(employer_id)
        
        if updates.fee_slabs is not None:
            existing["fee_slabs"] = updates.fee_slabs
        if updates.max_salary_percentage is not None:
            existing["max_salary_percentage"] = updates.max_salary_percentage
        if updates.max_withdrawals_per_month is not None:
            existing["max_withdrawals_per_month"] = updates.max_withdrawals_per_month
        if updates.min_early_salary_amount is not None:
            existing["min_early_salary_amount"] = updates.min_early_salary_amount
        if updates.max_early_salary_amount is not None:
            existing["max_early_salary_amount"] = updates.max_early_salary_amount
        
        existing["employer_id"] = employer_id
        existing["updated_at"] = datetime.now(timezone.utc).isoformat()
        
        await db.employer_settings.update_one(
            {"employer_id": employer_id},
            {"$set": existing},
            upsert=True
        )
        
        existing.pop("_id", None)
        return {"success": True, "message": "Employer settings updated successfully", "settings": existing}
    else:
        # Update global settings
        settings = await get_platform_settings()
        
        if updates.fee_slabs is not None:
            settings["fee_slabs"] = updates.fee_slabs
        if updates.max_salary_percentage is not None:
            settings["max_salary_percentage"] = updates.max_salary_percentage
        if updates.max_withdrawals_per_month is not None:
            settings["max_withdrawals_per_month"] = updates.max_withdrawals_per_month
        if updates.min_early_salary_amount is not None:
            settings["min_early_salary_amount"] = updates.min_early_salary_amount
        if updates.max_early_salary_amount is not None:
            settings["max_early_salary_amount"] = updates.max_early_salary_amount
        
        await db.platform_settings.update_one(
            {"id": "platform_settings"},
            {"$set": settings},
            upsert=True
        )
        
        settings.pop("_id", None)
        return {"success": True, "message": "Settings updated successfully", "settings": settings}

@api_router.post("/admin/platform-settings/add-slab")
async def add_fee_slab(slab: dict, employer_id: str = None):
    """Add a new fee slab - global or employer-specific"""
    # Validate slab
    if "min_amount" not in slab or "max_amount" not in slab or "fee" not in slab:
        raise HTTPException(status_code=400, detail="Slab must have min_amount, max_amount, and fee")
    
    if employer_id:
        settings = await get_employer_settings(employer_id)
    else:
        settings = await get_platform_settings()
    
    fee_slabs = settings.get("fee_slabs", [])
    fee_slabs.append({
        "min_amount": slab["min_amount"],
        "max_amount": slab["max_amount"],
        "fee": slab["fee"]
    })
    fee_slabs = sorted(fee_slabs, key=lambda x: x["min_amount"])
    
    if employer_id:
        settings["fee_slabs"] = fee_slabs
        settings["employer_id"] = employer_id
        await db.employer_settings.update_one(
            {"employer_id": employer_id},
            {"$set": settings},
            upsert=True
        )
    else:
        await db.platform_settings.update_one(
            {"id": "platform_settings"},
            {"$set": {"fee_slabs": fee_slabs}},
            upsert=True
        )
    
    return {"success": True, "message": "Fee slab added", "fee_slabs": fee_slabs}

@api_router.delete("/admin/platform-settings/remove-slab/{index}")
async def remove_fee_slab(index: int, employer_id: str = None):
    """Remove a fee slab by index - global or employer-specific"""
    if employer_id:
        settings = await get_employer_settings(employer_id)
    else:
        settings = await get_platform_settings()
    
    fee_slabs = settings.get("fee_slabs", [])
    
    if index < 0 or index >= len(fee_slabs):
        raise HTTPException(status_code=400, detail="Invalid slab index")
    
    fee_slabs.pop(index)
    
    if employer_id:
        settings["fee_slabs"] = fee_slabs
        settings["employer_id"] = employer_id
        await db.employer_settings.update_one(
            {"employer_id": employer_id},
            {"$set": settings},
            upsert=True
        )
    else:
        await db.platform_settings.update_one(
            {"id": "platform_settings"},
            {"$set": {"fee_slabs": fee_slabs}},
            upsert=True
        )
    
    return {"success": True, "message": "Fee slab removed", "fee_slabs": fee_slabs}

@api_router.post("/admin/platform-settings/reset")
async def reset_platform_settings():
    """Reset platform settings to defaults"""
    # Delete all platform settings
    await db.platform_settings.delete_many({})
    
    # Create new defaults
    new_settings = {
        "id": "platform_settings",
        "fee_slabs": [
            {"min_amount": 0, "max_amount": 25000, "fee": 499},
            {"min_amount": 25001, "max_amount": 50000, "fee": 699},
            {"min_amount": 50001, "max_amount": 100000, "fee": 999},
        ],
        "max_salary_percentage": 50.0,
        "max_withdrawals_per_month": 2,
        "min_early_salary_amount": 1000,
        "max_early_salary_amount": 100000,
    }
    await db.platform_settings.insert_one(new_settings.copy())
    
    return {"success": True, "message": "Settings reset to defaults", "settings": new_settings}

@api_router.post("/admin/init-demo-jobs")
async def init_demo_jobs():
    """Initialize demo job postings"""
    demo_jobs = [
        {
            "id": "job_001",
            "employer_id": "employer_001",
            "title": "Senior Software Engineer",
            "company": "TechCorp India",
            "location": "Bangalore, Karnataka",
            "salary_range": "₹15-25 LPA",
            "job_type": "full-time",
            "description": "We are looking for a senior software engineer to join our growing team.",
            "requirements": ["5+ years experience", "React/Node.js", "System Design"],
            "status": "active",
            "applicants_count": 12,
            "created_at": datetime.utcnow(),
            "updated_at": datetime.utcnow()
        },
        {
            "id": "job_002",
            "employer_id": "employer_001",
            "title": "Product Manager",
            "company": "TechCorp India",
            "location": "Mumbai, Maharashtra",
            "salary_range": "₹20-30 LPA",
            "job_type": "full-time",
            "description": "Lead product strategy and roadmap for our flagship products.",
            "requirements": ["3+ years PM experience", "B2B SaaS", "Analytics"],
            "status": "active",
            "applicants_count": 8,
            "created_at": datetime.utcnow(),
            "updated_at": datetime.utcnow()
        },
        {
            "id": "job_003",
            "employer_id": "employer_002",
            "title": "UI/UX Designer",
            "company": "DesignHub",
            "location": "Remote",
            "salary_range": "₹8-15 LPA",
            "job_type": "full-time",
            "description": "Create beautiful and intuitive user experiences.",
            "requirements": ["Figma expertise", "Portfolio required", "Mobile design"],
            "status": "active",
            "applicants_count": 25,
            "created_at": datetime.utcnow(),
            "updated_at": datetime.utcnow()
        }
    ]
    
    for job in demo_jobs:
        existing = await db.jobs.find_one({"id": job["id"]})
        if not existing:
            await db.jobs.insert_one(job)
    
    return {"success": True, "message": "Demo jobs initialized"}

# Initialize demo data
@api_router.post("/init-demo-data")
async def init_demo_data():
    # Create demo employee
    demo_employee = {
        "id": "emp_001",
        "name": "John Doe",
        "email": "john.doe@company.com",
        "monthly_salary": 80000,
        "joining_date": "2023-01-15",
        "bank_account": "1234567890",
        "bank_name": "HDFC Bank",
        "ifsc_code": "HDFC0001234"
    }
    
    # Check if employee exists
    existing = await db.employees.find_one({"id": "emp_001"})
    if not existing:
        await db.employees.insert_one(demo_employee)
    
    # Create demo vouchers
    vouchers = [
        {
            "id": "v1",
            "employee_id": "emp_001",
            "name": "Meals & Food",
            "icon": "coffee",
            "balance": 4250.50,
            "total": 5000,
            "expiry": (datetime.utcnow() + timedelta(days=5)).strftime("%Y-%m-%d"),
            "category": "meals",
            "color": "#10b981",
            "transactions": 23
        },
        {
            "id": "v2",
            "employee_id": "emp_001",
            "name": "Transport",
            "icon": "car",
            "balance": 1850,
            "total": 3000,
            "expiry": (datetime.utcnow() + timedelta(days=15)).strftime("%Y-%m-%d"),
            "category": "transport",
            "color": "#3b82f6",
            "transactions": 18
        },
        {
            "id": "v3",
            "employee_id": "emp_001",
            "name": "Fuel Allowance",
            "icon": "zap",
            "balance": 2800,
            "total": 4000,
            "expiry": (datetime.utcnow() + timedelta(days=20)).strftime("%Y-%m-%d"),
            "category": "fuel",
            "color": "#f59e0b",
            "transactions": 12
        }
    ]
    
    for voucher in vouchers:
        existing_voucher = await db.vouchers.find_one({"id": voucher["id"]})
        if not existing_voucher:
            await db.vouchers.insert_one(voucher)
    
    # Create demo transactions
    transactions = [
        {
            "id": "t1",
            "employee_id": "emp_001",
            "merchant": "Swiggy",
            "amount": 450,
            "date": (datetime.utcnow() - timedelta(days=1)).strftime("%Y-%m-%d"),
            "type": "meals",
            "icon": "coffee"
        },
        {
            "id": "t2",
            "employee_id": "emp_001",
            "merchant": "Uber",
            "amount": 320,
            "date": (datetime.utcnow() - timedelta(days=2)).strftime("%Y-%m-%d"),
            "type": "transport",
            "icon": "car"
        },
        {
            "id": "t3",
            "employee_id": "emp_001",
            "merchant": "Zomato",
            "amount": 680,
            "date": (datetime.utcnow() - timedelta(days=3)).strftime("%Y-%m-%d"),
            "type": "meals",
            "icon": "coffee"
        },
        {
            "id": "t4",
            "employee_id": "emp_001",
            "merchant": "HP Petrol Pump",
            "amount": 1200,
            "date": (datetime.utcnow() - timedelta(days=4)).strftime("%Y-%m-%d"),
            "type": "fuel",
            "icon": "zap"
        }
    ]
    
    for txn in transactions:
        existing_txn = await db.transactions.find_one({"id": txn["id"]})
        if not existing_txn:
            await db.transactions.insert_one(txn)
    
    return {"message": "Demo data initialized successfully"}

# Employee endpoints
@api_router.get("/employee/{employee_id}")
async def get_employee(employee_id: str):
    employee = await db.employees.find_one({"id": employee_id})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    employee.pop("_id", None)
    
    # Get employer name from users collection
    user = await db.users.find_one({"employee_id": employee_id}, {"_id": 0, "employer_id": 1, "employer_name": 1})
    if user and user.get("employer_name"):
        employee["employer_name"] = user.get("employer_name")
    elif user and user.get("employer_id"):
        # Fallback: get from employer record
        employer = await db.users.find_one({"id": user["employer_id"]}, {"_id": 0, "name": 1})
        if employer:
            employee["employer_name"] = employer.get("name", "")
    
    return employee

# Early Salary endpoints
@api_router.get("/early-salary/eligibility/{employee_id}")
async def check_eligibility(employee_id: str):
    employee = await db.employees.find_one({"id": employee_id})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    
    # Parse joining date - handle multiple formats
    joining_date_str = employee.get("joining_date", "")
    try:
        # Try ISO format first (YYYY-MM-DD)
        if "-" in joining_date_str:
            joining_date = datetime.fromisoformat(joining_date_str)
        # Try DD/MM/YYYY format
        elif "/" in joining_date_str:
            joining_date = datetime.strptime(joining_date_str, "%d/%m/%Y")
        else:
            # Default to 1 year ago if invalid
            joining_date = datetime.utcnow() - timedelta(days=365)
    except:
        # Default to 1 year ago if parsing fails
        joining_date = datetime.utcnow() - timedelta(days=365)
    
    tenure_years = (datetime.utcnow() - joining_date).days / 365
    
    # Reduced requirement to 30 days (1 month) instead of 1 year
    if tenure_years < 0.08:  # ~30 days
        return {
            "eligible": False,
            "reason": "Minimum 1 month employment required",
            "tenure_years": round(tenure_years, 2)
        }
    
    # Check how many requests already made this month
    current_month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    existing_requests = await db.early_salary_requests.find({
        "employee_id": employee_id,
        "request_date": {"$gte": current_month_start},
        "status": {"$in": ["pending", "approved", "disbursed"]}
    }).to_list(100)
    
    requests_this_month = len(existing_requests)
    
    # Calculate TOTAL amount already requested this month
    total_amount_requested = sum(req.get("advance_amount", 0) for req in existing_requests)
    
    # Get platform settings for max salary percentage and withdrawal limits
    # First try to get employer-specific settings
    employer_id = employee.get("employer_id")
    if employer_id:
        settings = await get_employer_settings(employer_id)
    else:
        settings = await get_platform_settings()
    
    max_salary_percentage = settings.get("max_salary_percentage", 50.0)
    max_withdrawals = settings.get("max_withdrawals_per_month", 2)
    
    # Calculate max total advance allowed based on salary and platform settings
    max_total_advance = employee["monthly_salary"] * (max_salary_percentage / 100)
    
    # Also apply max_early_salary_amount cap from settings
    max_early_salary = settings.get("max_early_salary_amount", 100000)
    max_total_advance = min(max_total_advance, max_early_salary)
    
    # Calculate remaining amount employee can still request this month
    remaining_advance_amount = max(0, max_total_advance - total_amount_requested)
    
    # Check if max requests reached
    if requests_this_month >= max_withdrawals:
        return {
            "eligible": False,
            "reason": f"Maximum {max_withdrawals} early salary requests per month reached ({requests_this_month} already used)",
            "max_advance_amount": remaining_advance_amount,
            "max_total_advance": max_total_advance,
            "total_amount_requested": total_amount_requested,
            "monthly_salary": employee["monthly_salary"],
            "max_salary_percentage": max_salary_percentage,
            "requests_this_month": requests_this_month,
            "max_requests_per_month": max_withdrawals
        }
    
    # Check if already used up the full salary percentage
    if remaining_advance_amount <= 0:
        return {
            "eligible": False,
            "reason": f"You have already requested ₹{total_amount_requested:,.0f} this month ({max_salary_percentage}% of salary limit reached)",
            "max_advance_amount": 0,
            "max_total_advance": max_total_advance,
            "total_amount_requested": total_amount_requested,
            "monthly_salary": employee["monthly_salary"],
            "max_salary_percentage": max_salary_percentage,
            "requests_this_month": requests_this_month,
            "max_requests_per_month": max_withdrawals
        }
    
    return {
        "eligible": True,
        "max_advance_amount": remaining_advance_amount,
        "max_total_advance": max_total_advance,
        "total_amount_requested": total_amount_requested,
        "monthly_salary": employee["monthly_salary"],
        "bank_account": employee.get("bank_account", ""),
        "bank_name": employee.get("bank_name", ""),
        "max_salary_percentage": max_salary_percentage,
        "requests_this_month": requests_this_month,
        "max_requests_per_month": max_withdrawals,
        "remaining_requests": max_withdrawals - requests_this_month
    }

@api_router.post("/early-salary/request")
async def request_early_salary(request: EarlySalaryRequestCreate):
    # Check eligibility first
    eligibility = await check_eligibility(request.employee_id)
    
    if not eligibility["eligible"]:
        raise HTTPException(status_code=400, detail=eligibility["reason"])
    
    # Validate advance amount
    if request.advance_amount > eligibility["max_advance_amount"]:
        raise HTTPException(
            status_code=400, 
            detail=f"Advance amount exceeds maximum allowed (₹{eligibility['max_advance_amount']})"
        )
    
    if request.advance_amount < 1000:
        raise HTTPException(status_code=400, detail="Minimum advance amount is ₹1,000")
    
    # Calculate platform fee using dynamic settings
    try:
        platform_fee = await calculate_platform_fee_dynamic(request.advance_amount)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    
    disbursed_amount = request.advance_amount - platform_fee
    
    # Create early salary request - status starts as PENDING for employer approval
    early_salary_request = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "request_date": datetime.utcnow(),
        "advance_amount": request.advance_amount,
        "platform_fee": platform_fee,
        "disbursed_amount": disbursed_amount,
        "status": "pending",  # Requires employer approval
        "transfer_status": "pending",
        "repayment_date": None,
        "repaid": False
    }
    
    await db.early_salary_requests.insert_one(early_salary_request)
    early_salary_request.pop("_id", None)
    
    return {
        "success": True,
        "message": "Early salary request submitted successfully! Awaiting employer approval.",
        "request": early_salary_request
    }

@api_router.post("/early-salary/initiate-transfer/{request_id}")
async def initiate_transfer(request_id: str):
    request = await db.early_salary_requests.find_one({"id": request_id})
    
    if not request:
        raise HTTPException(status_code=404, detail="Request not found")
    
    # Update transfer status
    await db.early_salary_requests.update_one(
        {"id": request_id},
        {"$set": {"transfer_status": "initiated", "status": "disbursed"}}
    )
    
    return {"message": "Transfer initiated successfully", "request_id": request_id}

@api_router.get("/early-salary/history/{employee_id}")
async def get_early_salary_history(employee_id: str):
    requests = await db.early_salary_requests.find({"employee_id": employee_id}).sort("request_date", -1).to_list(100)
    
    for req in requests:
        req.pop("_id", None)
        # Format date
        if isinstance(req.get("request_date"), datetime):
            req["request_date"] = req["request_date"].isoformat()
    
    return {"success": True, "history": requests}

# Admin: Get ALL early salary requests
@api_router.get("/admin/early-salary")
async def admin_get_all_salary_requests():
    """Get all early salary requests across all employees (Admin only)"""
    requests = await db.early_salary_requests.find().sort("request_date", -1).to_list(500)
    
    for req in requests:
        req.pop("_id", None)
        if isinstance(req.get("request_date"), datetime):
            req["request_date"] = req["request_date"].isoformat()
    
    return {"success": True, "requests": requests}

# Admin: Get ALL vouchers
@api_router.get("/admin/vouchers")
async def admin_get_all_vouchers():
    """Get all vouchers across all employees (Admin only)"""
    vouchers = await db.vouchers.find().to_list(500)
    for voucher in vouchers:
        voucher.pop("_id", None)
    return {"success": True, "vouchers": vouchers}

# Voucher endpoints
@api_router.get("/vouchers/{employee_id}")
async def get_vouchers(employee_id: str):
    vouchers = await db.vouchers.find({"employee_id": employee_id}).to_list(100)
    for voucher in vouchers:
        voucher.pop("_id", None)
    return {"success": True, "vouchers": vouchers}

@api_router.get("/voucher/{voucher_id}")
async def get_voucher(voucher_id: str):
    voucher = await db.vouchers.find_one({"id": voucher_id})
    if not voucher:
        raise HTTPException(status_code=404, detail="Voucher not found")
    voucher.pop("_id", None)
    return voucher

# Transaction endpoints
@api_router.get("/transactions/{employee_id}")
async def get_transactions(employee_id: str, category: Optional[str] = None):
    query = {"employee_id": employee_id}
    if category:
        query["type"] = category
    
    transactions = await db.transactions.find(query).sort("date", -1).to_list(100)
    for txn in transactions:
        txn.pop("_id", None)
    return transactions

@api_router.get("/")
async def root():
    return {"message": "Employee Voucher & Early Salary API"}

# Include the router in the main app
# Expense endpoints
class ExpenseRequest(BaseModel):
    employee_id: str
    category: str
    amount: float
    description: str

@api_router.post("/expenses/submit")
async def submit_expense(request: ExpenseRequest):
    """Submit an expense for approval"""
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    
    expense = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "category": request.category,
        "amount": request.amount,
        "description": request.description,
        "status": "pending",
        "submitted_at": datetime.utcnow().isoformat(),
    }
    
    await db.expenses.insert_one(expense)
    expense.pop("_id", None)
    
    return {"success": True, "message": "Expense submitted successfully! Your request is pending approval.", "expense": expense}

@api_router.get("/expenses/{employee_id}")
async def get_expenses(employee_id: str):
    """Get expenses for an employee"""
    expenses = await db.expenses.find({"employee_id": employee_id}).sort("submitted_at", -1).to_list(100)
    for e in expenses:
        e.pop("_id", None)
    return {"success": True, "expenses": expenses}

# ==================== WALLET WITHDRAWAL ENDPOINTS ====================

@api_router.get("/wallet/balance/{employee_id}")
async def get_wallet_balance(employee_id: str):
    """Get wallet balance (sum of approved expenses) for an employee"""
    expenses = await db.expenses.find({"employee_id": employee_id, "status": "approved"}).to_list(500)
    total_approved = sum(e.get("amount", 0) for e in expenses)
    
    # Subtract any completed withdrawals
    withdrawals = await db.withdrawals.find({"employee_id": employee_id, "status": "completed"}).to_list(500)
    total_withdrawn = sum(w.get("amount", 0) for w in withdrawals)
    
    available_balance = total_approved - total_withdrawn
    
    return {
        "success": True,
        "total_approved": total_approved,
        "total_withdrawn": total_withdrawn,
        "available_balance": max(0, available_balance),
        "approved_expenses_count": len(expenses),
        "withdrawals_count": len(withdrawals)
    }

@api_router.post("/wallet/withdraw")
async def request_withdrawal(request: WithdrawalRequestCreate):
    """Request a withdrawal from wallet balance"""
    # Get employee details
    employee = await db.users.find_one({"employee_id": request.employee_id})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    
    # Check available balance
    expenses = await db.expenses.find({"employee_id": request.employee_id, "status": "approved"}).to_list(500)
    total_approved = sum(e.get("amount", 0) for e in expenses)
    
    withdrawals = await db.withdrawals.find({"employee_id": request.employee_id, "status": {"$in": ["pending", "approved", "processing", "completed"]}}).to_list(500)
    total_withdrawn = sum(w.get("amount", 0) for w in withdrawals)
    
    available_balance = total_approved - total_withdrawn
    
    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    
    if request.amount > available_balance:
        raise HTTPException(status_code=400, detail=f"Insufficient balance. Available: ₹{available_balance}")
    
    # Check if employee has bank details
    if not employee.get("bank_account") or not employee.get("bank_name"):
        raise HTTPException(status_code=400, detail="Please update your bank details in profile before withdrawing")
    
    # Create withdrawal request
    withdrawal = {
        "id": str(uuid.uuid4()),
        "employee_id": request.employee_id,
        "employee_name": employee.get("name", "Unknown"),
        "amount": request.amount,
        "bank_account": employee.get("bank_account", ""),
        "bank_name": employee.get("bank_name", ""),
        "ifsc_code": employee.get("ifsc_code", ""),
        "status": "pending",
        "request_date": datetime.utcnow(),
        "processed_date": None,
        "remarks": None
    }
    
    await db.withdrawals.insert_one(withdrawal)
    withdrawal.pop("_id", None)
    
    return {
        "success": True,
        "message": "Withdrawal request submitted successfully! Awaiting approval.",
        "withdrawal": withdrawal
    }

@api_router.get("/wallet/withdrawals/{employee_id}")
async def get_withdrawal_history(employee_id: str):
    """Get withdrawal history for an employee"""
    withdrawals = await db.withdrawals.find({"employee_id": employee_id}).sort("request_date", -1).to_list(100)
    for w in withdrawals:
        w.pop("_id", None)
        if isinstance(w.get("request_date"), datetime):
            w["request_date"] = w["request_date"].isoformat()
        if isinstance(w.get("processed_date"), datetime):
            w["processed_date"] = w["processed_date"].isoformat()
    return {"success": True, "withdrawals": withdrawals}

@api_router.get("/employer/withdrawals")
async def get_employer_withdrawals(employer_id: str):
    """Get all withdrawal requests for employer's employees"""
    employees = await db.users.find({"employer_id": employer_id, "role": "employee"}).to_list(500)
    emp_ids = [e.get("employee_id") for e in employees if e.get("employee_id")]
    
    if not emp_ids:
        return {"success": True, "withdrawals": []}
    
    withdrawals = await db.withdrawals.find({"employee_id": {"$in": emp_ids}}).sort("request_date", -1).to_list(500)
    for w in withdrawals:
        w.pop("_id", None)
        if isinstance(w.get("request_date"), datetime):
            w["request_date"] = w["request_date"].isoformat()
        if isinstance(w.get("processed_date"), datetime):
            w["processed_date"] = w["processed_date"].isoformat()
    
    return {"success": True, "withdrawals": withdrawals}

@api_router.post("/employer/withdrawals/{withdrawal_id}/approve")
async def approve_withdrawal(withdrawal_id: str):
    """Approve a withdrawal request"""
    result = await db.withdrawals.update_one(
        {"id": withdrawal_id, "status": "pending"},
        {"$set": {"status": "approved"}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Withdrawal not found or already processed")
    return {"success": True, "message": "Withdrawal approved"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/process")
async def process_withdrawal(withdrawal_id: str):
    """Mark withdrawal as processing (transfer initiated)"""
    result = await db.withdrawals.update_one(
        {"id": withdrawal_id, "status": "approved"},
        {"$set": {"status": "processing"}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Withdrawal not found or not approved")
    return {"success": True, "message": "Transfer initiated"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/complete")
async def complete_withdrawal(withdrawal_id: str):
    """Mark withdrawal as completed"""
    result = await db.withdrawals.update_one(
        {"id": withdrawal_id, "status": {"$in": ["approved", "processing"]}},
        {"$set": {"status": "completed", "processed_date": datetime.utcnow()}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Withdrawal not found or not in correct status")
    return {"success": True, "message": "Withdrawal completed"}

@api_router.post("/employer/withdrawals/{withdrawal_id}/reject")
async def reject_withdrawal(withdrawal_id: str, remarks: str = ""):
    """Reject a withdrawal request"""
    result = await db.withdrawals.update_one(
        {"id": withdrawal_id, "status": "pending"},
        {"$set": {"status": "rejected", "remarks": remarks, "processed_date": datetime.utcnow()}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Withdrawal not found or already processed")
    return {"success": True, "message": "Withdrawal rejected"}

app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()

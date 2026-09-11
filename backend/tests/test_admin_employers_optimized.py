import os
import sys
import types
from pathlib import Path
from typing import Any, Dict, List

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_KEY", "dummy")

fake_supabase_module = types.ModuleType("supabase")
fake_supabase_module.Client = object
fake_supabase_module.create_client = lambda *args, **kwargs: object()
sys.modules["supabase"] = fake_supabase_module

import server


class Result:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, db, table_name: str, selected: str):
        self.db = db
        self.table_name = table_name
        self.selected = selected
        self.filters = []
        self.limit_value = None

    def select(self, selected: str = "*", **_kwargs):
        self.selected = selected
        return self

    def eq(self, key, value):
        self.filters.append(("eq", key, value))
        return self

    def in_(self, key, values):
        self.filters.append(("in", key, set(values)))
        return self

    def limit(self, value):
        self.limit_value = value
        return self

    def execute(self):
        self.db.calls.append({
            "table": self.table_name,
            "selected": self.selected,
            "filters": list(self.filters),
        })
        rows = list(self.db.tables.get(self.table_name, []))
        for op, key, value in self.filters:
            if op == "eq":
                rows = [row for row in rows if row.get(key) == value]
            elif op == "in":
                rows = [row for row in rows if row.get(key) in value]
        if self.limit_value is not None:
            rows = rows[: self.limit_value]
        return Result([self.project(row) for row in rows])

    def project(self, row):
        if self.selected == "*":
            return dict(row)
        fields = [field.strip() for field in self.selected.split(",")]
        return {field: row.get(field) for field in fields if field in row}


class FakeTable:
    def __init__(self, db, table_name: str):
        self.db = db
        self.table_name = table_name

    def select(self, selected: str = "*", **kwargs):
        return FakeQuery(self.db, self.table_name, selected).select(selected, **kwargs)


class FakeSupabase:
    def __init__(self, rows: Dict[str, List[Dict[str, Any]]]):
        self.tables = {
            "users": rows.get("users", []),
            "expenses": rows.get("expenses", []),
            "vouchers": rows.get("vouchers", []),
            "early_salary_requests": rows.get("early_salary_requests", []),
            "transactions": rows.get("transactions", []),
        }
        self.calls: List[Dict[str, Any]] = []

    def table(self, table_name):
        return FakeTable(self, table_name)


def employer_branding_row(employer_id: str, logo_name: str):
    return {
        "id": server.employer_branding_id(employer_id),
        "type": server.fallback_type("employer_branding"),
        "merchant": server.json.dumps({"company_logo_name": logo_name}),
    }


def build_rows():
    return {
        "users": [
            {"id": "admin", "role": "admin", "email": "admin@example.com", "employee_id": "", "employer_id": "", "password_hash": "secret"},
            {"id": "employer_a", "role": "employer", "name": "Employer A", "email": "a@example.com", "mobile": "111", "company_name": "A Co", "created_at": "2026-01-01", "password_hash": "secret"},
            {"id": "employer_b", "role": "employer", "name": "Employer B", "email": "b@example.com", "mobile": "222", "company_name": "B Co", "created_at": "2026-01-02"},
            {"id": "employee_a1_user", "role": "employee", "employee_id": "emp_a1", "employer_id": "employer_a"},
            {"id": "employee_a2_user", "role": "employee", "employee_id": "emp_a2", "employer_id": "employer_a"},
            {"id": "employee_other_user", "role": "employee", "employee_id": "emp_other", "employer_id": "other_employer"},
        ],
        "expenses": [
            {"id": "expense_a1", "employee_id": "emp_a1"},
            {"id": "expense_a2", "employee_id": "emp_a2"},
            {"id": "expense_other", "employee_id": "emp_other"},
        ],
        "vouchers": [
            {"id": "voucher_a1", "employee_id": "emp_a1"},
            {"id": "voucher_other", "employee_id": "emp_other"},
        ],
        "early_salary_requests": [
            {"id": "salary_a1", "employee_id": "emp_a1"},
            {"id": "salary_a2", "employee_id": "emp_a2"},
            {"id": "salary_a3", "employee_id": "emp_a2"},
            {"id": "salary_other", "employee_id": "emp_other"},
        ],
        "transactions": [employer_branding_row("employer_a", "a-logo.png")],
    }


@pytest.fixture
def admin_user(monkeypatch):
    monkeypatch.setattr(server, "PERF_LOGS_ENABLED", True)
    return {"sub": "admin", "role": "admin"}


def get_employers(rows, monkeypatch, admin_user):
    fake_db = FakeSupabase(rows)
    monkeypatch.setattr(server, "supabase", fake_db)
    return server.get_all_employers(admin_user), fake_db


def test_admin_authorized_request_returns_employers(admin_user, monkeypatch):
    response, _db = get_employers(build_rows(), monkeypatch, admin_user)
    assert response["success"] is True
    assert response["total"] == 2


def test_admin_employers_requires_admin_without_override():
    response = TestClient(server.app).get("/api/admin/employers")
    assert response.status_code == 401


def test_admin_employers_no_employers(admin_user, monkeypatch):
    response, db = get_employers({"users": []}, monkeypatch, admin_user)
    assert response == {"success": True, "employers": [], "total": 0}
    assert [call["table"] for call in db.calls] == ["users"]


def test_admin_employers_one_employer_with_zero_employees(admin_user, monkeypatch):
    rows = {"users": [{"id": "employer_empty", "role": "employer", "name": "Empty Co"}]}
    response, _db = get_employers(rows, monkeypatch, admin_user)
    employer = response["employers"][0]
    assert employer["employee_count"] == 0
    assert employer["expense_count"] == 0
    assert employer["voucher_count"] == 0
    assert employer["salary_request_count"] == 0


def test_admin_employers_multiple_employers_constant_query_count(admin_user, monkeypatch):
    response, db = get_employers(build_rows(), monkeypatch, admin_user)
    assert response["success"] is True
    assert [call["table"] for call in db.calls] == [
        "users",
        "users",
        "expenses",
        "vouchers",
        "early_salary_requests",
        "transactions",
    ]


def test_admin_employers_counts_employees(admin_user, monkeypatch):
    response, _db = get_employers(build_rows(), monkeypatch, admin_user)
    employers = {employer["id"]: employer for employer in response["employers"]}
    assert employers["employer_a"]["employee_count"] == 2
    assert employers["employer_b"]["employee_count"] == 0


def test_admin_employers_counts_aggregates_match_legacy(admin_user, monkeypatch):
    response, _db = get_employers(build_rows(), monkeypatch, admin_user)
    employer = {row["id"]: row for row in response["employers"]}["employer_a"]
    assert employer["expense_count"] == 2
    assert employer["voucher_count"] == 1
    assert employer["salary_request_count"] == 3


def test_admin_employers_missing_optional_data_defaults(admin_user, monkeypatch):
    rows = {"users": [{"id": "employer_missing", "role": "employer"}]}
    response, _db = get_employers(rows, monkeypatch, admin_user)
    employer = response["employers"][0]
    assert employer["company_logo_name"] == ""
    assert employer["employee_logo_base64"] == ""


def test_admin_employers_excludes_other_employer_data(admin_user, monkeypatch):
    response, _db = get_employers(build_rows(), monkeypatch, admin_user)
    employers = {employer["id"]: employer for employer in response["employers"]}
    assert employers["employer_b"]["expense_count"] == 0
    assert employers["employer_b"]["voucher_count"] == 0
    assert employers["employer_b"]["salary_request_count"] == 0


def test_admin_employers_uses_narrow_selects_and_omits_password_hash(admin_user, monkeypatch):
    response, db = get_employers(build_rows(), monkeypatch, admin_user)
    employers = response["employers"]
    assert "password_hash" not in employers[0]
    assert db.calls[0]["selected"] == server.USER_PROFILE_SELECT
    assert all(call["selected"] != "*" for call in db.calls)


def test_admin_employers_applies_bulk_branding(admin_user, monkeypatch):
    response, _db = get_employers(build_rows(), monkeypatch, admin_user)
    employer = {row["id"]: row for row in response["employers"]}["employer_a"]
    assert employer["company_logo_name"] == "a-logo.png"

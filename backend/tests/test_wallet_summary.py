import os
import sys
import types
from pathlib import Path

import pytest
from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_KEY", "dummy")

fake_supabase_module = types.ModuleType("supabase")
fake_supabase_module.Client = object
fake_supabase_module.create_client = lambda *args, **kwargs: object()
sys.modules["supabase"] = fake_supabase_module

import server


USER_A = {
    "sub": "user_a",
    "role": "employee",
    "email": "a@example.com",
    "employee_id": "emp_a",
}
WALLET_RPC_MIGRATION = Path(__file__).resolve().parents[1] / "migrations" / "20260803_phase3_wallet_summary_rpc.sql"


class WalletQuery:
    def __init__(self, rows):
        self.rows = list(rows)
        self.filters = []
        self.in_filters = []

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, field, value):
        self.filters.append((field, value))
        return self

    def in_(self, field, values):
        self.in_filters.append((field, set(values)))
        return self

    def execute(self):
        rows = self.rows
        for field, value in self.filters:
            rows = [row for row in rows if row.get(field) == value]
        for field, values in self.in_filters:
            rows = [row for row in rows if row.get(field) in values]
        return types.SimpleNamespace(data=rows)


class WalletRpc:
    def __init__(self, db, params):
        self.db = db
        self.employee_id = params["p_employee_id"]

    def execute(self):
        expenses = [
            row for row in self.db.rows["expenses"]
            if row.get("employee_id") == self.employee_id and row.get("status") == "approved"
        ]
        topups = [
            row for row in self.db.rows["wallet_topups"]
            if row.get("employee_id") == self.employee_id and row.get("status") == "completed"
        ]
        withdrawals = [
            row for row in self.db.rows["withdrawals"]
            if row.get("employee_id") == self.employee_id and row.get("status") in server.WALLET_WITHDRAWAL_DEBIT_STATUSES
        ]
        summary = server.wallet_summary_from_components(
            sum((server.money_decimal(row.get("amount")) for row in expenses), server.Decimal("0")),
            sum((server.money_decimal(row.get("amount")) for row in topups), server.Decimal("0")),
            sum((server.money_decimal(row.get("amount")) for row in withdrawals), server.Decimal("0")),
            len(expenses),
            len(topups),
            len(withdrawals),
            1,
        )
        return types.SimpleNamespace(data=[server.wallet_summary_public(summary)])


class WalletSupabase:
    def __init__(self, rows):
        self.rows = {
            "expenses": rows.get("expenses", []),
            "wallet_topups": rows.get("wallet_topups", []),
            "withdrawals": rows.get("withdrawals", []),
        }

    def table(self, table_name):
        return WalletQuery(self.rows.get(table_name, []))

    def rpc(self, name, params):
        assert name == "get_wallet_summary"
        return WalletRpc(self, params)


def assert_wallet_match(monkeypatch, rows, employee_id="emp_a"):
    monkeypatch.setattr(server, "supabase", WalletSupabase(rows))
    current = server.legacy_wallet_summary(employee_id)
    new = server.rpc_wallet_summary(employee_id)
    assert server.wallet_summary_decimal_tuple(current) == server.wallet_summary_decimal_tuple(new)
    return new


def test_wallet_empty(monkeypatch):
    summary = assert_wallet_match(monkeypatch, {})
    assert summary["available_balance"] == 0


def test_wallet_topup_only(monkeypatch):
    summary = assert_wallet_match(monkeypatch, {"wallet_topups": [{"employee_id": "emp_a", "status": "completed", "amount": 500}]})
    assert summary["total_added"] == 500


def test_wallet_expense_only(monkeypatch):
    summary = assert_wallet_match(monkeypatch, {"expenses": [{"employee_id": "emp_a", "status": "approved", "amount": 300}]})
    assert summary["total_approved"] == 300


def test_wallet_withdrawal_only_is_floored(monkeypatch):
    summary = assert_wallet_match(monkeypatch, {"withdrawals": [{"employee_id": "emp_a", "status": "pending", "amount": 100}]})
    assert summary["available_balance"] == 0


def test_wallet_topup_plus_expense(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "expenses": [{"employee_id": "emp_a", "status": "approved", "amount": 300}],
            "wallet_topups": [{"employee_id": "emp_a", "status": "completed", "amount": 700}],
        },
    )
    assert summary["available_balance"] == 1000


def test_wallet_topup_plus_withdrawal(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "wallet_topups": [{"employee_id": "emp_a", "status": "completed", "amount": 700}],
            "withdrawals": [{"employee_id": "emp_a", "status": "processing", "amount": 200}],
        },
    )
    assert summary["available_balance"] == 500


def test_wallet_expense_plus_withdrawal(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "expenses": [{"employee_id": "emp_a", "status": "approved", "amount": 700}],
            "withdrawals": [{"employee_id": "emp_a", "status": "completed", "amount": 200}],
        },
    )
    assert summary["available_balance"] == 500


def test_wallet_all_three_combined_multiple_transactions(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "expenses": [
                {"employee_id": "emp_a", "status": "approved", "amount": 100},
                {"employee_id": "emp_a", "status": "approved", "amount": 200},
            ],
            "wallet_topups": [
                {"employee_id": "emp_a", "status": "completed", "amount": 300},
                {"employee_id": "emp_a", "status": "completed", "amount": 400},
            ],
            "withdrawals": [
                {"employee_id": "emp_a", "status": "pending", "amount": 50},
                {"employee_id": "emp_a", "status": "approved", "amount": 60},
                {"employee_id": "emp_a", "status": "processing", "amount": 70},
                {"employee_id": "emp_a", "status": "completed", "amount": 80},
            ],
        },
    )
    assert summary["available_balance"] == 740


def test_wallet_excludes_non_debit_statuses(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "expenses": [
                {"employee_id": "emp_a", "status": "approved", "amount": 100},
                {"employee_id": "emp_a", "status": "pending", "amount": 999},
                {"employee_id": "emp_a", "status": "rejected", "amount": 999},
            ],
            "wallet_topups": [
                {"employee_id": "emp_a", "status": "completed", "amount": 100},
                {"employee_id": "emp_a", "status": "pending", "amount": 999},
                {"employee_id": "emp_a", "status": "cancelled", "amount": 999},
            ],
            "withdrawals": [
                {"employee_id": "emp_a", "status": "rejected", "amount": 999},
                {"employee_id": "emp_a", "status": "cancelled", "amount": 999},
            ],
        },
    )
    assert summary["available_balance"] == 200


def test_wallet_decimal_and_large_amounts(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "expenses": [{"employee_id": "emp_a", "status": "approved", "amount": "1000000000.10"}],
            "wallet_topups": [{"employee_id": "emp_a", "status": "completed", "amount": "0.20"}],
            "withdrawals": [{"employee_id": "emp_a", "status": "pending", "amount": "0.05"}],
        },
    )
    assert server.money_decimal(summary["available_balance"]) == server.Decimal("1000000000.25")


def test_wallet_missing_null_values(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "expenses": [{"employee_id": "emp_a", "status": "approved", "amount": None}],
            "wallet_topups": [{"employee_id": "emp_a", "status": "completed", "amount": ""}],
            "withdrawals": [{"employee_id": "emp_a", "status": "pending"}],
        },
    )
    assert summary["available_balance"] == 0


def test_wallet_ignores_other_employee_rows(monkeypatch):
    summary = assert_wallet_match(
        monkeypatch,
        {
            "expenses": [
                {"employee_id": "emp_a", "status": "approved", "amount": 100},
                {"employee_id": "emp_b", "status": "approved", "amount": 900},
            ],
            "wallet_topups": [{"employee_id": "emp_b", "status": "completed", "amount": 900}],
            "withdrawals": [{"employee_id": "emp_b", "status": "pending", "amount": 900}],
        },
    )
    assert summary["available_balance"] == 100


def test_wallet_balance_blocks_unauthorized_employee(monkeypatch):
    monkeypatch.setattr(server, "get_wallet_summary", lambda *_args, **_kwargs: {"available_balance": 0})
    with pytest.raises(HTTPException) as exc:
        server.get_wallet_balance("emp_b", USER_A)
    assert exc.value.status_code == 403


def test_withdrawal_blocks_cross_employee_attempt(monkeypatch):
    request = server.WithdrawalRequestCreate(employee_id="emp_b", amount=10)
    with pytest.raises(HTTPException) as exc:
        server.request_withdrawal(request, USER_A)
    assert exc.value.status_code == 403


def test_wallet_rpc_migration_uses_invoker_not_definer():
    sql = WALLET_RPC_MIGRATION.read_text(encoding="utf-8").lower()
    assert "create or replace function public.get_wallet_summary" in sql
    assert "security invoker" in sql
    assert "security definer" not in sql


def test_wallet_rpc_migration_revokes_direct_client_execute():
    sql = WALLET_RPC_MIGRATION.read_text(encoding="utf-8").lower()
    assert "revoke all on function public.get_wallet_summary(text) from public" in sql
    assert "from anon" in sql
    assert "from authenticated" in sql
    assert "grant execute on function public.get_wallet_summary(text) to service_role" in sql


def test_wallet_rpc_migration_matches_legacy_formula_and_statuses():
    sql = " ".join(WALLET_RPC_MIGRATION.read_text(encoding="utf-8").lower().split())
    assert "from expenses" in sql
    assert "status = 'approved'" in sql
    assert "from wallet_topups" in sql
    assert "status = 'completed'" in sql
    assert "from withdrawals" in sql
    assert "status in ('pending', 'approved', 'processing', 'completed')" in sql
    assert "greatest( 0::numeric, approved_expenses.total_amount + completed_topups.total_amount - debited_withdrawals.total_amount ) as available_balance" in sql

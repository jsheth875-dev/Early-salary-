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


def assert_forbidden(callable_):
    with pytest.raises(HTTPException) as exc:
        callable_()
    assert exc.value.status_code == 403


def test_user_a_cannot_update_user_b_group_health_family_member(monkeypatch):
    writes = []
    monkeypatch.setattr(
        server,
        "group_health_get_record",
        lambda table_name, record_id: {
            "id": record_id,
            "employee_id": "emp_b",
            "employer_id": "employer_b",
            "name": "User B Dependent",
            "dob": "2010-01-01",
            "relation": "child",
        },
    )
    monkeypatch.setattr(server, "group_health_save_record", lambda *args, **kwargs: writes.append(args))

    request = server.GroupHealthFamilyMemberRequest(
        employee_id="emp_a",
        name="Changed Name",
        dob="2010-01-01",
        relation="child",
    )

    assert_forbidden(lambda: server.employee_update_group_health_family_member("member_b", request, USER_A))
    assert writes == []


def test_user_a_cannot_create_bbps_payment_for_user_b_bill_fetch(monkeypatch):
    monkeypatch.setattr(
        server,
        "fetch_from_table_or_memory",
        lambda table_name, item_id, memory_store: {
            "id": item_id,
            "employee_id": "emp_b",
            "amount": 1000,
        },
    )

    request = server.BbpsPaymentRequest(
        employee_id="emp_a",
        bill_fetch_id="fetch_b",
        amount=1000,
    )

    assert_forbidden(lambda: server.create_bbps_payment(request, USER_A))


def test_bbps_payment_requires_owned_bill_fetch_reference(monkeypatch):
    writes = []
    monkeypatch.setattr(server.bbps_adapter, "pay_bill", lambda request: writes.append(request))

    request = server.BbpsPaymentRequest(
        employee_id="emp_a",
        amount=1000,
    )

    with pytest.raises(HTTPException) as exc:
        server.create_bbps_payment(request, USER_A)
    assert exc.value.status_code == 400
    assert writes == []


def test_user_a_cannot_reuse_user_b_bbps_payment_reference(monkeypatch):
    class Query:
        def select(self, *_args, **_kwargs):
            return self

        def eq(self, *_args, **_kwargs):
            return self

        def execute(self):
            return types.SimpleNamespace(
                data=[{
                    "id": "payment_b",
                    "employee_id": "emp_b",
                    "idempotency_key": "shared-reference",
                }]
            )

    class ExistingPaymentSupabase:
        def table(self, table_name):
            assert table_name == "bbps_payments"
            return Query()

    writes = []
    monkeypatch.setattr(server, "supabase", ExistingPaymentSupabase())
    monkeypatch.setattr(
        server,
        "fetch_from_table_or_memory",
        lambda table_name, item_id, memory_store: {
            "id": item_id,
            "employee_id": "emp_a",
            "amount": 1000,
        },
    )
    monkeypatch.setattr(server.bbps_adapter, "pay_bill", lambda request: writes.append(request))

    request = server.BbpsPaymentRequest(
        employee_id="emp_a",
        bill_fetch_id="fetch_a",
        amount=1000,
        idempotency_key="shared-reference",
    )

    assert_forbidden(lambda: server.create_bbps_payment(request, USER_A))
    assert writes == []


def test_user_a_cannot_create_payment_for_user_b_credit_card(monkeypatch):
    class BrokenSupabase:
        def table(self, *_args, **_kwargs):
            raise RuntimeError("force fallback lookup")

    writes = []
    monkeypatch.setattr(server, "supabase", BrokenSupabase())
    monkeypatch.setattr(
        server,
        "get_fallback_record",
        lambda table_name, item_id: {
            "id": item_id,
            "employee_id": "emp_b",
        } if table_name == "credit_cards" else None,
    )
    monkeypatch.setattr(server, "save_fallback_record", lambda *args, **kwargs: writes.append(args))
    monkeypatch.setattr(server, "assert_employee_product_enabled", lambda *args, **kwargs: {"employee_id": "emp_a"})

    request = server.CreditCardPaymentRequest(
        employee_id="emp_a",
        card_id="card_b",
        amount=500,
    )

    assert_forbidden(lambda: server.create_credit_card_payment(request, USER_A))
    assert writes == []

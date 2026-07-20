import os
import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault('SUPABASE_URL', 'https://example.supabase.co')
os.environ.setdefault('SUPABASE_KEY', 'dummy')

fake_supabase_module = types.ModuleType('supabase')
fake_supabase_module.Client = object
fake_supabase_module.create_client = lambda *args, **kwargs: object()
sys.modules['supabase'] = fake_supabase_module

import server


def test_resolve_expense_supervisor_matches_user_and_employee_ids():
    expense = {'details': {'supervisor_id': 'sup_123'}}
    employee_profile = {'supervisor_id': 'sup_123'}

    assigned_id, _ = server.resolve_expense_supervisor(expense, employee_profile, 'sup_123')
    assert assigned_id == 'sup_123'

    assigned_id, _ = server.resolve_expense_supervisor(expense, employee_profile, None, 'sup_123')
    assert assigned_id == 'sup_123'

    assigned_id, _ = server.resolve_expense_supervisor(expense, employee_profile, 'other')
    assert assigned_id is None


def test_build_expense_update_payload_skips_unsupported_columns():
    payload = server.build_expense_update_payload('approved', remarks='Looks good')

    assert payload['status'] == 'approved'
    assert 'approver_remarks' not in payload
    assert 'payout_status' not in payload

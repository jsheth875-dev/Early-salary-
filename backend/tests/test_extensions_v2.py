import os
import sys
import types
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault('SUPABASE_URL', 'https://example.supabase.co')
os.environ.setdefault('SUPABASE_KEY', 'dummy')

fake_supabase_module = types.ModuleType('supabase')
fake_supabase_module.Client = object
fake_supabase_module.create_client = lambda *args, **kwargs: object()
sys.modules.setdefault('supabase', fake_supabase_module)

import server  # noqa: E402  (also proves the v2 router mounts without breaking the app)
import extensions_v2 as v2  # noqa: E402

TODAY = date(2026, 11, 30)


def test_v2_routes_are_mounted_and_existing_routes_untouched():
    paths = {getattr(r, 'path', '') for r in server.app.routes}
    for p in ['/api/v2/activity/{employee_id}', '/api/v2/approvals/inbox', '/api/v2/support/tickets',
              '/api/v2/expenses/{expense_id}/timeline', '/api/v2/prespend', '/api/v2/approvals/delegations']:
        assert p in paths
    for p in ['/api/expenses/submit', '/api/supervisor/expenses/{expense_id}/approve',
              '/api/employer/expenses/{expense_id}/approve', '/api/bbps/payments', '/api/eligibility/{employee_id}']:
        assert p in paths


def test_self_approval_is_blocked_even_if_user_is_the_supervisor():
    ok, how = v2.can_decide('E1', 'E1', {'E1', 'u1'}, [], TODAY)
    assert (ok, how) == (False, 'self')


def test_direct_supervisor_can_decide():
    assert v2.can_decide('E2', 'S1', {'S1'}, [], TODAY) == (True, 'direct')


def test_unrelated_user_cannot_decide():
    assert v2.can_decide('E2', 'S1', {'X9'}, [], TODAY) == (False, 'not_assigned')


def test_active_delegation_allows_and_expired_or_revoked_does_not():
    d = {'id': 'd1', 'employee_id': 'S1', 'from_keys': ['S1', 'u-s1'], 'to_employee_id': 'D1',
         'starts_on': '2026-11-25', 'ends_on': '2026-12-05', 'revoked_at': ''}
    assert v2.can_decide('E2', 'S1', {'D1'}, [d], TODAY) == (True, 'delegated:d1')
    assert v2.can_decide('E2', 'u-s1', {'D1'}, [d], TODAY)[0] is True
    expired = {**d, 'ends_on': '2026-11-29'}
    assert v2.can_decide('E2', 'S1', {'D1'}, [expired], TODAY)[0] is False
    revoked = {**d, 'revoked_at': '2026-11-28T10:00:00'}
    assert v2.can_decide('E2', 'S1', {'D1'}, [revoked], TODAY)[0] is False
    # a delegate can never approve their own claim
    assert v2.can_decide('D1', 'S1', {'D1'}, [d], TODAY) == (False, 'self')


def test_duplicate_detection():
    base = {'id': 'a', 'employee_id': 'E1', 'category': 'food', 'amount': 500, 'expense_date': '2026-11-20', 'status': 'pending_supervisor'}
    others = [
        {'id': 'b', 'employee_id': 'E1', 'category': 'food', 'amount': 500.2, 'expense_date': '2026-11-22', 'status': 'approved', 'claim_number': 'EXP-B'},
        {'id': 'c', 'employee_id': 'E1', 'category': 'food', 'amount': 500, 'expense_date': '2026-11-10', 'status': 'approved'},
        {'id': 'd', 'employee_id': 'E1', 'category': 'travel', 'amount': 500, 'expense_date': '2026-11-20', 'status': 'approved'},
        {'id': 'e', 'employee_id': 'E1', 'category': 'food', 'amount': 500, 'expense_date': '2026-11-20', 'status': 'rejected'},
        {'id': 'f', 'employee_id': 'E9', 'category': 'food', 'amount': 500, 'expense_date': '2026-11-20', 'status': 'approved'},
        base,
    ]
    assert [m['id'] for m in v2.find_possible_duplicates(base, others)] == ['b']


def test_timeline_states():
    pending = {'id': 'x', 'status': 'pending_supervisor', 'submitted_at': '2026-11-20T10:00:00', 'details': {'supervisor_status': 'pending'}}
    t = v2.build_expense_timeline(pending)
    assert [s['status'] for s in t['steps']] == ['done', 'current', 'pending', 'pending']

    at_employer = {**pending, 'status': 'pending_employer', 'details': {'supervisor_status': 'approved'}}
    assert [s['status'] for s in v2.build_expense_timeline(at_employer)['steps']] == ['done', 'done', 'current', 'pending']

    paid = {**pending, 'status': 'approved', 'payout_status': 'credited', 'details': {'supervisor_status': 'approved'}}
    assert [s['status'] for s in v2.build_expense_timeline(paid)['steps']] == ['done', 'done', 'done', 'done']

    sup_rejected = {**pending, 'status': 'rejected', 'details': {'supervisor_status': 'rejected'}}
    assert [s['status'] for s in v2.build_expense_timeline(sup_rejected)['steps']] == ['done', 'failed', 'pending', 'pending']

    no_sup = {**pending, 'status': 'pending_employer', 'details': {'supervisor_status': 'not_required'}}
    assert v2.build_expense_timeline(no_sup)['steps'][1]['status'] == 'skipped'


def test_timeline_clarification_open_until_reply():
    exp = {'id': 'x', 'status': 'pending_supervisor', 'details': {}}
    ev1 = {'action': 'clarify', 'at': '2026-11-21T10:00:00', 'remarks': 'Which client?'}
    assert v2.build_expense_timeline(exp, [ev1])['waiting_on_claimant'] is True
    ev2 = {'action': 'respond', 'at': '2026-11-21T11:00:00', 'remarks': 'ACME'}
    assert v2.build_expense_timeline(exp, [ev1, ev2])['waiting_on_claimant'] is False


def test_activity_row_and_receipt_masking():
    row = v2.activity_row('expense', {'id': '1', 'category': 'office_supplies', 'amount': '250', 'status': 'approved', 'submitted_at': '2026-11-01T09:00:00', 'claim_number': 'EXP-1'})
    assert row['title'] == 'Expense · Office Supplies' and row['amount'] == 250.0 and row['reference'] == 'EXP-1'
    fields = v2.receipt_fields('withdrawal', {'id': 'w', 'amount': 1000, 'bank_account': '123456789012', 'status': 'completed'})
    acct = [f for f in fields if f['label'] == 'Account'][0]['value']
    assert acct.endswith('9012') and '1234' not in acct


# ---------------------------------------------------------------- HDFC PIXEL endpoints (in-memory store)
def _client(monkeypatch, user):
    from fastapi.testclient import TestClient
    store = {}
    monkeypatch.setattr(server, 'save_fallback_record', lambda t, row: store.__setitem__((t, row['id']), dict(row)))
    monkeypatch.setattr(server, 'get_fallback_record', lambda t, i: dict(store[(t, i)]) if (t, i) in store else None)
    monkeypatch.setattr(server, 'list_fallback_records', lambda t, e: [dict(v) for (tt, _), v in store.items() if tt == t and v.get('employee_id') == e])
    monkeypatch.setattr(server, 'get_credit_record', lambda e: {})
    monkeypatch.setattr(server, 'list_fallback_records_by_type', lambda t: [dict(v) for (tt, _), v in store.items() if tt == t])
    server.app.dependency_overrides[server.require_admin] = lambda: (_ for _ in ()).throw(server.HTTPException(status_code=403, detail='Admin access required')) if holder['user'].get('role') != 'admin' else holder['user']
    holder = {'user': user}
    monkeypatch.setattr(server, 'decode_authorization_header', lambda h: {'sub': holder['user']['sub']})
    monkeypatch.setattr(server, 'assert_jwt_user_is_current', lambda payload: holder['user'])
    server.app.dependency_overrides[server.require_user] = lambda: holder['user']
    client = TestClient(server.app)
    client.holder = holder
    return client, store


def test_pixel_referral_needs_all_consents_and_dedupes(monkeypatch):
    c, _ = _client(monkeypatch, {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1', 'employer_id': 'emp1'})
    try:
        r = c.post('/api/v2/pixel/referral', json={'product': 'play', 'network': 'RuPay', 'consents': {'share_details': True}})
        assert r.status_code == 400
        body = {'product': 'play', 'network': 'RuPay', 'consents': {'share_details': True, 'contact': True, 'terms': True}}
        r = c.post('/api/v2/pixel/referral', json=body)
        assert r.status_code == 200 and r.json()['application']['reference'].startswith('ARH-PX-')
        assert r.json()['official_url'].startswith('https://v.hdfc.bank.in/')
        assert c.post('/api/v2/pixel/referral', json=body).status_code == 409          # duplicate within 30 days
        assert c.post('/api/v2/pixel/referral', json={**body, 'force': True}).status_code == 200
        apps = c.get('/api/v2/pixel/applications').json()['applications']
        assert len(apps) == 2
        r = c.post(f"/api/v2/pixel/applications/{apps[0]['id']}/status", json={'status': 'approved'})
        assert r.status_code == 200 and r.json()['application']['events'][-1]['src'] == 'You (self-reported)'
        assert c.post(f"/api/v2/pixel/applications/{apps[0]['id']}/status", json={'status': 'hacked'}).status_code == 400
        consents = c.get('/api/v2/consents').json()['consents']
        assert any(x['key'].startswith('pixel_ARH-PX-') for x in consents)
    finally:
        server.app.dependency_overrides.clear()


def test_pixel_application_is_private(monkeypatch):
    c, store = _client(monkeypatch, {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1', 'employer_id': 'emp1'})
    try:
        body = {'product': 'go', 'network': 'Visa', 'consents': {'share_details': True, 'contact': True, 'terms': True}}
        app_id = c.post('/api/v2/pixel/referral', json=body).json()['application']['id']
        c.holder['user'] = {'sub': 'u2', 'role': 'employee', 'employee_id': 'E2', 'employer_id': 'emp1'}
        assert c.post(f'/api/v2/pixel/applications/{app_id}/status', json={'status': 'approved'}).status_code == 404
        assert c.get('/api/v2/pixel/applications').json()['applications'] == []
    finally:
        server.app.dependency_overrides.clear()


def test_demo_number_and_bbps_gate(monkeypatch):
    assert not v2.is_demo_mobile('+91 79775 37126')  # no demo accounts unless DEMO_MOBILES is set
    monkeypatch.setenv('DEMO_MOBILES', '7977537126')
    assert v2.is_demo_mobile('+91 79775 37126') and not v2.is_demo_mobile('9876543210')
    c, _ = _client(monkeypatch, {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1', 'employer_id': 'emp1'})
    try:
        monkeypatch.setattr(v2, 'user_mobile', lambda srv, user: '9876543210')
        assert c.get('/api/v2/me/mode').json()['demo'] is False
        r = c.post('/api/bbps/payments', json={'employee_id': 'E1', 'bill_fetch_id': 'x', 'amount': 10, 'idempotency_key': 'k'})
        assert r.status_code == 503 and 'coming soon' in r.json()['detail']
        monkeypatch.setattr(v2, 'user_mobile', lambda srv, user: '7977537126')
        assert c.get('/api/v2/me/mode').json()['demo'] is True
    finally:
        server.app.dependency_overrides.clear()


def test_feature_scopes():
    cfg = {'pixel': {'enabled': True, 'scope': 'employers', 'employer_ids': ['emp1'], 'employee_ids': []},
           'support_tickets': {'enabled': False, 'scope': 'all', 'employer_ids': [], 'employee_ids': []},
           'calculators': {'enabled': True, 'scope': 'employees', 'employer_ids': [], 'employee_ids': ['E2']}}
    u1 = {'role': 'employee', 'employee_id': 'E1', 'employer_id': 'emp1'}
    u2 = {'role': 'employee', 'employee_id': 'E2', 'employer_id': 'emp9'}
    assert v2.feature_on_for(cfg, 'pixel', u1) and not v2.feature_on_for(cfg, 'pixel', u2)
    assert not v2.feature_on_for(cfg, 'support_tickets', u1)
    assert v2.feature_on_for(cfg, 'calculators', u2) and not v2.feature_on_for(cfg, 'calculators', u1)
    assert v2.feature_on_for(cfg, 'unknown_key', u1)


def test_disabled_feature_blocks_api_and_admin_only_config(monkeypatch):
    c, store = _client(monkeypatch, {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1', 'employer_id': 'emp1'})
    try:
        assert c.put('/api/v2/admin/features/support_tickets', json={'enabled': False}).status_code in (401, 403)
        c.holder['user'] = {'sub': 'a1', 'role': 'admin', 'employee_id': '', 'employer_id': ''}
        assert c.put('/api/v2/admin/features/support_tickets', json={'enabled': False}).status_code == 200
        c.holder['user'] = {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1', 'employer_id': 'emp1'}
        r = c.post('/api/v2/support/tickets', json={'subject': 'Help me', 'description': 'Something is wrong here'})
        assert r.status_code == 403
        assert c.get('/api/v2/me/features').json()['features']['support_tickets'] is False
        assert len(c.get('/api/v2/banners').json()['banners']) == 5
    finally:
        server.app.dependency_overrides.clear()


def test_user_docs_are_owner_scoped_and_goal_legacy_import(monkeypatch):
    c, store = _client(monkeypatch, {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1', 'employer_id': 'emp1'})
    import extensions_v2 as v2
    server = v2  # noqa: F841
    store[('wallet_goals', 'g-old')] = {'id': 'g-old', 'employee_id': 'E1', 'title': 'Bike', 'target_amount': 80000, 'saved_amount': 12000, 'target_date': '2027-03-01'}
    import server as srv
    class _NoTable:
        def table(self, *_a, **_k):
            raise RuntimeError('no supabase in tests')
    monkeypatch.setattr(srv, 'supabase', _NoTable())
    r = c.get('/api/v2/docs/goals')
    assert r.status_code == 200, r.text
    items = r.json()['items']
    assert r.json()['imported'] is True and items[0]['name'] == 'Bike' and items[0]['contribs'][0]['amt'] == 12000
    assert c.put('/api/v2/docs/goals/g2', json={'data': {'id': 'g2', 'name': 'Trip', 'target': 50000}}).status_code == 200
    assert len(c.get('/api/v2/docs/goals').json()['items']) == 2
    assert c.put('/api/v2/docs/bogus/x', json={'data': {}}).status_code == 404
    assert c.put('/api/v2/docs/goals/big', json={'data': {'x': 'a' * 200000}}).status_code == 413
    # a goal with a small photo (about 70 KB) saves; other modules keep the 64 KB limit
    assert c.put('/api/v2/docs/goals/photo', json={'data': {'img': 'a' * 70000}}).status_code == 200
    assert c.put('/api/v2/docs/networth/big', json={'data': {'x': 'a' * 70000}}).status_code == 413
    assert c.delete('/api/v2/docs/goals/photo').status_code == 200
    assert c.delete('/api/v2/docs/goals/g2').status_code == 200
    assert [i['_key'] for i in c.get('/api/v2/docs/goals').json()['items']] == ['legacy']
    # another employee cannot see or delete E1's items
    c2, _ = _client(monkeypatch, {'sub': 'u2', 'role': 'employee', 'employee_id': 'E2', 'employer_id': 'emp1'})
    monkeypatch.setattr(srv, 'save_fallback_record', lambda t, row: store.__setitem__((t, row['id']), dict(row)))
    monkeypatch.setattr(srv, 'get_fallback_record', lambda t, i: dict(store[(t, i)]) if (t, i) in store else None)
    monkeypatch.setattr(srv, 'list_fallback_records', lambda t, e: [dict(v) for (tt, _), v in store.items() if tt == t and v.get('employee_id') == e])
    assert c2.get('/api/v2/docs/networth').json()['items'] == []
    assert c2.delete('/api/v2/docs/goals/legacy').status_code == 404


def test_mobile_login_never_opens_an_admin_or_employer_account(monkeypatch):
    # The admin row shares the number with a deleted employee: mobile OTP must not find it.
    rows = [{'id': 'a1', 'role': 'admin', 'mobile': '9324011068'}, {'id': 'e1', 'role': 'employer', 'mobile': '9324011068'}]
    monkeypatch.setattr(server, 'find_users_by_mobile', lambda m: list(rows))
    assert server.find_member_users_by_mobile('9324011068') == []
    server.assert_mobile_free('9324011068')  # a staff row does not block an employee sign-up
    rows.append({'id': 'u1', 'role': 'employee', 'mobile': '9324011068'})
    assert [u['id'] for u in server.find_member_users_by_mobile('9324011068')] == ['u1']


def test_gst_on_fee_slabs():
    s = dict(server.DEFAULT_PLATFORM_SETTINGS)
    assert server.calculate_platform_fee(20000, None, s) == 499
    assert server.calculate_platform_fee(40000, None, s) == 699
    assert server.calculate_platform_fee(80000, None, s) == 999
    assert server.calculate_fee_gst(499, s) == 89.82
    s['gst_percentage'] = 0
    assert server.calculate_fee_gst(499, s) == 0


def test_staff_sign_in_page_accepts_mobile_or_email(monkeypatch):
    # Staff page (purpose "staff"): the mobile finds only admin / employer; the employee app never does.
    rows = [{'id': 'a1', 'role': 'admin', 'mobile': '9324011068'}, {'id': 'u1', 'role': 'employee', 'mobile': '9324011068'}]
    monkeypatch.setattr(server, 'find_users_by_mobile', lambda m: list(rows))
    assert [u['id'] for u in server.find_staff_by_mobile('9324011068')] == ['a1']
    assert [u['id'] for u in server.find_member_users_by_mobile('9324011068')] == ['u1']
    store = {}
    monkeypatch.setattr(server, 'require_database_service_role', lambda: None)
    monkeypatch.setattr(server, 'get_fallback_record', lambda t, k: store.get(k))
    monkeypatch.setattr(server, 'save_fallback_record', lambda t, r: store.__setitem__(r['id'], dict(r)))
    sent = {}
    monkeypatch.setattr(server, 'send_sms_otp', lambda m, c: sent.update(code=c))
    monkeypatch.setattr(server, 'create_refresh_token', lambda u, h: 'rt')
    r = server.otp_send(server.OtpSendRequest(mobile='9324011068', purpose='staff'))
    assert r['channel'] == 'sms' and 'otp_staff_9324011068' in store
    out = server.otp_verify_login(server.OtpVerifyRequest(mobile='9324011068', otp=sent['code'], purpose='staff'))
    assert out['user']['id'] == 'a1'


def test_smtp_sender_from_and_ssl(monkeypatch):
    monkeypatch.setenv('SMTP_HOST', 'smtp.gmail.com'); monkeypatch.setenv('SMTP_PORT', '465')
    monkeypatch.setenv('SMTP_USERNAME', 'ops@example.com'); monkeypatch.setenv('SMTP_PASSWORD', 'abcd efgh ijkl mnop')
    monkeypatch.delenv('SMTP_FROM_EMAIL', raising=False)
    cfg = server.smtp_config()
    assert cfg['from_email'] == 'ops@example.com' and cfg['password'] == 'abcdefghijklmnop'
    used = {}
    class FakeSSL:
        def __init__(self, h, p, timeout=20): used['ssl'] = (h, p)
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def login(self, u, p): used['login'] = u
        def send_message(self, m, to_addrs=None): used['sent'] = True
        def starttls(self): used['tls'] = True
    monkeypatch.setattr(server.smtplib, 'SMTP_SSL', FakeSSL)
    from email.message import EmailMessage
    server.smtp_send(cfg, EmailMessage())
    assert used == {'ssl': ('smtp.gmail.com', 465), 'login': 'ops@example.com', 'sent': True}

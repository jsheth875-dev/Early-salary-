"""My Card (prepaid card) money rules, against an in-memory store."""
import hashlib
import hmac
import json
import os
import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import prepaid_card as pc  # noqa: E402


class FakeTable:
    def __init__(self, db, name):
        self.db, self.name, self._upd, self._id = db, name, None, None

    def insert(self, row):
        if self.db.get('fail_' + self.name):
            raise RuntimeError('insert failed')
        self.db.setdefault(self.name, {})[row['id']] = dict(row)
        return self

    def update(self, values):
        self._upd = values
        return self

    def eq(self, k, v):
        self._id = v
        return self

    def execute(self):
        if self._upd is not None and self._id in self.db.get(self.name, {}):
            self.db[self.name][self._id].update(self._upd)
        return types.SimpleNamespace(data=[])


def make(kyc=True, wallet=10000.0):
    db = {'records': {}}
    state = {'user': {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1'}, 'kyc': kyc}

    def require_user():
        return state['user']

    def require_admin():
        if state['user'].get('role') != 'admin':
            raise HTTPException(status_code=403, detail='admin only')
        return state['user']

    def save(table, row):
        if db.get('fail_ledger') and table == pc.T_TXN:
            raise HTTPException(status_code=500, detail='save failed')
        db['records'][(table, row['id'])] = json.loads(json.dumps(row))

    def get(table, rid):
        r = db['records'].get((table, rid))
        return json.loads(json.dumps(r)) if r else None

    def lst(table, eid):
        return [json.loads(json.dumps(v)) for (t, _), v in db['records'].items() if t == table and v.get('employee_id') == eid]

    def lst_type(table):
        return [json.loads(json.dumps(v)) for (t, _), v in db['records'].items() if t == table]

    def wallet_summary(eid, stats=None, label_prefix=''):
        debit = sum(float(w['amount']) for w in db.get('withdrawals', {}).values() if w['employee_id'] == eid and w['status'] in ('pending', 'approved', 'processing', 'completed'))
        credit = sum(float(t['amount']) for t in db.get('wallet_topups', {}).values() if t['employee_id'] == eid and t['status'] == 'completed')
        return {'available_balance': max(0.0, wallet + credit - debit)}

    srv = types.SimpleNamespace(
        require_user=require_user, require_admin=require_admin, logger=types.SimpleNamespace(warning=print, error=print, critical=print, info=print),
        now_iso=lambda: '2026-12-05T10:00:00', supabase=types.SimpleNamespace(table=lambda name: FakeTable(db, name)),
        save_fallback_record=save, get_fallback_record=get, list_fallback_records=lst, list_fallback_records_by_type=lst_type,
        get_wallet_summary=wallet_summary, kyc_status_for=lambda eid: {'complete': state['kyc']},
        get_employee_for_access=lambda eid: {'name': 'Pooja Sheth', 'employer_id': 'emp1', 'employer_name': 'Acme'},
        notify_employee_safe=lambda *a, **k: None,
    )
    app = FastAPI()
    app.include_router(pc.build_card_router(srv), prefix='/api')
    return TestClient(app), db, state


def test_every_employee_gets_a_card_with_zero_balance():
    c, db, _ = make()
    r = c.get('/api/v2/card').json()
    assert r['balance'] == 0 and r['card']['status'] == 'inactive' and r['card']['holder'] == 'POOJA SHETH'
    assert r['card']['card_ref'].startswith('AM ')
    assert {x['key'] for x in r['categories']} >= {'food', 'fuel', 'travel', 'hotel', 'taxi', 'mobile', 'office', 'ent', 'medical', 'benefit', 'other'}
    assert r['wallet_available'] == 10000 and r['network']['connected'] is False


def test_recharge_moves_money_from_wallet_and_respects_minimum_and_max():
    c, db, _ = make()
    assert c.post('/api/v2/card/recharge', json={'amount': 100}).status_code == 400   # below Rs. 500 minimum
    r = c.post('/api/v2/card/recharge', json={'amount': 2000, 'key': 'k1'}).json()
    assert r['balance'] == 2000 and r['wallet_available'] == 8000
    w = list(db['withdrawals'].values())[0]
    assert w['status'] == 'completed' and w['bank_name'] == 'Advance Money Card' and w['amount'] == 2000
    # the same tap again never charges twice
    r2 = c.post('/api/v2/card/recharge', json={'amount': 2000, 'key': 'k1'}).json()
    assert r2['repeat'] is True and r2['balance'] == 2000 and len(db['withdrawals']) == 1
    # more than the wallet has
    assert c.post('/api/v2/card/recharge', json={'amount': 9000, 'key': 'k2'}).status_code == 400


def test_max_card_balance():
    c, db, _ = make(wallet=100000)
    assert c.post('/api/v2/card/recharge', json={'amount': 50000, 'key': 'a'}).status_code == 200
    r = c.post('/api/v2/card/recharge', json={'amount': 500, 'key': 'b'})
    assert r.status_code == 400 and 'up to Rs. 50,000' in r.json()['detail']


def test_kyc_needed_before_recharge():
    c, db, state = make(kyc=False)
    r = c.post('/api/v2/card/recharge', json={'amount': 1000})
    assert r.status_code == 400 and 'KYC' in r.json()['detail'] and 'withdrawals' not in db


def test_failed_ledger_save_gives_wallet_money_back():
    c, db, _ = make()
    db['fail_ledger'] = True
    assert c.post('/api/v2/card/recharge', json={'amount': 1000}).status_code == 502
    assert list(db['withdrawals'].values())[0]['status'] == 'rejected'


def test_unload_back_to_wallet():
    c, db, _ = make()
    c.post('/api/v2/card/recharge', json={'amount': 3000, 'key': 'a'})
    assert c.post('/api/v2/card/unload', json={'amount': 5000}).status_code == 400
    r = c.post('/api/v2/card/unload', json={'amount': 1000, 'key': 'u'}).json()
    assert r['balance'] == 2000 and r['wallet_available'] == 8000
    db['fail_wallet_topups'] = True
    assert c.post('/api/v2/card/unload', json={'amount': 500, 'key': 'v'}).status_code == 502
    assert c.get('/api/v2/card').json()['balance'] == 2000


def test_in_app_pay_checks_rules_and_never_charges_without_network():
    c, db, _ = make()
    c.post('/api/v2/card/recharge', json={'amount': 5000, 'key': 'a'})
    r = c.post('/api/v2/card/pay', json={'category': 'food', 'merchant': 'Cafe', 'amount': 200})
    assert r.status_code == 400 and 'not activated' in r.json()['detail']
    c.post('/api/v2/card/activate')
    r = c.post('/api/v2/card/pay', json={'category': 'food', 'merchant': 'Cafe', 'amount': 6000})
    assert r.status_code == 400 and 'Not enough balance' in r.json()['detail']
    r = c.post('/api/v2/card/pay', json={'category': 'food', 'merchant': 'Cafe', 'amount': 200})
    assert r.status_code == 503
    assert c.get('/api/v2/card').json()['balance'] == 5000


def sign(body, secret='s3cret'):
    raw = json.dumps(body).encode()
    return raw, hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()


def test_network_authorization_by_mcc_limit_and_balance(monkeypatch):
    monkeypatch.setenv('CARD_NETWORK_SECRET', 's3cret')
    c, db, state = make()
    c.post('/api/v2/card/recharge', json={'amount': 4000, 'key': 'a'})
    c.post('/api/v2/card/activate')
    state['user'] = {'sub': 'admin', 'role': 'admin'}
    assert c.put('/api/v2/admin/cards/E1/limits', json={'limits': {'food': 3000}}).status_code == 200
    state['user'] = {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1'}
    raw, sig = sign({'network_txn_id': 'N1', 'employee_id': 'E1', 'amount': 450, 'mcc': '5812', 'merchant': 'Cafe'})
    assert c.post('/api/v2/card/network/authorize', content=raw, headers={'X-Card-Signature': 'bad'}).status_code == 401
    assert c.post('/api/v2/card/network/authorize', content=raw, headers={'X-Card-Signature': sig}).json()['approved'] is True
    # repeated message from the network: same answer, charged once
    assert c.post('/api/v2/card/network/authorize', content=raw, headers={'X-Card-Signature': sig}).json()['approved'] is True
    v = c.get('/api/v2/card').json()
    assert v['balance'] == 3550 and next(x for x in v['categories'] if x['key'] == 'food')['spent'] == 450
    # over the Rs. 3,000 food limit set by the admin
    raw, sig = sign({'network_txn_id': 'N2', 'employee_id': 'E1', 'amount': 2700, 'mcc': '5812', 'merchant': 'Cafe'})
    assert c.post('/api/v2/card/network/authorize', content=raw, headers={'X-Card-Signature': sig}).json()['approved'] is False
    # fuel is its own limit; more than the balance is declined
    raw, sig = sign({'network_txn_id': 'N3', 'employee_id': 'E1', 'amount': 9999, 'mcc': '5541', 'merchant': 'Pump'})
    assert c.post('/api/v2/card/network/authorize', content=raw, headers={'X-Card-Signature': sig}).json()['approved'] is False
    # frozen card declines
    c.post('/api/v2/card/freeze', json={'frozen': True})
    raw, sig = sign({'network_txn_id': 'N4', 'employee_id': 'E1', 'amount': 10, 'mcc': '5411', 'merchant': 'Shop'})
    assert c.post('/api/v2/card/network/authorize', content=raw, headers={'X-Card-Signature': sig}).json()['approved'] is False
    # refund comes back to the balance
    raw, sig = sign({'network_txn_id': 'N1', 'employee_id': 'E1', 'amount': 450, 'mcc': '5812', 'merchant': 'Cafe', 'kind': 'refund'})
    assert c.post('/api/v2/card/network/authorize', content=raw, headers={'X-Card-Signature': sig}).json()['approved'] is True
    assert c.get('/api/v2/card').json()['balance'] == 4000


def test_mcc_categories():
    assert pc.mcc_category('5812') == 'food' and pc.mcc_category('5541') == 'fuel' and pc.mcc_category('3010') == 'travel'
    assert pc.mcc_category('7011') == 'hotel' and pc.mcc_category('4121') == 'taxi' and pc.mcc_category('5411') == 'food' and pc.mcc_category('9999') == 'other' and pc.mcc_category('') == 'other'


def test_admin_sees_every_card_and_can_block_and_set_rules():
    c, db, state = make()
    c.post('/api/v2/card/recharge', json={'amount': 1500, 'key': 'a'})
    assert c.get('/api/v2/admin/cards').status_code == 403
    state['user'] = {'sub': 'admin', 'role': 'admin'}
    r = c.get('/api/v2/admin/cards').json()
    assert r['totals']['cards'] == 1 and r['cards'][0]['balance'] == 1500 and r['cards'][0]['holder'] == 'POOJA SHETH'
    d = c.get('/api/v2/admin/cards/E1').json()
    assert d['employee']['employer_name'] == 'Acme' and d['txns'][0]['type'] == 'recharge'
    assert c.post('/api/v2/admin/cards/E1/status', json={'status': 'blocked', 'reason': 'Lost'}).json()['status'] == 'blocked'
    assert c.put('/api/v2/admin/card-config', json={'min_recharge': 1000, 'max_balance': 20000}).json()['config']['min_recharge'] == 1000
    state['user'] = {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1'}
    assert c.post('/api/v2/card/recharge', json={'amount': 1000}).status_code == 403  # blocked
    assert c.get('/api/v2/card').json()['rules']['min_recharge'] == 1000


def test_limits_are_set_by_admin_and_card_controls():
    c, db, state = make()
    # the card holder cannot change limits
    assert c.put('/api/v2/card/limits', json={'limits': {'food': 99999}}).status_code in (404, 405)
    assert c.post('/api/v2/card/freeze', json={'frozen': True}).status_code == 400  # activate first
    assert c.post('/api/v2/card/activate').json()['card']['status'] == 'active'
    c.post('/api/v2/card/recharge', json={'amount': 3000, 'key': 'a'})
    state['user'] = {'sub': 'admin', 'role': 'admin'}
    assert c.put('/api/v2/admin/cards/E1/limits', json={'per_txn_limit': 100, 'monthly_limit': 2000, 'budget': 9000}).status_code == 200
    assert c.put('/api/v2/admin/cards/E1/limits', json={'limits': {'food': -1}}).status_code == 400
    state['user'] = {'sub': 'u1', 'role': 'employee', 'employee_id': 'E1'}
    v = c.get('/api/v2/card').json()
    assert v['card']['per_txn_limit'] == 100 and v['card']['budget'] == 9000
    assert 'single payment' in c.post('/api/v2/card/pay', json={'category': 'food', 'merchant': 'A', 'amount': 150}).json()['detail']
    # physical card request, report lost, replacement
    assert c.post('/api/v2/card/request', json={'kind': 'physical'}).status_code == 200
    assert c.post('/api/v2/card/request', json={'kind': 'physical'}).status_code == 400  # already asked
    assert c.post('/api/v2/card/request', json={'kind': 'replacement'}).status_code == 400  # card is fine
    assert c.post('/api/v2/card/report-lost').json()['card']['status'] == 'lost'
    assert c.post('/api/v2/card/freeze', json={'frozen': False}).status_code == 403
    r = c.post('/api/v2/card/request', json={'kind': 'replacement'}).json()
    rid = r['card']['requests'][-1]['id']
    assert c.post('/api/v2/card/unload', json={'amount': 1000, 'key': 'u'}).json()['balance'] == 2000  # money is safe
    state['user'] = {'sub': 'admin', 'role': 'admin'}
    a = c.get('/api/v2/admin/cards').json()
    assert a['totals']['blocked'] == 1 and a['totals']['requests'] == 2
    assert c.post(f'/api/v2/admin/cards/E1/requests/{rid}', json={'status': 'dispatched'}).json()['request']['status'] == 'dispatched'
    assert c.put('/api/v2/admin/card-config', json={'limits': {'fuel': 1234}, 'per_txn_limit': 5000}).json()['config']['limits']['fuel'] == 1234


def test_app_version_endpoint_and_admin_change():
    import app_release as ar
    db = {}
    state = {'user': {'sub': 'a', 'role': 'admin'}}

    def require_admin():
        if state['user'].get('role') != 'admin':
            raise HTTPException(status_code=403, detail='admin only')
        return state['user']
    srv = types.SimpleNamespace(require_admin=require_admin, now_iso=lambda: 'now',
                                get_fallback_record=lambda t, i: db.get((t, i)),
                                save_fallback_record=lambda t, r: db.__setitem__((t, r['id']), dict(r)))
    app = FastAPI()
    app.include_router(ar.build_release_router(srv), prefix='/api')
    c = TestClient(app)
    r = c.get('/api/app/version').json()
    assert r['latest_version'] and r['min_version'] and r['android_url'].startswith('https://')
    assert c.put('/api/v2/admin/app-version', json={'min_version': '2.0.0'}).status_code == 400  # newer than latest
    assert c.put('/api/v2/admin/app-version', json={'latest_version': '1.0.5', 'min_version': '1.0.4'}).status_code == 200
    assert c.get('/api/app/version').json()['min_version'] == '1.0.4'
    assert ar.vtuple('1.0.10') > ar.vtuple('1.0.9') and ar.vtuple('1.1') == ar.vtuple('1.1.0')
    state['user'] = {'role': 'employee'}
    assert c.put('/api/v2/admin/app-version', json={'latest_version': '9.9.9'}).status_code == 403

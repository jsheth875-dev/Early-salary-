/* Profile hub (Claude) <-> Advance Money backend.
 * Real data: GET /api/employee/{eid}, /api/kyc/{eid}, /api/v2/activity/{eid}, /api/notifications,
 * /api/v2/support/tickets, /api/early-salary/history/{eid}. Actions: POST /api/kyc/{eid}/verify-bank,
 * POST /api/v2/support/tickets (also emailed to the support inbox by the server), PATCH /api/notifications/{id}/read,
 * POST /api/early-salary/{id}/cancel (only while the server status is "pending").
 * Adds "Early Salary history" (Claude markup) with status filters and cancel. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var eid = function () { return AM.eid(); };
  var loadedAt = 0, ES = [];
  var safe = function (p, f) { return p.then(function (r) { return r; }, function () { return f; }); };
  var tsOf = function (v) { var d = X.dt(v); return d ? d.getTime() : Date.now(); };
  var stOf = function (s) {
    s = String(s || '').toLowerCase();
    if (/^(success|successful|completed|disbursed|paid|approved|credited|resolved|closed)$/.test(s)) return 'success';
    if (/fail|rejected|declined/.test(s)) return 'failed';
    if (/revers|refund/.test(s)) return 'reversed';
    return 'pending';
  };
  var catOfKind = { early_salary: 'esal', bill: 'bill', recharge: 'recharge', credit_card: 'cc', insurance: 'ins', goal: 'goal', expense: 'exp', withdrawal: 'app', voucher: 'app' };
  var ncat = { early_salary: 'advance', payments: 'bill', insurance_management: 'ins', documents: 'doc', offers: 'promo', authentication: 'security', profile: 'service', system: 'service', credit_score: 'advance', loans: 'repay', wallet: 'bill' };

  function esLabel(r) {
    var s = String(r.status || '').toLowerCase(), t = String(r.transfer_status || '').toLowerCase(), p = String(r.repayment_status || '').toLowerCase();
    if (s === 'cancelled') return ['cancelled', 'Cancelled', ''];
    if (s === 'rejected') return ['rejected', 'Rejected', 'bad'];
    if (s === 'pending') return ['pending', 'Pending approval', 'warn'];
    if (r.repaid || p === 'paid') return ['repaid', 'Repaid', 'ok'];
    if (p === 'overdue') return ['disbursed', 'Repayment overdue', 'bad'];
    if (s === 'disbursed' || t === 'completed') return ['disbursed', 'Disbursed · repaying', 'ok'];
    if (s === 'approved') return ['approved', 'Approved · sending to bank', 'warn'];
    return [s || 'unknown', s ? s.replace(/_/g, ' ') : 'Status unavailable', ''];
  }

  function fill(r) {
    var u = AM.user(), emp = (r[0] && (r[0].employee || r[0])) || {}, kd = r[1] || {}, k = kd.kyc || {};
    var acts = (r[2] && (r[2].items || r[2].activity)) || [], notes = (r[3] && r[3].notifications) || [], tks = (r[4] && r[4].tickets) || [];
    ES = ((r[5] && (r[5].history || r[5].requests)) || []).slice().sort(function (a, b) { return tsOf(b.request_date || b.created_at) - tsOf(a.request_date || a.created_at); });
    S.profile = {
      name: emp.name || u.name || '', mobile: String(u.mobile || emp.mobile || '').replace(/\D/g, '').slice(-10), email: u.email || emp.email || '',
      cid: emp.employee_code || emp.employee_id || u.employee_id || '', since: emp.joining_date || emp.date_of_joining || emp.created_at || u.created_at || null,
      dob: k.dob || emp.dob || '', addr: emp.address || k.address || '', perm: emp.permanent_address || '', occ: 'Salaried professional', emp: 'Salaried',
      employer: u.company_name || emp.company_name || emp.employer_name || '', desig: emp.designation || u.designation || '', income: X.num(emp.monthly_salary || kd.salary_on_record), photo: S.profile && S.profile.photo || null,
    };
    var at = function (v) { return v ? tsOf(v) : Date.now(); };
    var st = function (ok, started) { return ok ? 'verified' : started ? 'pending' : 'notstarted'; };
    S.kyc = {
      mobile: { st: S.profile.mobile ? 'verified' : 'notstarted', at: Date.now(), src: 'backend', note: S.profile.mobile ? 'Verified by OTP at sign-in' : '' },
      email: { st: S.profile.email ? 'info' : 'notstarted', at: null, src: 'backend', note: S.profile.email ? 'Email on record' : '' },
      pan: { st: st(k.pan_verified), at: at(k.pan_verified_at), src: 'backend', note: k.pan_number ? 'PAN ' + String(k.pan_number).slice(0, 2) + '•••••' + String(k.pan_number).slice(-3) : '' },
      aadhaar: { st: st(k.aadhaar_verified, k.pan_verified), at: at(k.aadhaar_verified_at), src: 'backend', note: k.aadhaar_masked ? 'Aadhaar ' + k.aadhaar_masked : 'Through DigiLocker' },
      bank: { st: st(k.bank_verified, !!k.bank_account_number), at: at(k.bank_verified_at), src: 'backend', note: k.bank_account_masked || '' },
      employment: { st: (u.employer_id || emp.employer_id) ? 'verified' : 'info', at: Date.now(), src: 'backend', note: (u.employer_id || emp.employer_id) ? 'Confirmed by your employer' : 'Not linked to an employer' },
      salary: { st: X.num(emp.monthly_salary || kd.salary_on_record) > 0 ? 'verified' : 'notstarted', at: Date.now(), src: 'backend', note: '' },
      address: { st: 'notstarted', at: null, src: 'backend', note: '' },
    };
    S.banks = (k.bank_account_number || k.bank_account_masked) ? [{ id: 'b1', bank: k.bank_name || 'Bank account', holder: k.bank_holder_name || S.profile.name, acct: String(k.bank_account_number || k.bank_account_masked || '').replace(/\D/g, '') || '0000', ifsc: k.bank_ifsc || '', st: k.bank_verified ? 'verified' : 'pending', primary: true, adv: true }] : [];
    S.txns = acts.map(function (a, i) {
      var cat = catOfKind[a.kind] || 'app', state = stOf(a.status);
      var t = { id: 'a' + (a.id || i), raw: a, kind: 'money', cat: cat, title: a.title || 'Transaction', amt: X.num(a.amount), dir: a.direction === 'in' ? 'in' : 'out', st: state, method: a.method || '-', at: tsOf(a.date), ref: a.reference || a.id || '', partner: a.provider_ref || '', charges: X.num(a.fee), receipt: state === 'success' };
      AM.receipts[t.id] = function () { return { title: t.title, ref: t.ref, date: new Date(t.at).toLocaleString('en-IN'), status: a.status || state, amount: t.amt, rows: [['Category', (catOf(cat) || [])[1] || cat], ['Direction', t.dir === 'in' ? 'Money in' : 'Money out'], ['Method', t.method]] }; };
      return t;
    });
    S.notifs = notes.map(function (n) { return { id: 'n' + n.log_id, logId: n.log_id, cat: ncat[n.category] || 'service', title: n.title || '', body: n.body || '', at: tsOf(n.sent_at || n.created_at), route: null, read: String(n.log_status) === 'read' }; });
    S.tickets = tks.map(function (t) {
      var msgs = t.messages || [], first = msgs[0] || {};
      var stl = { open: 'Submitted', in_progress: 'In progress', waiting: 'Waiting for you', resolved: 'Resolved', closed: 'Closed' }[t.status] || String(t.status || 'Submitted');
      return { ref: t.number || t.id, id: t.id, cat: t.category || 'General', txn: t.related_ref || '', txnTitle: t.related_ref || '', text: first.text || t.subject || '', files: [], st: t.status, at: tsOf(t.created_at),
        events: [{ st: 'Submitted', at: tsOf(t.created_at), by: 'You' }].concat(stl !== 'Submitted' ? [{ st: stl, at: tsOf(t.updated_at), by: 'Support' }] : []),
        replies: msgs.filter(function (m) { return m.from === 'support'; }).map(function (m) { return { by: 'Advance Money support', at: tsOf(m.at), text: m.text }; }) };
    });
    S.consents = []; S.ledger = []; S.requests = []; S.devices = S.devices && S.devices.length ? S.devices.slice(0, 1) : []; S.logins = [];
    S.ref = { code: 'AM' + String(S.profile.cid || '').slice(-6), on: false, hist: [] };
  }

  X.api.push(function (API) {
    API.load = function () {
      if (Date.now() - loadedAt < 20000) return Promise.resolve(true);
      return Promise.all([
        safe(AM.get('/api/employee/' + eid()), {}), safe(AM.get('/api/kyc/' + eid()), {}), safe(AM.get('/api/v2/activity/' + eid()), {}),
        safe(AM.get('/api/notifications?page=1&page_size=50'), {}), safe(AM.get('/api/v2/support/tickets'), {}), safe(AM.get('/api/early-salary/history/' + eid()), {}),
      ]).then(function (r) { fill(r); loadedAt = Date.now(); return true; });
    };
    API.status = function (id) {
      loadedAt = 0;
      return API.load().then(function () { var t = S.txns.filter(function (x) { return x.id === id; })[0]; return { id: id, st: t ? t.st : 'pending', checkedAt: Date.now() }; });
    };
    API.verifyBank = function (b) {
      return AM.post('/api/kyc/' + eid() + '/verify-bank', { bank_account_number: b.acct, bank_ifsc: b.ifsc, consent: true }).then(function (r) {
        loadedAt = 0; var k = (r && r.kyc) || {};
        return k.bank_verified ? { st: 'verified' } : { st: 'failed', reason: (r && r.message) || 'The bank could not confirm this account.' };
      }, function (e) { return { st: 'failed', reason: AM.errText(e, 'The bank could not confirm this account.') }; });
    };
    API.ticket = function (t) {
      return AM.post('/api/v2/support/tickets', { subject: (t.cat || 'Support') + (t.txnTitle ? ': ' + t.txnTitle : ''), category: t.cat || 'general', description: t.text, related_ref: t.txn || '' }).then(function (r) {
        var k = r.ticket || {}; loadedAt = 0;
        return { ref: k.number || k.id, id: k.id, cat: t.cat, txn: t.txn, txnTitle: t.txnTitle, text: t.text, files: t.files || [], st: 'open', at: Date.now(), events: [{ st: 'Submitted', at: Date.now(), by: 'You' }], replies: [] };
      });
    };
    API.kycConfirm = function () {
      try { window.parent.__shell.go('#/early-salary/verify'); } catch (e) {}
      return Promise.resolve(true);
    };
  });

  X.after.push(function (W) {
    // Security: the app PIN, biometric and app lock are the shell's (am/lock.js), kept per account on this device,
    // so the PIN created at first sign-in works here, on the lock screen and in the Lockers.
    var LK = AM.lock;
    if (LK && LK.supported) {
      try {
        Object.defineProperty(S, 'pin', { configurable: true, get: function () { return LK.hasPin() ? LK.data().pin : null; }, set: function (v) { LK.save({ pin: v ? Object.assign({ len: LK.LEN }, v) : null }); } });
        // one 4-digit PIN everywhere (the phone app's mPIN length): this module's PIN prompts use the app keypad
        W.PINOK = function (p) { return new RegExp('^\\d{' + LK.LEN + '}$').test(p) && !LK.weak(p); };
        W.setPin = function (p) { return LK.setPin(p); };
        W.checkPin = function (p) { return LK.check(p).then(function (ok) { if (ok) return true; throw { code: 'wrong', left: LK.left() }; }, function () { throw { code: 'locked', secs: 0 }; }); };
        W.reauth = function (reason) { return LK.verify(reason).then(function () { S.reauth = Date.now(); return true; }); };
        W.lockScreen = function () { LK.lockNow(); };
        var bio = { avail: null };
        Object.defineProperty(bio, 'on', { enumerable: true, get: function () { return !!LK.data().bio.on; }, set: function (v) { var b = LK.data().bio; b.on = !!v; LK.save({ bio: b }); } });
        Object.defineProperty(bio, 'cred', { enumerable: true, get: function () { return LK.data().bio.cred || null; }, set: function (v) { var b = LK.data().bio; b.cred = v || null; LK.save({ bio: b }); } });
        S.bio = bio;
        var lk = { locked: false };
        Object.defineProperty(lk, 'on', { enumerable: true, get: function () { return !!S.pin && LK.data().lock.on !== false; }, set: function (v) { var l = LK.data().lock; l.on = !!v; LK.save({ lock: l }); } });
        Object.defineProperty(lk, 'min', { enumerable: true, get: function () { return Number(LK.data().lock.min) || 2; }, set: function (v) { var l = LK.data().lock; l.min = Number(v) || 2; LK.save({ lock: l }); } });
        Object.defineProperty(lk, 'last', { enumerable: true, get: function () { return Date.now(); }, set: function () {} }); // the shell's lock screen does the locking
        S.lock = lk;
      } catch (e) { console.error('[AM profile lock]', e); }
    }
    CFG.company = 'Advance Money';
    CFG.sampleNote = '';
    // every module of the app reachable from All services (vehicle portal, vouchers, group health, claims)
    [['expense', 'Expense Management'], ['vehicle', 'My vehicles'], ['vouchers', 'Vouchers'], ['group-health', 'Group health'], ['conveyance', 'Conveyance claims'], ['approvals', 'Approvals']].forEach(function (x) {
      if (!CFG.services.some(function (s) { return s[0] === x[0]; })) CFG.services.splice(CFG.services.length - 4, 0, x);
    });
    if (!CFG.cats.some(function (c) { return c[0] === 'exp'; })) CFG.cats.push(['exp', 'Expense claim', 'var(--copper)']);
    // real data replaces the preview seed (never show sample customers to a real account)
    S.profile = { name: AM.user().name || '', mobile: '', email: '', cid: '', since: null, income: 0 }; S.txns = []; S.notifs = []; S.tickets = []; S.banks = [];
    CFG.kycItems.forEach(function (x) { S.kyc[x[0]] = { st: 'notstarted', at: null, src: 'backend', note: '' }; });
    try { tabOf.eshist = 'profile'; tabOf.esitem = 'profile'; } catch (e) {}

    // menu: Early Salary history in Profile
    var baseRow = W.row;
    W.row = function (g, t, s, r) {
      var h = baseRow(g, t, s, r);
      if (g === 'personal') h = baseRow('eshist', 'Early Salary history', ES.length ? ES.length + ' request' + (ES.length === 1 ? '' : 's') + ' · status, repayments, cancel' : 'Requests, status and repayments') + baseRow('amvehicles', 'My vehicles', 'RC, insurance and PUC of your vehicles') + h;
      if (g === 'services') h = h + baseRow('amlogout', 'Log out', 'Sign out of Advance Money on this device') + baseRow('amdelete', 'Delete account', 'Permanently delete your account and KYC');
      return h;
    };

    // KYC: re-verify any time (DELETE /api/kyc/{eid} keeps the PAN locked to this account; PAN, Aadhaar and
    // selfie are verified again, then the eligibility check). Confirmed with the app PIN.
    var baseKyc = V.kyc, baseKycAfter = V.kyc.after;
    V.kyc = function () {
      var all = CFG.kycItems.every(function (x) { return S.kyc[x[0]] && S.kyc[x[0]].st === 'verified'; });
      return baseKyc() + '<div class="card sec"><h3>' + (all ? 'Re-verify your KYC' : 'Complete your KYC') + '</h3><p class="sub" style="margin-top:4px">' +
        (all ? 'Changed your Aadhaar photo or want a fresh check? Verify PAN, Aadhaar (DigiLocker) and selfie again. Your PAN stays linked to this account. Eligibility is checked again after KYC.' : 'Verify your PAN, Aadhaar (DigiLocker) and selfie to use Early Salary.') +
        '</p><button class="btn' + (all ? ' ghost' : '') + '" id="rkv" style="margin-top:12px;width:100%">' + (all ? 'Re-verify KYC' : 'Continue KYC') + '</button><div id="rkm"></div></div><div style="height:90px"></div>';
    };
    V.kyc.after = function (root) {
      if (baseKycAfter) baseKycAfter(root);
      var b = $('#rkv', root); if (!b) return;
      b.onclick = function () {
        var all = CFG.kycItems.every(function (x) { return S.kyc[x[0]] && S.kyc[x[0]].st === 'verified'; });
        if (!all) { API.kycConfirm(); return; }
        (AM.lock ? AM.lock.verify('Re-verify your KYC') : Promise.resolve(true)).then(function () {
          b.disabled = true; b.textContent = 'Starting…';
          return AM.del('/api/kyc/' + eid()).then(function () { loadedAt = 0; AM.bust && AM.bust(); API.kycConfirm(); });
        }).then(null, function (e) {
          b.disabled = false; b.textContent = 'Re-verify KYC';
          if (e && e.code === 'cancel') return;
          $('#rkm', root).innerHTML = '<div class="ban red" role="alert" style="margin-top:12px">' + esc(AM.errText(e, 'Could not start re-verification. Please try again.')) + '</div>';
        });
      };
    };

    // My vehicles: the existing vehicle portal (RC lookup, insurance, PUC)
    V.amvehicles = function () { return bar('My vehicles') + mini('Opening your vehicles', 'Your saved vehicles, RC, insurance and PUC.', ''); };
    V.amvehicles.after = function () { AM.post2host({ type: 'am:route', path: '/my-vehicle' }); setTimeout(function () { try { back(); } catch (e) {} }, 400); };

    // Log out
    V.amlogout = function () {
      return bar('Log out') + mini('Log out of Advance Money?', 'You will need your mobile number and OTP to sign in again.', '<div style="display:grid;gap:10px;margin-top:18px;width:100%;max-width:340px"><button class="btn" id="lo1">Log out</button><button class="btn ghost" id="lo0">Cancel</button></div>');
    };
    V.amlogout.after = function (root) {
      $('#lo0', root).onclick = function () { back(); };
      $('#lo1', root).onclick = function () { this.disabled = true; this.textContent = 'Logging out…'; S.auth = false; try { S.lock.locked = false; } catch (e) {} emit('auth:logout'); stack = []; go('signedout'); };
    };

    // Delete account: DELETE /api/me/account (the server refuses while an advance is in progress or unpaid)
    V.amdelete = function () {
      return bar('Delete account') + '<div class="card"><h3>This cannot be undone</h3><p class="sub" style="margin-top:6px">Your Advance Money account, KYC, photos, bank details and eligibility will be permanently deleted. It is not possible while an Early Salary advance is in progress or not repaid.</p>' +
        '<div class="fld" style="margin-top:14px"><label for="dx">Type DELETE to confirm</label><input id="dx" autocomplete="off" aria-label="Type DELETE"></div><div id="dm"></div>' +
        '<div style="display:grid;gap:10px;margin-top:14px"><button class="btn" id="dy" disabled>Delete my account</button><button class="btn ghost" id="dn">Cancel</button></div></div><div style="height:90px"></div>';
    };
    V.amdelete.after = function (root) {
      var x = $('#dx', root), y = $('#dy', root);
      x.oninput = function () { y.disabled = x.value.trim() !== 'DELETE'; };
      $('#dn', root).onclick = function () { back(); };
      y.onclick = function () {
        y.disabled = true; y.textContent = 'Deleting…';
        AM.del('/api/me/account').then(function () {
          try { localStorage.removeItem('arham.acct'); } catch (e) {}
          S.auth = false; emit('auth:logout'); stack = []; go('signedout');
        }, function (e) {
          y.disabled = false; y.textContent = 'Delete my account';
          $('#dm', root).innerHTML = '<div class="ban red" role="alert" style="margin-top:12px"><b>Not deleted.</b> ' + esc(AM.errText(e, 'Please try again.')) + '</div>';
        });
      };
    };
    try { tabOf.amvehicles = 'profile'; tabOf.amlogout = 'profile'; tabOf.amdelete = 'profile'; } catch (e) {}

    // notifications: mark read on the server too
    var mark = function () { S.notifs.forEach(function (n) { if (n.read && n.logId && !n._synced) { n._synced = true; AM.patch('/api/notifications/' + n.logId + '/read').catch(function () {}); } }); };
    setInterval(mark, 4000);

    // receipts: Advance Money stamped document
    var baseTxn = V.txn.after;
    V.txn.after = function (root, p) {
      baseTxn(root, p);
      var t = S.txns.filter(function (x) { return x.id === p.id; })[0]; if (!t) return;
      ['#dr', '#sr'].forEach(function (id) { var b = $(id, root); if (b) b.onclick = function () { if (AM.receipts[t.id]) AM.receipt(AM.receipts[t.id]()); }; });
    };

    /* ---------- Early Salary history (Claude markup and classes) ---------- */
    var F = { f: 'all' };
    V.eshist = function () {
      return bar('Early Salary history') + '<div id="eh">' + skCards(2) + '</div>';
    };
    V.eshist.after = function (root) {
      var box = $('#eh', root);
      function draw() {
        var groups = [['all', 'All']], have = {};
        ES.forEach(function (r) { have[esLabel(r)[0]] = 1; });
        [['pending', 'Pending'], ['approved', 'Approved'], ['disbursed', 'Disbursed'], ['repaid', 'Repaid'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled']].forEach(function (g) { if (have[g[0]]) groups.push(g); });
        var list = ES.filter(function (r) { return F.f === 'all' || esLabel(r)[0] === F.f; });
        var outstanding = ES.filter(function (r) { var k = esLabel(r)[0]; return k === 'disbursed'; }).reduce(function (a, r) { return a + X.num(r.next_due_amount || r.repayment_total_amount || r.total_repayment_amount); }, 0);
        box.innerHTML = '<div class="phsum"><div><small>Requests</small><b>' + ES.length + '</b><i>all time</i></div><div><small>To repay</small><b>' + mon(outstanding) + '</b><i>from salary</i></div></div>' +
          (groups.length > 1 ? '<div class="phfl2" role="tablist">' + groups.map(function (g) { return '<button class="btn ' + (F.f === g[0] ? '' : 'ghost ') + 'sm" data-f="' + g[0] + '" style="width:auto;padding:0 14px" role="tab" aria-selected="' + (F.f === g[0]) + '">' + g[1] + '</button>'; }).join('') + '</div>' : '') +
          '<div class="phlist">' + (list.length ? list.map(function (r, i) {
            var l = esLabel(r);
            return '<button class="phtx" data-id="' + esc(r.id) + '" style="--c:var(--radiant);animation-delay:' + Math.min(i, 10) * .04 + 's">' + catIcon('esal', 'var(--radiant)') + '<span class="m"><b>' + mon(X.num(r.advance_amount)) + ' advance</b><small>Applied ' + dd(tsOf(r.request_date || r.created_at)) + '</small></span><span class="r"><span class="pill ' + l[2] + '">' + esc(l[1]) + '</span></span></button>';
          }).join('') : mini(ES.length ? 'Nothing here' : 'No Early Salary requests yet', ES.length ? 'Try another filter.' : 'Every request you make, with its status and repayments, appears here.', ES.length ? '' : '<button class="btn" id="ap" style="margin-top:14px;width:auto;padding:0 24px">Access Salary</button>')) + '</div><div style="height:90px"></div>';
        box.querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { F.f = b.dataset.f; draw(); }; });
        box.querySelectorAll('.phtx').forEach(function (b) { b.onclick = function () { go('esitem', { id: b.dataset.id }); }; });
        var ap = $('#ap', box); if (ap) ap.onclick = function () { emit('nav:go', { id: 'early-salary' }); };
      }
      loadedAt = 0; API.load().then(draw, function () { box.innerHTML = netView(); $('#rt', root).onclick = function () { V.eshist.after(root); }; });
    };
    V.esitem = function (p) {
      var r = ES.filter(function (x) { return String(x.id) === String(p.id); })[0];
      if (!r) return bar('Early Salary request') + mini('Request not found', 'It may have been removed.', '');
      var l = esLabel(r), can = String(r.status || '').toLowerCase() === 'pending';
      var rows2 = function (k, v) { return '<div class="row"><span>' + k + '</span><b style="text-align:right;max-width:60%">' + v + '</b></div>'; };
      return bar('Early Salary request') + '<div class="phtd" style="--c:var(--radiant)">' + catIcon('esal', 'var(--radiant)') + '<h2>' + mon(X.num(r.advance_amount)) + ' advance</h2><span class="pill ' + l[2] + '">' + esc(l[1]) + '</span></div>' +
        '<div class="card sec">' + rows2('Applied on', dt(tsOf(r.request_date || r.created_at))) + rows2('Requested', mon(X.num(r.advance_amount))) +
        (X.num(r.disbursed_amount) ? rows2('Net disbursal', mon(X.num(r.disbursed_amount))) : '') + rows2('Fees', mon(X.num(r.platform_fee) + X.num(r.processing_fee))) +
        (X.num(r.interest_amount) ? rows2('Interest', mon(X.num(r.interest_amount))) : '') + rows2('Total repayment', mon(X.num(r.repayment_total_amount || r.total_repayment_amount))) +
        rows2('Instalments', (r.repayment_months || 1) + ' × ' + mon(X.num(r.installment_amount || r.repayment_total_amount))) +
        (r.next_due_date ? rows2('Next due', dd(tsOf(r.next_due_date)) + (r.next_due_amount ? ' · ' + mon(X.num(r.next_due_amount)) : '')) : '') +
        (r.repayment_end_date ? rows2('Repay by', dd(tsOf(r.repayment_end_date))) : '') + rows2('Transfer', esc(String(r.transfer_status || '-').replace(/_/g, ' '))) + rows2('Reference', esc(r.id)) + '</div>' +
        (r.rejection_reason || r.remarks ? '<div class="ban red"><b>Note.</b> ' + esc(r.rejection_reason || r.remarks) + '</div>' : '') +
        (can ? '<div class="ban"><b>Pending approval.</b> You can cancel this request until your employer approves it.</div>' : '') +
        '<div class="ab">' + (can ? '<button class="btn ghost" id="cx">Cancel request</button>' : '') + '<button class="btn ghost" id="rc">Receipt</button></div><div class="ab"><button class="btn ghost" id="sp">Contact Support</button></div><div id="msg"></div><div style="height:90px"></div>';
    };
    V.esitem.after = function (root, p) {
      var r = ES.filter(function (x) { return String(x.id) === String(p.id); })[0]; if (!r) return;
      var rc = $('#rc', root); if (rc) rc.onclick = function () { AM.receipt({ title: 'Early Salary request', ref: r.id, date: new Date(tsOf(r.request_date || r.created_at)).toLocaleString('en-IN'), status: esLabel(r)[1], amount: X.num(r.advance_amount), rows: [['Net disbursal', mon(X.num(r.disbursed_amount))], ['Fees', mon(X.num(r.platform_fee) + X.num(r.processing_fee))], ['Total repayment', mon(X.num(r.repayment_total_amount || r.total_repayment_amount))], ['Repay by', r.repayment_end_date || '-']] }); };
      var sp = $('#sp', root); if (sp) sp.onclick = function () { S.ticketDraft = { cat: 'Early Salary', txn: '', text: '', files: [] }; go('ticketnew'); };
      var cx = $('#cx', root);
      if (cx) cx.onclick = function () {
        sheet('<h2>Cancel this request?</h2><p class="sub">Your request of ' + mon(X.num(r.advance_amount)) + ' will be withdrawn. Nothing will be paid out.</p><button class="btn" id="y">Yes, cancel request</button><button class="btn ghost" id="n" style="margin-top:8px">Keep request</button>', function (sh, c) {
          sh.querySelector('#n').onclick = c;
          sh.querySelector('#y').onclick = function () {
            var b = this; b.disabled = true; b.textContent = 'Cancelling…';
            AM.post('/api/early-salary/' + encodeURIComponent(r.id) + '/cancel').then(function (res) {
              c(); loadedAt = 0; AM.bust();
              API.load().then(function () { toast((res && res.message) || 'Your request has been cancelled'); render(true); });
            }, function (e) {
              c(); $('#msg', root).innerHTML = '<div class="ban red" role="alert"><b>Not cancelled.</b> ' + esc(AM.errText(e, 'Please try again.')) + '</div>';
              loadedAt = 0; API.load().then(function () { render(true); });
            });
          };
        });
      };
    };
  });
})();

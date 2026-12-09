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
    S.kycRaw = k;
    if (r[6] && r[6].items) { var ph = r[6].items.filter(function (x) { return x._key === 'photo'; })[0]; S.profile.photo = ph && ph.img ? ph.img : null; }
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
        safe(AM.get('/api/v2/docs/profile'), null),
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

  /* Help topics: each topic opens its own list of answers (it used to show one line and a Raise a ticket button, so
     every topic looked like it only led to raising a ticket). Answers describe how this app works. */
  X.after.push(function (W) {
    if (!W.CFG || !W.V) return;
    var T = { esal: 'Early Salary', bills: 'Bill payments', ins: 'Insurance', doc: 'Document Locker', card: 'Credit card application', tech: 'Technical support' };
    W.CFG.faqs = [
      ['esal', 'How much can I take?', 'Home and Early Salary show the amount available to you now. It depends on your salary, the days you have worked this month and any advance you have not repaid yet.'],
      ['esal', 'What do I need before my first advance?', 'Complete your KYC (PAN, Aadhaar and a selfie) and add the bank account your salary is paid into. Early Salary tells you which step is still pending.'],
      ['esal', 'What does it cost?', 'The fee, GST and the total you repay are shown on the quote before you confirm, together with the Key Facts Statement. Nothing is charged before you confirm.'],
      ['esal', 'When and how is it repaid?', 'The advance is repaid from your next salary on the date shown in the quote. Profile, Activity lists each advance and its repayment.'],
      ['esal', 'Why is my request still pending?', 'The lender reviews each request. You get a notification when it is approved and paid to your bank account. If it is pending for more than one working day, raise a ticket.'],
      ['bills', 'Which bills can I pay?', 'Pay lists every bill type. A bill marked Unavailable cannot be paid in the app yet.'],
      ['bills', 'A bill payment is pending. What should I do?', 'Open the payment in Profile, Activity to see its latest status. Most payments update within a few minutes. If it stays pending, raise a ticket and choose Bill payment.'],
      ['bills', 'Money left my account but the bill shows unpaid.', 'Raise a ticket and choose Refund or reversal, with the payment date and amount. Failed payments are reversed by the bank or provider.'],
      ['ins', 'Where do I see my policies?', 'Locker, Insurance shows the policies you have added. Premium reminders appear in Alerts.'],
      ['ins', 'How do I add a policy?', 'Open Locker, then Insurance, and add the policy details or upload the policy document.'],
      ['ins', 'Who settles my claim?', 'Claims are settled by your insurer. Use the insurer contact on the policy, or raise a ticket if you need help finding it.'],
      ['doc', 'Who can see my documents?', 'Only you. Your Locker opens with your PIN or fingerprint, and a document is shared only when you share it yourself.'],
      ['doc', 'Which files can I upload?', 'PDF, JPG and PNG files. Large phone photos are made smaller automatically before they are saved.'],
      ['doc', 'Why does the Locker ask for my PIN?', 'The Locker holds your identity documents, so it asks for your PIN or fingerprint each time it is opened while locked.'],
      ['card', 'Is my card application approved?', 'Only the issuing bank can approve it. Pay, HDFC Bank PIXEL shows the status the bank reports.'],
      ['card', 'How long does the bank take?', 'The bank decides the timeline. You get a notification when the status changes.'],
      ['tech', 'I forgot my PIN.', 'On the lock screen tap Forgot mPIN? Log in with OTP, sign in with the OTP sent to your mobile, then set a new PIN.'],
      ['tech', 'The app asked me to sign in again.', 'After 5 wrong PINs, or when your sign-in expires, the app signs you out. Sign in with the OTP sent to your mobile number.'],
      ['tech', 'The app is slow or a screen does not open.', 'Check your internet connection, then close the app fully and open it again. If it still happens, raise a ticket and tell us which screen and what you tapped.'],
      ['tech', 'I did not get the OTP.', 'Wait for the timer to end and tap Resend code. Check that the mobile number is correct and that the phone has signal.'],
    ];
    W.V.faq = function (p) {
      var L = W.CFG.faqs.filter(function (f) { return f[0] === p.t; });
      return W.bar(T[p.t] || 'Help') + '<p class="sub" style="margin:2px 0 12px">Tap a question to see the answer.</p>' + L.map(W.faqItem).join('') +
        '<p class="note" style="margin-top:16px">Still need help?</p><div class="ab"><button class="btn" id="nt">Raise a ticket</button></div>';
    };
    W.V.faq.after = function (root) {
      W.wireFaq(root);
      var first = root.querySelector('.phfq .q'); if (first) first.click();
      root.querySelector('#nt').onclick = function () { W.go('ticketnew'); };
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

    // KYC: re-verify a single step next to it (Aadhaar through DigiLocker, the selfie with a new or different photo,
    // another bank account). The server clears only that step; the KYC flow then asks only for it. PIN first.
    var kycWithRe = V.kyc, kycWithReAfter = V.kyc.after;
    var RE = { aadhaar: ['aadhaar', 'Verify again', 'Verify Aadhaar again through DigiLocker? Your selfie is taken again too, because it is matched with the Aadhaar photo.'],
      selfie: ['selfie', 'Retake', 'Take a new selfie or choose a different photo? It is matched with your Aadhaar photo again.'],
      bank: ['bank', 'Change', 'Use a different bank account? The new account must be in your name (as on your PAN).'] };
    function rowEnd(h, label) {
      var i = h.indexOf('<b>' + label + '</b>'); if (i < 0) return -1;
      var n = h.indexOf('<div class="phk">', i), c = h.indexOf('</div><div class="card sec">', i);
      var stop = n > -1 && (c < 0 || n < c) ? n : c; if (stop < 0) return -1;
      return h.lastIndexOf('</div>', stop - 1) === stop - 6 ? stop - 6 : h.lastIndexOf('</div>', stop);
    }
    V.kyc = function () {
      var h = kycWithRe(), k = S.kycRaw || {};
      var btn = function (key) { return '<button class="btn ghost sm" data-rv="' + key + '" style="width:auto;padding:0 12px;margin-left:8px">' + RE[key][1] + '</button>'; };
      [['aadhaar', 'Aadhaar-based KYC'], ['bank', 'Bank account']].forEach(function (x) {
        if (!S.kyc[x[0]] || S.kyc[x[0]].st !== 'verified') return;
        var e = rowEnd(h, x[1]); if (e > -1) h = h.slice(0, e) + btn(x[0]) + h.slice(e);
      });
      if (k.aadhaar_verified) {
        var e2 = rowEnd(h, 'Aadhaar-based KYC');
        if (e2 > -1) {
          var ok = !!k.selfie_verified, row = '<div class="phk"><div><b>Selfie</b><small>' + (ok ? 'Matched with your Aadhaar photo' : 'Not taken yet') + '</small></div><span class="pill ' + (ok ? 'ok' : '') + '">' + (ok ? 'Verified' : 'Not started') + '</span>' + (ok ? btn('selfie') : '<button class="btn ghost sm" data-rk="1" style="width:auto;padding:0 12px;margin-left:8px">Start</button>') + '</div>';
          h = h.slice(0, e2 + 6) + row + h.slice(e2 + 6);
        }
      }
      return h;
    };
    V.kyc.after = function (root) {
      if (kycWithReAfter) kycWithReAfter(root);
      // opened directly (Settings, a link): load the real status first, never show "Not started" for verified steps
      if (!S.kycRaw) { API.load().then(function () { try { if (window.__ph.cur() === 'kyc') render(true); } catch (e) {} }); }
      root.querySelectorAll('[data-rk]').forEach(function (b) { b.onclick = function () { API.kycConfirm(); }; });
      root.querySelectorAll('[data-rv]').forEach(function (b) {
        b.onclick = function () {
          var r = RE[b.dataset.rv];
          if (!window.confirm(r[2])) return;
          (AM.lock ? AM.lock.verify('Verify your ' + (r[0] === 'bank' ? 'bank account' : r[0]) + ' again') : Promise.resolve(true)).then(function () {
            b.disabled = true; b.textContent = 'Starting…';
            return AM.del(r[0] === 'bank' ? '/api/kyc/' + eid() + '/bank' : '/api/kyc/' + eid() + '/photo/' + r[0]).then(function () { loadedAt = 0; AM.bust && AM.bust(); API.kycConfirm(); });
          }).then(null, function (e) {
            b.disabled = false; b.textContent = r[1];
            if (e && e.code === 'cancel') return;
            toast(AM.errText(e, 'Could not start. Nothing was changed.'));
          });
        };
      });
    };

    // Profile photo: saved to the account (small JPEG), with Change and Remove
    function shrinkPhoto(file) {
      return new Promise(function (res, rej) {
        var rd = new FileReader();
        rd.onload = function () {
          var im = new Image();
          im.onload = function () {
            var side = Math.min(im.width, im.height), c = document.createElement('canvas'); c.width = c.height = 320;
            var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 320, 320);
            g.drawImage(im, (im.width - side) / 2, (im.height - side) / 2, side, side, 0, 0, 320, 320);
            res(c.toDataURL('image/jpeg', 0.8));
          };
          im.onerror = function () { rej({ detail: 'This image could not be read. Use a PNG or JPG.' }); };
          im.src = rd.result;
        };
        rd.onerror = function () { rej({ detail: 'This image could not be read.' }); };
        rd.readAsDataURL(file);
      });
    }
    function patchPhoto(root) {
      var ph = root.querySelector('#ph'), pf = root.querySelector('#pf');
      if (!ph || !pf || ph.__am) return;
      ph.__am = 1;
      ph.textContent = S.profile.photo ? 'Change photo' : 'Add photo';
      if (S.profile.photo && !root.querySelector('#phx')) {
        var x = document.createElement('button'); x.className = 'btn ghost'; x.id = 'phx'; x.textContent = 'Remove photo';
        ph.parentNode.appendChild(x);
        x.onclick = function () {
          if (!window.confirm('Remove your profile photo?')) return;
          x.disabled = true;
          AM.del('/api/v2/docs/profile/photo').then(function () { S.profile.photo = null; toast('Photo removed'); render(true); }, function (e) { x.disabled = false; toast(AM.errText(e, 'Could not remove the photo.')); });
        };
      }
      pf.onchange = function () {
        var f = this.files[0]; this.value = '';
        if (!f) return;
        if (f.size > 8 * 1048576 || !/^image\/(png|jpeg|webp)$/.test(f.type)) { toast('Use a PNG or JPG under 8 MB'); return; }
        ph.disabled = true; ph.textContent = 'Saving…';
        shrinkPhoto(f).then(function (img) {
          return AM.put('/api/v2/docs/profile/photo', { data: { img: img, at: new Date().toISOString() } }).then(function () { S.profile.photo = img; toast('Profile photo saved'); render(true); });
        }).then(null, function (e) { ph.disabled = false; ph.textContent = S.profile.photo ? 'Change photo' : 'Add photo'; toast(AM.errText(e, 'Could not save the photo. Please try again.')); });
      };
    }
    var profAfter = V.profile.after;
    V.profile.after = function (root) {
      if (profAfter) profAfter.apply(this, arguments);
      patchPhoto(root);
      try { var mo = new MutationObserver(function () { patchPhoto(root); }); mo.observe(root, { childList: true, subtree: true }); setTimeout(function () { mo.disconnect(); }, 20000); } catch (e) {}
    };

    // Transaction receipt PDF with the Advance Money logo (download and share)
    var LOGOJ = null;
    try {
      var li = new Image();
      li.onload = function () {
        try {
          var c = document.createElement('canvas'); c.width = c.height = 160; var g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, 160, 160); g.drawImage(li, 0, 0, 160, 160);
          var b64 = c.toDataURL('image/jpeg', 0.92).split(',')[1], bin = atob(b64), u = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
          LOGOJ = u;
        } catch (e) {}
      };
      li.src = '/claude/am/logo.png';
    } catch (e) {}
    function pdfText(v) { return String(v == null ? '' : v).replace(/₹/g, 'Rs ').replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '').replace(/([()\\])/g, '\\$1'); }
    window.receiptPdf = function (t) {
      var fmtN = function (n) { return Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
      var catName = ''; try { var co = catOf(t.cat); catName = (co && (co.name || co.label || co[1])) || t.cat; } catch (e) { catName = t.cat; }
      catName = String(catName || 'Other'); catName = catName.charAt(0).toUpperCase() + catName.slice(1);
      var L = [['r', 'Status', 'Successful'], ['r', 'Category', catName], ['r', 'Description', t.title], ['r', 'Amount', 'Rs ' + fmtN(t.amt)], ['r', 'Charges', 'Rs ' + fmtN(t.charges || 0)],
        ['r', 'Direction', t.dir === 'in' ? 'Money received' : 'Money paid'], ['r', 'Payment method', t.method], ['r', 'Date and time', new Date(t.at).toLocaleString('en-IN')],
        ['r', 'Transaction reference', t.ref], ['r', 'Partner reference', t.partner || 'Not applicable']];
      var cs = [];
      if (LOGOJ) cs.push('q 44 0 0 44 44 756 cm /Im1 Do Q');
      cs.push('BT /F2 18 Tf ' + (LOGOJ ? 98 : 44) + ' 778 Td (Advance Money) Tj ET', 'BT /F1 9 Tf ' + (LOGOJ ? 98 : 44) + ' 764 Td (Official transaction receipt) Tj ET');
      cs.push('0.016 0.416 0.302 RG 1.5 w 44 742 m 551 742 l S');
      cs.push('BT /F2 15 Tf 44 712 Td (Transaction receipt) Tj ET', 'BT /F1 9.5 Tf 44 696 Td (Generated from the transaction record. Not a tax invoice.) Tj ET');
      cs.push('BT /F2 24 Tf 0.016 0.416 0.302 rg 44 660 Td (Rs ' + pdfText(fmtN(t.amt)) + ') Tj ET');
      var y = 626;
      L.forEach(function (l) { cs.push('0 g BT /F1 10 Tf 44 ' + y + ' Td (' + pdfText(l[1]) + ') Tj ET BT /F2 10 Tf 230 ' + y + ' Td (' + pdfText(l[2]) + ') Tj ET'); cs.push('0.9 G 0.5 w 44 ' + (y - 6) + ' m 551 ' + (y - 6) + ' l S'); y -= 22; });
      cs.push('0.4 g BT /F1 8.5 Tf 44 ' + (y - 16) + ' Td (Computer-generated receipt from Advance Money. No signature needed.) Tj ET');
      var content = cs.join('\n');
      var enc = new TextEncoder(), parts = [], len = 0, off = [];
      function add(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; }
      var objs = [
        '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [ 5 0 R ] /Count 1 >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + (LOGOJ ? ' /XObject << /Im1 7 0 R >>' : '') + ' >> /Contents 6 0 R >>',
        '<< /Length ' + enc.encode(content).length + ' >>\nstream\n' + content + '\nendstream'];
      add('%PDF-1.4\n');
      objs.forEach(function (o, i) { off.push(len); add((i + 1) + ' 0 obj\n' + o + '\nendobj\n'); });
      if (LOGOJ) { off.push(len); add('7 0 obj\n<< /Type /XObject /Subtype /Image /Width 160 /Height 160 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + LOGOJ.length + ' >>\nstream\n'); add(LOGOJ); add('\nendstream\nendobj\n'); }
      var n = off.length + 1, xr = len;
      add('xref\n0 ' + n + '\n0000000000 65535 f \n' + off.map(function (x) { return String(x).padStart(10, '0') + ' 00000 n \n'; }).join('') + 'trailer\n<< /Size ' + n + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF');
      return new Blob(parts, { type: 'application/pdf' });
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

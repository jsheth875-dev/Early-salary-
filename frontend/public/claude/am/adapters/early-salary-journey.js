/* Early Salary (Claude journey) <-> Advance Money backend.
 * Endpoints: GET /api/early-salary/eligibility/{eid}, GET /api/kyc/{eid}, GET /api/early-salary/history/{eid},
 * POST /api/early-salary/repayment-preview, POST /api/early-salary/request, POST /api/early-salary/{id}/cancel,
 * POST /api/kyc/{eid}/verify-pan, POST /api/kyc/{eid}/digilocker/start|complete, POST /api/kyc/{eid}/selfie,
 * POST /api/eligibility/{eid}/check, POST /api/kyc/{eid}/verify-bank.
 * Statuses come only from the server. Verification is "done" only when the server says so. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var eid = function () { return AM.eid(); };
  var ctx = { elig: null, kyc: null, hist: [], months: 1, req: null };
  var LENDER = { get name() { return AM.lenderName(); }, get type() { return AM.lenderType(); } }; // from the server (LENDER_NAME)

  function lastDay() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0); }
  function masked(acc) { var s = String(acc || '').replace(/\s/g, ''); return s ? 'Bank account ending ' + s.slice(-4) : 'Your verified bank account'; }
  function hdate(r) { return X.dt(r.disbursed_at || r.transfer_completed_at || r.approved_at || r.request_date || r.created_at) || new Date(); }

  function classify(el, kycd, hist) {
    var open = hist.filter(function (r) { var s = String(r.status || '').toLowerCase(); return s === 'pending'; })[0];
    var active = hist.filter(function (r) {
      var s = String(r.status || '').toLowerCase(), rp = String(r.repayment_status || '').toLowerCase();
      return (s === 'disbursed' || s === 'approved' || s === 'completed' || String(r.transfer_status || '') === 'completed') && !r.repaid && rp !== 'paid' && rp !== 'cancelled';
    })[0];
    var k = (kycd && kycd.kyc) || {};
    if (el && el.facility_disabled) return 'employerNA';
    if (el && el.blocked) return 'notEligible';
    if (open) return 'underReview';
    if (active) return String(active.repayment_status || '').toLowerCase() === 'overdue' ? 'overdue' : 'active';
    if (el && el.salary_missing) return 'salaryPending';
    if (el && (el.kyc_required || el.kyc_complete === false || el.credit_check_required || el.bank_complete === false)) {
      var any = k.pan_verified || k.aadhaar_verified || k.selfie_verified;
      return any ? 'kycIncomplete' : 'new';
    }
    if (el && el.eligible) {
      var min = X.num(el.min_early_salary_amount || 1000);
      if (X.num(el.max_advance_amount) < min) return 'insufficient';
      var paid = hist.filter(function (r) { return r.repaid || String(r.repayment_status || '') === 'paid'; })[0];
      return paid && hist[0] === paid ? 'repaid' : 'ready';
    }
    return 'notEligible';
  }

  function snapshot() {
    return Promise.all([
      AM.get('/api/early-salary/eligibility/' + eid()),
      AM.get('/api/kyc/' + eid()).catch(function () { return null; }),
      AM.get('/api/early-salary/history/' + eid()).catch(function () { return { history: [] }; }),
    ]).then(function (r) {
      var el = r[0] || {}, kd = r[1] || {}, hist = (r[2] && (r[2].history || r[2].requests)) || [];
      hist.sort(function (a, b) { return hdate(b) - hdate(a); });
      ctx.elig = el; ctx.kyc = kd; ctx.hist = hist;
      var months = (Array.isArray(el.allowed_repayment_months) ? el.allowed_repayment_months : [1]).map(Number).filter(function (m) { return m > 0; });
      ctx.months = months[0] || 1;
      var k = kd.kyc || {}, status = classify(el, kd, hist);
      var monthly = X.num(el.monthly_salary), now = new Date(), dim = lastDay().getDate();
      var bank = masked(el.bank_account || k.bank_account_number || k.bank_account_masked);
      var d = {
        name: (AM.user().name || '').split(' ')[0], status: status, monthly: monthly,
        earned: Math.round(monthly * now.getDate() / dim),
        eligible: X.num(el.max_total_advance || el.max_advance_amount), utilised: X.num(el.total_amount_requested),
        available: X.num(el.max_advance_amount), nextSalary: X.dt(el.next_salary_date) || lastDay(),
        bank: bank, partner: LENDER, advance: null, history: [], reason: el.reason || '',
        verified: {
          mobile: 1,
          pan: k.pan_verified ? 1 : 0,
          kyc: k.aadhaar_verified ? 1 : 0,
          selfie: k.selfie_verified ? 1 : 0,
          employment: 1,
          salary: el.credit_check_required ? 0 : 1,
          bank: (el.bank_complete === false || !(k.bank_verified || el.bank_account)) ? 0 : 1,
          consent: 0,
        },
      };
      hist.forEach(function (h) {
        var s = String(h.status || '').toLowerCase(), amt = X.num(h.advance_amount);
        if (s === 'disbursed' || String(h.transfer_status) === 'completed') d.history.push({ t: 'Salary advance disbursed', d: hdate(h), a: X.num(h.disbursed_amount || amt), out: 0 });
        if (h.repaid || String(h.repayment_status) === 'paid') d.history.push({ t: 'Advance repaid via salary', d: X.dt(h.repaid_at || h.repayment_end_date) || hdate(h), a: -X.num(h.repayment_total_amount || amt), out: 1 });
      });
      var act = hist.filter(function (r) { return status === 'active' || status === 'overdue' ? (!r.repaid && /disbursed|approved|completed/.test(String(r.status))) : false; })[0];
      if (act) {
        d.advance = {
          id: act.id, principal: X.num(act.advance_amount), outstanding: X.num(act.next_due_amount || act.repayment_total_amount || act.total_repayment_amount),
          repay: X.num(act.repayment_total_amount || act.total_repayment_amount), disbursed: hdate(act),
          due: X.dt(act.next_due_date || act.repayment_end_date || act.repayment_date) || lastDay(), dest: bank, overdue: status === 'overdue',
        };
      }
      // limits from the server rules
      if (window.MOCK_RULES) { MOCK_RULES.min = Math.max(100, Math.ceil(X.num(el.min_early_salary_amount || 1000) / 100) * 100); MOCK_RULES.step = 100; }
      // server reason on the state screen
      if (window.ST && el.reason) { var key = status === 'insufficient' ? 'insufficient' : status === 'notEligible' ? 'notEligible' : status === 'salaryPending' ? 'salaryPending' : null; if (key) ST[key] = Object.assign({}, ST[key], { b: el.reason }); }
      return d;
    });
  }

  X.api.push(function (API) {
    API.profile = function () { return snapshot().catch(function (e) { throw X.fail(e, 'Could not load Early Salary.'); }); };
    API.quote = function (a) {
      return AM.post('/api/early-salary/repayment-preview', { employee_id: eid(), advance_amount: a, repayment_months: ctx.months }).then(function (q) {
        var charges = X.num(q.platform_fee) + X.num(q.processing_fee) + X.num(q.interest_amount);
        return {
          requested: X.num(q.advance_amount || a), charges: charges, taxes: X.num(q.gst_amount), net: X.num(q.disbursed_amount),
          repay: X.num(q.repayment_total_amount || q.total_repayment_amount || a), repayDate: X.dt(q.repayment_end_date || q.repayment_start_date) || lastDay(),
          apr: q.annual_roi_percentage != null ? q.annual_roi_percentage : null, partner: LENDER, kfs: true, raw: q,
        };
      });
    };
    API.verify = function (step, payload) { return verifyStep(step, payload || {}); };
    API.submit = function (a) {
      var confirm = AM.lock ? AM.lock.verify('Confirm your Early Salary request of \u20B9' + Number(a || 0).toLocaleString('en-IN')) : Promise.resolve(true);
      return confirm.then(function () { return AM.post('/api/early-salary/request', { employee_id: eid(), advance_amount: a, repayment_months: ctx.months }).then(function (r) {
        ctx.req = r && r.request; AM.bust();
        var id = (ctx.req && ctx.req.id) || '';
        if (id) registerReceipt(ctx.req);
        return { id: id };
      }); }).then(null, function (e) { var err = e && e.code === 'cancel' ? X.fail({ detail: 'Request not sent. Confirm with your PIN to submit.' }, 'Request not sent.') : X.fail(e, 'Your request could not be submitted.'); X.toast(err.message); throw err; });
    };
    API.poll = function (id, n) {
      return AM.get('/api/early-salary/history/' + eid()).then(function (r) {
        var row = ((r && (r.history || r.requests)) || []).filter(function (x) { return x.id === id; })[0] || ctx.req || {};
        var s = String(row.status || '').toLowerCase(), t = String(row.transfer_status || '').toLowerCase();
        if (s === 'rejected' || s === 'cancelled') return { status: 'rejected' };
        if (t === 'failed') return { status: 'failed' };
        if (s === 'disbursed' || t === 'completed') return { status: 'successful', ref: id, dest: store.sc.bank };
        if (s === 'approved') return n < 4 ? { status: 'pending' } : { status: 'review' };
        return { status: 'review' }; // waiting for employer approval
      });
    };
  });

  /* ---------- verification steps (server-confirmed only) ---------- */
  var sel = { s1: null, s2: null };
  function verifyStep(step, p) {
    var e = eid();
    var ok = function (kd) { if (kd && kd.kyc) ctx.kyc = kd; return { ok: true }; };
    var bad = function (err, f) { var m = AM.errText(err, f); return { ok: false, msg: m }; };
    if (step === 'mobile') return Promise.resolve({ ok: true });
    if (step === 'consent') return Promise.resolve({ ok: true }); // recorded with the request (consent screen of this journey)
    if (step === 'pan') return AM.post('/api/kyc/' + e + '/verify-pan', { pan_number: String(p.pan || '').toUpperCase(), consent: true }).then(ok, function (x) { return bad(x, 'PAN could not be verified.'); });
    if (step === 'kyc') {
      if (p.complete) return AM.post('/api/kyc/' + e + '/digilocker/complete').then(function (kd) { return (kd && kd.kyc && kd.kyc.aadhaar_verified) ? ok(kd) : { ok: false, msg: 'Aadhaar is not verified yet. Finish the DigiLocker steps, then tap “I’ve finished”.' }; }, function (x) { return bad(x, 'Aadhaar verification is not complete yet.'); });
      return AM.post('/api/kyc/' + e + '/digilocker/start').then(function (r) {
        if (!r || !r.url) return { ok: false, msg: 'Could not open DigiLocker. Please try again.' };
        AM.openUrl(r.url);
        return { ok: false, pending: true, msg: 'Complete Aadhaar in DigiLocker, then come back and tap “I’ve finished”.' };
      }, function (x) { return bad(x, 'Could not start Aadhaar verification.'); });
    }
    if (step === 'selfie') {
      if (!sel.s1 || !sel.s2) return Promise.resolve({ ok: false, msg: 'Take both selfies first.' });
      return AM.post('/api/kyc/' + e + '/selfie', { file_base64: sel.s1, file2_base64: sel.s2, mime_type: 'image/jpeg' }).then(function (kd) {
        if (kd && kd.kyc && kd.kyc.selfie_verified) { sel = { s1: null, s2: null }; return ok(kd); }
        return { ok: false, msg: (kd && (kd.message || kd.detail)) || 'Your face could not be matched. Please retake both selfies.' };
      }, function (x) { sel = { s1: null, s2: null }; return bad(x, 'Selfie verification failed. Please try again.'); });
    }
    if (step === 'salary') {
      var kd = ctx.kyc || {};
      return AM.post('/api/eligibility/' + e + '/check', { monthly_salary: X.num(p.salary || kd.declared_salary || 0), company_name: p.company || (kd.kyc && kd.kyc.company_name) || '', consent_credit_report: true, consent_terms: true })
        .then(function (r) { return r && r.passed ? { ok: true } : { ok: false, msg: ((r && r.reasons) || []).join(' ') || 'You are not eligible right now.' }; }, function (x) { return bad(x, 'Eligibility check could not be completed.'); });
    }
    if (step === 'bank') return AM.post('/api/kyc/' + e + '/verify-bank', { bank_account_number: p.acct, bank_ifsc: String(p.ifsc || '').toUpperCase(), consent: true })
      .then(function (kd) { return (kd && kd.kyc && kd.kyc.bank_verified) || (kd && kd.success) ? ok(kd) : { ok: false, msg: 'Bank account could not be verified.' }; }, function (x) { return bad(x, 'Bank account could not be verified.'); });
    if (step === 'employment') return Promise.resolve({ ok: true });
    return Promise.resolve({ ok: false, msg: 'Unknown step' });
  }

  function registerReceipt(r) {
    if (!r || !r.id) return;
    AM.receipts[r.id] = function () {
      return {
        title: 'Early Salary request', ref: r.id, date: new Date(r.request_date || Date.now()).toLocaleString('en-IN'), status: r.status || 'Submitted', amount: r.advance_amount,
        rows: [['Platform fee', '₹' + X.num(r.platform_fee)], ['Processing fee', '₹' + X.num(r.processing_fee)], ['GST on fees' + (r.gst_percentage != null ? ' (' + r.gst_percentage + '%)' : ''), '₹' + X.num(r.gst_amount)], ['Net disbursal', '₹' + X.num(r.disbursed_amount)], ['Total repayment', '₹' + X.num(r.repayment_total_amount || r.total_repayment_amount)], ['Repay by', r.repayment_end_date || '—'], ['Lending partner', LENDER.name]],
      };
    };
  }

  /* ---------- UI wiring (runs after the journey script) ---------- */
  X.after.push(function (W) {
    // verification list for this backend: add the selfie step after Aadhaar; "salary" is the credit-bureau eligibility check
    STEPS.length = 0;
    [['mobile', 'Mobile number'], ['pan', 'PAN'], ['kyc', 'Aadhaar KYC (DigiLocker)'], ['selfie', 'Selfie verification'], ['employment', 'Employment'], ['salary', 'Eligibility check'], ['bank', 'Bank account'], ['consent', 'Consent']].forEach(function (s) { STEPS.push(s); });

    var baseForm = W.form;
    W.form = function (k) {
      if (k === 'kyc') return '<h3>Aadhaar-based KYC</h3><p class="sub">You will be taken to DigiLocker (Government of India) to share your Aadhaar with your consent. We keep only your name and the last 4 digits.</p>' +
        '<div class="card" style="margin-top:12px;padding:14px"><b style="display:block;margin-bottom:8px">How it works (about 1 minute)</b><ol style="margin:0;padding-left:18px;line-height:1.7;font-size:13.5px">' +
        '<li>Tap <b>Continue to DigiLocker</b>. A secure DigiLocker page opens.</li>' +
        '<li>Enter your <b>Aadhaar number</b> and the <b>OTP</b> sent to your Aadhaar-linked mobile, then your DigiLocker PIN if asked.</li>' +
        '<li>On <b>Allow access</b>, keep <b>Aadhaar Card</b> ticked. If <b>PAN Verification Record</b> is listed you can tick it too.</li>' +
        '<li>Tap <b>Allow</b>, come back to Advance Money and tap <b>I\u2019ve finished</b>.</li></ol>' +
        '<p class="note" style="margin-top:8px">The name on your Aadhaar must match your PAN and your account. Advance Money is not affiliated with any government body.</p></div>' +
        '<label class="ck" style="margin-top:12px"><input type="checkbox" id="f1"><span>I consent to Aadhaar-based e-KYC through DigiLocker.</span></label><p class="note" id="dlh">After DigiLocker, come back here and tap \u201cI\u2019ve finished\u201d.</p>';
      if (k === 'selfie') return '<h3>Selfie verification</h3><p class="sub">Two quick selfies: one looking straight, one with your head turned a little. We match them with your Aadhaar photo. Good light, no cap or sunglasses.</p>' +
        '<div class="grid2" style="margin-top:12px"><label class="stat" style="cursor:pointer;text-align:center;min-height:120px;display:grid;place-items:center" id="sl1"><span class="lbl">1 · Look straight</span><input type="file" accept="image/*" capture="user" id="s1" hidden></label>' +
        '<label class="stat" style="cursor:pointer;text-align:center;min-height:120px;display:grid;place-items:center" id="sl2"><span class="lbl">2 · Turn head a little</span><input type="file" accept="image/*" capture="user" id="s2" hidden></label></div>' +
        '<input type="checkbox" id="f1" hidden><p class="note">Photos are sent only to the verification service and are never shown publicly.</p>';
      if (k === 'salary') {
        var kd = ctx.kyc || {}, mapped = kd.is_mapped !== false;
        return '<h3>Eligibility check</h3><p class="sub">A soft credit check with your consent. It does not lower your credit score.</p>' +
          (mapped ? '' : '<div class="fld"><label for="f2">Monthly take-home salary</label><input id="f2" inputmode="numeric" placeholder="e.g. 35000"></div><div class="fld"><label for="f3">Company or business name</label><input id="f3" placeholder="Where you work"></div>') +
          '<label class="ck"><input type="checkbox" id="f1"><span>' + (kd.consent_text ? String(kd.consent_text).replace(/</g, '&lt;') : 'I authorise Advance Money to check my credit report with a credit information company, to assess my eligibility for an early salary advance.') + '</span></label>';
      }
      if (k === 'mobile') return '<h3>Mobile number</h3><p class="sub">Verified when you signed in with OTP.</p><input type="checkbox" id="f1" checked hidden>';
      if (k === 'employment') return '<h3>Employment</h3><p class="sub">Your employment is confirmed from your employer’s records.</p><input type="checkbox" id="f1" checked hidden>';
      return baseForm(k);
    };

    var baseAfter = V.verify.after;
    V.verify.after = function (root) {
      var todo = needSteps(), c = todo[Math.min(store.verifyIdx, todo.length - 1)][0], nx = $('#nx', root), er = $('#er', root);
      if (c === 'pan' || c === 'bank' || c === 'consent') {
        baseAfter(root);
        var orig = nx.onclick;
        nx.onclick = function () {
          var f1 = $('#f1', root), f2 = $('#f2', root);
          nx.disabled = true; nx.textContent = 'Verifying…';
          var payload = c === 'pan' ? { pan: f1.value } : c === 'bank' ? { acct: f1.value.trim(), ifsc: f2.value.trim() } : {};
          verifyStep(c, payload).then(function (r) { done(r); });
        };
        void orig;
      } else {
        var f1 = $('#f1', root);
        var upd = function () {
          if (c === 'selfie') { nx.disabled = !(sel.s1 && sel.s2); return; }
          if (c === 'salary') { var mapped = (ctx.kyc || {}).is_mapped !== false; nx.disabled = !(f1.checked && (mapped || (/^\d{3,}$/.test(($('#f2', root) || {}).value || '') && (($('#f3', root) || {}).value || '').trim()))); return; }
          nx.disabled = !(f1 && f1.checked);
        };
        root.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', upd); i.addEventListener('change', upd); });
        if (c === 'kyc') nx.textContent = 'Continue to DigiLocker';
        if (c === 'selfie') {
          nx.textContent = 'Check my face';
          [['s1', 'sl1'], ['s2', 'sl2']].forEach(function (p) {
            var inp = $('#' + p[0], root), lab = $('#' + p[1], root);
            inp.onchange = function () {
              var f = inp.files && inp.files[0]; if (!f) return;
              if (f.size > 8 * 1048576) { er.textContent = 'Photo is too large. Please retake it.'; return; }
              X.fileToB64(f).then(function (b) { sel[p[0]] = b; lab.style.backgroundImage = 'url(data:image/jpeg;base64,' + b + ')'; lab.style.backgroundSize = 'cover'; lab.style.backgroundPosition = 'center'; lab.querySelector('.lbl').textContent = '✓'; upd(); });
            };
          });
        }
        nx.onclick = function () {
          nx.disabled = true; var label = nx.textContent; nx.textContent = c === 'selfie' ? 'Matching your face…' : 'Verifying…'; er.textContent = '';
          var payload = c === 'salary' ? { salary: ($('#f2', root) || {}).value, company: ($('#f3', root) || {}).value } : c === 'kyc' && nx.dataset.dl ? { complete: true } : {};
          verifyStep(c, payload).then(function (r) {
            if (c === 'kyc' && r.pending) { nx.dataset.dl = '1'; nx.disabled = false; nx.textContent = 'I’ve finished'; er.textContent = r.msg; return; }
            if (!r.ok) { nx.disabled = false; nx.textContent = label; }
            done(r);
          });
        };
        upd();
      }
      function done(r) {
        if (!r.ok) { er.textContent = r.msg || 'Verification did not complete. Check the details and try again.'; nx.disabled = false; nx.textContent = 'Try again'; return; }
        store.sc.verified[c] = 1;
        var left = needSteps();
        if (left.length) { store.verifyIdx = 0; stack.pop(); go('verify'); return; }
        store.verifyIdx = 0; stack.pop();
        if (store.quote) go('review');
        else load(store.key); // verification finished before choosing an amount: refresh from the server
      }
    };

    // verification needed and no amount available yet -> verify first
    var baseGo = W.go;
    W.go = function (name, p, isBack) {
      if (name === 'amount' && store.sc && store.sc.available <= 0 && needSteps().length) name = 'verify';
      if (name === 'amount' && store.sc && store.sc.available <= 0) return baseGo('state', { k: store.sc.status === 'insufficient' ? 'insufficient' : 'notEligible' }, isBack);
      return baseGo(name, p, isBack);
    };

    // processing: "review" = waiting for employer approval (server status pending)
    V.processing.after = function (root) {
      var alive = true; root.__stop = function () { alive = false; };
      (function tick(n) {
        API.poll(store.txn.id, n).then(function (r) {
          if (!alive || cur.name !== 'processing') return;
          if (r.status === 'processing' || r.status === 'pending') { $('#ps', root).textContent = r.status === 'pending' ? 'Awaiting bank confirmation' : 'Processing your request'; return setTimeout(function () { tick(n + 1); }, 2500); }
          store.txn.status = r.status; store.txn.dest = r.dest; stack.pop();
          if (r.status === 'successful') return go('success');
          if (r.status === 'review') { ST.underReview = Object.assign({}, ST.underReview, { b: 'Your request is with your employer for approval. You will get a notification when it is approved and sent to your bank. You can cancel it from Profile → Early Salary history while it is pending.' }); return go('state', { k: 'underReview' }); }
          go('state', { k: r.status === 'rejected' ? 'rejected' : 'failed' });
        }, function () { stack.pop(); go('state', { k: 'pending' }); });
      })(0);
    };

    // receipts: real document
    W.receipt = function () { var t = store.txn; if (t && t.id && AM.receipts[t.id]) AM.receipt(AM.receipts[t.id]()); else X.toast('Receipt is not available yet.'); };

    // KFS / agreement -> server values in a sheet
    var baseReview = V.review.after;
    V.review.after = function (root) {
      baseReview(root);
      root.querySelectorAll('[data-doc],#kf,#kf2').forEach(function (x) {
        x.onclick = function () {
          var q = (store.quote && store.quote.raw) || {};
          AM.receipt({ title: 'Key Facts Statement', ref: 'KFS-' + Date.now().toString().slice(-6), date: new Date().toLocaleString('en-IN'), status: 'Issued', amount: q.advance_amount,
            rows: [['Lending partner', LENDER.name + ' (' + LENDER.type + ')'], ['Platform fee (by amount slab)', '₹' + X.num(q.platform_fee)], ['Processing fee', '₹' + X.num(q.processing_fee)], ['GST on fees' + (q.gst_percentage != null ? ' (' + q.gst_percentage + '%)' : ''), '₹' + X.num(q.gst_amount)], ['Interest', '₹' + X.num(q.interest_amount)], ['Annual rate of interest', (q.annual_roi_percentage != null ? q.annual_roi_percentage + '%' : '—')], ['Net disbursal', '₹' + X.num(q.disbursed_amount)], ['Total repayment', '₹' + X.num(q.repayment_total_amount || q.total_repayment_amount)], ['Instalments', (q.repayment_months || 1) + ' × ₹' + X.num(q.installment_amount)], ['Repayment by', q.repayment_end_date || '—']],
            note: 'Key Facts Statement for your Early Salary request, as calculated by the server for the amount you chose. The lender’s full terms and agreement apply.' });
        };
      });
    };
  });
})();

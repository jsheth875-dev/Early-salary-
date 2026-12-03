/* Home (Claude) <-> Advance Money backend. Fills the documented APP_DATA hooks before Home renders.
 * hero:   name, unread notifications, Early Salary availability and eligibility (server)
 * locker: goal progress (/api/wallet/goal), insurance renewals (/api/insurance/policies), locker document types
 * Admin switches hide modules the account cannot use. No sample values are shown to real accounts. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var eid = AM.eid();
  var short = function (d) { var x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }); };
  var lastDay = function () { var d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0); };
  var safe = function (p, f) { return p.then(function (r) { return r; }, function () { return f; }); };
  var first = (AM.user().name || '').trim().split(/\s+/)[0] || 'there';

  var inr = function (n) { return '\u20B9' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 }); };
  var MISS = { pan: 'PAN', aadhaar: 'Aadhaar', selfie: 'selfie', bank: 'bank account' };
  /* Early Salary card (same flow as the GitHub hero card): the card keeps its look and its one button.
     The chip shows the status. Pressing the button checks where the employee is stuck and shows a short
     message for that step (Complete your KYC first, Monthly eligibility check, ...) with a button that opens
     that step. When everything is done the button opens Early Salary straight away. */
  function esCard(el, hist) {
    var low = function (v) { return String(v || '').toLowerCase(); };
    var pending = hist.filter(function (h) { return /^(pending|pending_employer|processing)$/.test(low(h.status)); })[0];
    var active = hist.filter(function (h) { var st = low(h.status), rp = low(h.repayment_status); return /approved|disbursed|active/.test(st) && !h.repaid && rp !== 'paid' && rp !== 'cancelled'; })[0];
    // c(chip status, chip label, step, message title, message, action label, route)
    var c = function (status, label, step, title, msg, ok, route, avail) { return { status: status, label: label, step: step, title: title, msg: msg, ok: ok || '', route: route || '', avail: avail || 0 }; };
    var VERIFY = '#/early/verify';
    if (!el) return c('review', 'Could not load', 'retry', 'Could not load', 'We could not reach the server. Please check your connection and try again.', 'Retry');
    if (el.facility_disabled) return c('no', 'Not enabled', 'blocked', 'Early Salary', el.reason || 'Early Salary is not enabled for your employer. Please contact your HR.');
    if (el.blocked) return c('no', 'Not available', 'blocked', 'Early Salary', el.reason || 'Early Salary is not available for your account right now.');
    if (pending) return c('review', 'Under review', 'pending', 'Request under review', inr(pending.advance_amount) + ' requested on ' + short(pending.request_date || pending.created_at) + '. It is waiting for approval. You will get a notification when it is approved. You can track or cancel it in Early Salary history.', 'Track request', '#/profile/eshist');
    if (active) {
      var od = low(active.repayment_status) === 'overdue', due = active.next_due_date || active.repayment_end_date;
      return c(od ? 'no' : 'review', od ? 'Repayment overdue' : 'Advance active', 'active', od ? 'Repayment overdue' : 'Your advance is active',
        (od ? 'Overdue: ' : 'Next repayment: ') + inr(active.next_due_amount || active.repayment_total_amount || active.total_repayment_amount) + (due ? ' on ' + short(due) : '') + '. It is recovered from your salary.', 'View advance', '#/early');
    }
    var missing = (el.kyc_missing || []).map(function (k) { return MISS[k] || String(k).replace(/_/g, ' '); });
    var kycExpired = missing.some(function (m) { return /expired/i.test(m); });
    if (el.kyc_required || el.kyc_complete === false) {
      return c('review', 'KYC incomplete', 'kyc', kycExpired ? 'Verify your KYC again' : 'Complete your KYC first',
        kycExpired ? 'It has been ' + (el.kyc_recheck_days || 365) + ' days since your KYC. Please verify your PAN, Aadhaar and selfie again.'
          : 'Early Salary needs your PAN, Aadhaar (DigiLocker) and a selfie.' + (missing.length ? ' Still needed: ' + missing.join(', ') + '.' : '') + ' Your eligibility can be checked once your KYC is saved.', 'Complete KYC', VERIFY);
    }
    if (el.credit_check_required) {
      if (el.credit_check_expired) return c('review', 'Re-check due', 'eligibility', 'Monthly eligibility check', 'Your eligibility check is older than ' + (el.recheck_days || 30) + ' days. Please check again to keep getting Early Salary. It does not affect your credit score.', 'Check now', VERIFY);
      if (el.credit_check_done) return c('no', 'Not eligible right now', 'notEligible', 'Not eligible right now', (el.reason || 'You are not eligible right now.') + ' You can check again any time.', 'Check again', VERIFY);
      return c('review', 'Check eligibility', 'eligibility', 'Check your eligibility', 'Your KYC is saved. Check your eligibility to see how much Early Salary you can get. It does not affect your credit score.', 'Check now', VERIFY);
    }
    if (el.salary_missing) return c('review', 'Salary pending', 'blocked', 'Salary not configured', el.reason || 'Please ask your employer or admin to update your monthly salary.');
    if (el.bank_complete === false) return c('review', 'Add bank account', 'bank', 'Add your bank account', 'Add and verify the bank account where your Early Salary will be sent.', 'Add bank account', VERIFY);
    if (el.eligible) {
      var avail = Number(el.max_advance_amount || 0);
      if (avail < Number(el.min_early_salary_amount || 1000)) return c('review', 'Limit used', 'limit', 'Monthly limit used', 'You have used this month\u2019s Early Salary limit. It resets with your next salary.', 'View history', '#/profile/eshist');
      return c('eligible', el.credit_valid_until ? 'Eligible till ' + short(el.credit_valid_until) : 'Eligible', 'apply', '', '', '', '', avail);
    }
    return c('no', 'Not eligible right now', 'notEligible', 'Not eligible right now', el.reason || 'You are not eligible right now.', 'View details', '#/early');
  }
  var CARD = null, VERIFY_ROUTE = '#/early/verify';

  /* Button press: a short message for the step you are on, then open that step */
  window.addEventListener('early-salary:access', function (e) {
    if (e.detail && e.detail.__amPass) return;
    var k = CARD; if (!k || k.step === 'apply') return; // all done: open Early Salary as usual
    e.stopImmediatePropagation();
    var sh = window.parent && window.parent.__shell;
    var open = function () {
      if (k.step === 'retry') { location.reload(); return; }
      // KYC / eligibility / bank: open Early Salary and press its main button, which starts the pending verification step
      if (k.route === VERIFY_ROUTE) { window.dispatchEvent(new CustomEvent('early-salary:access', { detail: { __amPass: true } })); return; }
      if (k.route && sh) sh.go(k.route);
    };
    if (AM.ask) AM.ask({ title: k.title, msg: k.msg, ok: k.ok, cancel: k.ok ? 'Later' : 'OK' }).then(function (yes) { if (yes) open(); });
    else if (!k.ok || window.confirm(k.title + '\n\n' + k.msg)) open();
  }, true);

  /* once per app open, like the GitHub app: ask for the monthly eligibility check when it is due */
  function promptOnce() {
    var k = CARD; if (!k || !AM.ask || k.step !== 'eligibility') return;
    try { if (sessionStorage.getItem('am_elig_prompt')) return; sessionStorage.setItem('am_elig_prompt', '1'); } catch (e) {}
    setTimeout(function () { AM.ask({ title: k.title, msg: k.msg, ok: k.ok, cancel: 'Later' }).then(function (yes) { if (yes) window.dispatchEvent(new CustomEvent('early-salary:access', { detail: { __amPass: true } })); }); }, 1200);
  }
  /* a new account, after the welcome tour: open KYC (same as the GitHub app after sign-up) */
  if (AM.tips) AM.tips.onDone = function () {
    var k = CARD; if (!k || k.step !== 'kyc' || !AM.ask) return;
    AM.ask({ title: 'Let\u2019s get you verified', msg: 'Verify your PAN, Aadhaar (DigiLocker) and a selfie once. Then check your eligibility and get Early Salary when you need it.', ok: 'Start KYC', cancel: 'Later' })
      .then(function (yes) { if (yes) window.dispatchEvent(new CustomEvent('early-salary:access', { detail: { __amPass: true } })); });
  };

  window.APP_DATA = window.APP_DATA || {};
  var FRESH = Promise.all([
    safe(AM.get('/api/early-salary/eligibility/' + eid), null),
    safe(AM.get('/api/notifications/unread-count'), {}),
    safe(AM.get('/api/v2/docs/goals'), {}),
    safe(AM.get('/api/insurance/policies/' + eid), {}),
    safe(AM.get('/api/locker/documents/' + eid), {}),
    safe(AM.get('/api/locker/kyc/' + eid), {}),
    safe(AM.get('/api/early-salary/history/' + eid), {}),
  ]).then(function (r) {
    var el = r[0], unread = Number((r[1] && r[1].unread_count) || 0), goals = (r[2] && r[2].items) || [];
    var pol = (r[3] && r[3].policies) || [], docs = (r[4] && r[4].documents) || [], kyc = (r[5] && r[5].cards) || {};
    var hist = (r[6] && (r[6].history || r[6].requests)) || [];
    var card = CARD = esCard(el, hist);
    window.APP_DATA.hero = {
      name: first, avatarUrl: '', brandName: 'Advance Money', unread: unread > 0,
      availableAmount: card.avail, nextSalaryDate: el && el.next_salary_date ? short(el.next_salary_date) : short(lastDay()),
      eligibility: { status: card.status, label: card.label }, ctaEnabled: true, // "Access Now" always works; it leads to the right step
      disclosure: 'Credit is provided by ' + AM.lenderName() + '. Charges, GST, APR and the Key Facts Statement are shown before you confirm.',
    };
    var progress = goals.filter(function (g) { return g.status !== 'archived' && Number(g.target) > 0; }).slice(0, 2).map(function (g) {
      var saved = Number(g.existing || 0) + (g.contribs || []).reduce(function (a, c) { return a + Number(c.amt || 0); }, 0);
      return Math.min(1, saved / Number(g.target));
    });
    var policies = pol.map(function (p) { return { name: String(p.category || 'Insurance').replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }) + ' policy', due: short(p.renewal_date || p.expiry_date) }; }).filter(function (p) { return p.due; }).slice(0, 2);
    var types = [];
    if (kyc.pan) types.push('PAN'); if (kyc.aadhaar) types.push('Aadhaar');
    docs.forEach(function (d) { var t = { passport: 'Passport', licence: 'Licence', education: 'Education', pan: 'PAN', aadhaar: 'Aadhaar' }[d.category] || 'Other'; if (types.indexOf(t) < 0) types.push(t); });
    window.APP_DATA.locker = { goals: { progress: progress.length ? progress.concat([0]).slice(0, 2) : [0, 0] }, policies: policies, docTypes: types.slice(0, 3), routes: { goal: null, insurance: null, documents: null } };
    return { hero: window.APP_DATA.hero, locker: window.APP_DATA.locker, card: card, ok: el !== null };
  });

  /* Fast Home: draw straight away from the last known view on this device (statuses, amounts and document
     type names only; cleared at logout), then refresh from the server in the background. A first visit waits
     for the server at most 6 s, then draws with what it has. */
  var CK = 'am_home_' + (AM.user().id || eid), cached = null;
  try { cached = JSON.parse(localStorage.getItem(CK) || 'null'); } catch (e) {}
  var SIG = function (v) { return v ? JSON.stringify([v.hero, v.locker, v.card && v.card.step]) : ''; };
  var drawn = null;
  // only a complete answer is kept (a failed or interrupted load never replaces the saved view)
  var fresh = FRESH.then(function (v) { if (v.ok) { try { localStorage.setItem(CK, JSON.stringify({ hero: v.hero, locker: v.locker, card: v.card })); } catch (e) {} } return v; });
  if (cached && cached.hero) {
    window.APP_DATA.hero = cached.hero; window.APP_DATA.locker = cached.locker; CARD = cached.card || null; drawn = cached;
    window.HOME_READY = Promise.resolve(cached);
  } else {
    window.HOME_READY = Promise.race([fresh, new Promise(function (r) { setTimeout(function () { r(null); }, 6000); })]).then(function (v) {
      if (!v) {
        window.APP_DATA.hero = { name: first, avatarUrl: '', brandName: 'Advance Money', unread: false, availableAmount: 0, nextSalaryDate: short(lastDay()),
          eligibility: { status: 'review', label: 'Checking' }, ctaEnabled: true, disclosure: 'Credit is provided by ' + AM.lenderName() + '.' };
        window.APP_DATA.locker = { goals: { progress: [0, 0] }, policies: [], docTypes: [], routes: { goal: null, insurance: null, documents: null } };
        drawn = { hero: window.APP_DATA.hero, locker: window.APP_DATA.locker, card: null };
      } else drawn = v;
      return v;
    });
  }
  fresh.then(function (v) {
    CARD = v.card; // the button always follows the server's latest answer
    if (v.ok && drawn && SIG(drawn) !== SIG(v)) {
      // what is on screen is out of date: redraw Home once with the new values
      var last = 0; try { last = Number(sessionStorage.getItem('am_home_redraw') || 0); } catch (e) {}
      if (Date.now() - last > 20000) { try { sessionStorage.setItem('am_home_redraw', String(Date.now())); } catch (e) {} location.reload(); return; }
    }
    promptOnce();
  });

  // admin feature switches: hide what this account cannot use
  X.after.push(function () {
    if (!AM.feature('pixel')) { var s = document.createElement('style'); s.textContent = '#b-bottom .px,.px{display:none!important}'; document.head.appendChild(s); }
  });
})();

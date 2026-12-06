/* Expense Management (Claude) <-> Advance Money backend.
 * Claims: GET /api/expenses/{eid}; new claims: POST /api/expenses/submit (shown as submitted only after the
 * server confirms). Benefits: GET /api/vouchers/{eid}. There is no corporate prepaid card API, so the card shows
 * "No card" and card transactions are empty (never sample data). The multi-level approvals, pre-spend,
 * delegation and "My requests" screens open the app's approval screens, which use /api/v2/approvals/*. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var TO = { food: 'food', fuel: 'conveyance', taxi: 'conveyance', travel: 'travel', hotel: 'travel', mobile: 'other', office: 'office', ent: 'client', medical: 'other', benefit: 'other', other: 'other' };
  var FROM = { food: 'food', conveyance: 'taxi', travel: 'travel', office: 'office', client: 'ent', other: 'other' };
  function stOf(e) {
    var s = String(e.status || '').toLowerCase();
    if (s === 'rejected') return 'Rejected';
    if (s === 'approved') return /paid|credited|completed/.test(String(e.payout_status || '').toLowerCase()) ? 'Reimbursed' : 'Approved';
    if (s === 'pending_employer') return 'Pending Finance Approval';
    if (s === 'clarification' || s === 'clarification_requested') return 'Clarification needed';
    if (s === 'returned') return 'Returned for correction';
    return 'Pending Manager Approval';
  }
  function toClaim(e, em) {
    var lines = String(e.description || '').split('\n'), det = e.details || {};
    var c = { id: String(e.id), ref: e.claim_number || ('EXP-' + String(e.id).slice(-6).toUpperCase()), cat: FROM[e.category] || 'other', merchant: det.vendor || det.merchant || det.venue_vendor || det.client_name || lines[0] || 'Expense', amount: Number(e.amount || 0),
      date: String(e.expense_date || e.submitted_at || '').slice(0, 10), purpose: det.purpose || det.business_purpose || det.meeting_purpose || lines.slice(1).join(' ').slice(0, 120), pay: 'personal', status: stOf(e), receipt: (e.receipt && (e.receipt.name || e.receipt.url)) || null, inv: det.invoice_number || '', reason: e.approver_remarks || '' };
    c.tl = em.timeline(c.status, c.date);
    return c;
  }
  function load(em) {
    var s = em.S();
    return Promise.all([AM.get('/api/expenses/' + AM.eid()).catch(function () { return {}; }), AM.get('/api/vouchers/' + AM.eid()).catch(function () { return {}; })]).then(function (r) {
      var ex = (r[0] && r[0].expenses) || [], vo = (r[1] && r[1].vouchers) || [];
      s.claims = ex.map(function (e) { return toClaim(e, em); }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      s.ben = vo.map(function (v) { var cat = { food: 'food', travel: 'travel', fuel: 'fuel', mobile: 'mobile', medical: 'medical' }[v.category] || 'other'; return [v.name, cat, Number(v.total || 0), Math.max(0, Number(v.total || 0) - Number(v.balance || 0))]; });
      var now = new Date(), months = [], prev = {};
      for (var i = 4; i >= 0; i--) { var d = new Date(now.getFullYear(), now.getMonth() - i, 1), key = d.toISOString().slice(0, 7); months.push(s.claims.filter(function (c) { return c.date.slice(0, 7) === key && c.status !== 'Rejected'; }).reduce(function (a, c) { return a + c.amount; }, 0)); }
      var pk = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7);
      s.claims.forEach(function (c) { if (c.date.slice(0, 7) === pk && c.status !== 'Rejected') prev[c.cat] = (prev[c.cat] || 0) + c.amount; });
      s.months = months; s.prev = prev;
      try { em.replace(em.cur() ? em.cur().name : 'dash', em.cur() ? em.cur().p : {}); } catch (e) {}
    });
  }
  X.after.push(function () {
    var em = window.__emx; if (!em) return;
    em.mockBanner = function () { return ''; };
    var s = em.S(), u = AM.user();
    s.role = 'employee'; s.txns = []; s.claims = []; s.pend = []; s.ben = []; s.prev = {}; s.months = [0, 0, 0, 0, 0]; s.ap = null;
    s.card = { holder: u.name || '', corp: u.company_name || '', last4: '', status: 'none', balance: 0, limit: 0, budget: 0, physical: null, dept: '' };
    try { em.replace(em.cur() ? em.cur().name : 'dash', em.cur() ? em.cur().p : {}); } catch (e) {} // drop the built-in sample screen now
    var claimsP = load(em);
    // uncover the screen once the claims and the card have both loaded (or failed)
    setTimeout(function () { Promise.all([claimsP, X.cardP || null].map(function (p) { return Promise.resolve(p).catch(function () {}); })).then(function () { X.release(); }); }, 0);

    // claim submission: the server decides
    var baseSubmitAfter = em.V.submit.after;
    em.V.submit.after = function (root, p) {
      baseSubmitAfter(root, p);
      var d = s.draft, nx = root.querySelector('#nx'); if (!d || d.done || !nx) return;
      var orig = nx.onclick;
      nx.onclick = function () {
        if (d.step < 4) return orig.apply(this, arguments);
        var before = s.claims.length, rep = em.replace, local = null;
        em.replace = function () {}; // hold the "done" screen until the server confirms
        try { orig.apply(this, arguments); } finally { em.replace = rep; }
        if (!d.done || s.claims.length === before) { rep('submit'); return; }
        local = s.claims[0]; d.done = false;
        nx.disabled = true; nx.textContent = 'Submitting…';
        AM.post('/api/expenses/submit', {
          employee_id: AM.eid(), category: TO[local.cat] || 'other', amount: local.amount,
          description: [local.merchant, local.purpose ? 'Purpose: ' + local.purpose : '', local.inv ? 'Invoice: ' + local.inv : ''].filter(Boolean).join('\n'),
          details: { vendor: local.merchant, purpose: local.purpose, invoice_number: local.inv || '', gstin: local.gstin || '', gst_amount: local.gst || '', remarks: local.remarks || '', expense_date: local.date },
          receipt: local.receipt ? { name: local.receipt } : {}, expense_date: local.date,
        }).then(function (r) {
          var e = (r && (r.expense || r)) || {};
          if (e.id) { local.id = String(e.id); local.ref = e.claim_number || local.ref; }
          d.done = true; d.ref = local.ref; d.claimId = local.id;
          AM.receipts[local.id] = function () { return { title: 'Expense claim · ' + local.merchant, ref: local.ref, date: local.date, status: 'Submitted', amount: local.amount, rows: [['Category', local.cat], ['Purpose', local.purpose || '-'], ['Invoice', local.inv || '-']] }; };
          rep('submit');
        }, function (err) {
          s.claims.shift(); d.done = false; nx.disabled = false; nx.textContent = 'Submit';
          em.toast(AM.errText(err, 'Your claim could not be submitted. Nothing was sent.'));
        });
      };
    };

    // approvals engine screens -> the app's approval screens (real approvals API)
    var HOST = { approvals: '/my-approvals', approval: '/my-approvals', apr: '/my-approvals', req: '/my-requests', myreq: '/my-requests', prespend: '/prespend-request', deleg: '/approval-delegation', cardbudget: '/my-requests' };
    Object.keys(HOST).forEach(function (k) {
      if (!em.V[k]) return;
      em.V[k] = function () { AM.post2host({ type: 'am:route', path: HOST[k] }); return em.bar('Opening…') + '<div class="center"><h3>Opening ' + (k === 'prespend' ? 'pre-spend request' : k === 'deleg' ? 'delegation' : 'approvals') + '</h3><p class="sub">Approvals use your organisation’s approval workflow.</p></div>'; };
      em.V[k].after = function () { setTimeout(function () { try { em.back(); } catch (e) {} }, 300); };
    });
  });
})();

/* My Card = the corporate prepaid card of Expense Management, backed by the Advance Money card ledger
 * (GET /api/v2/card). Limits (category budgets, monthly card limit, largest single payment, monthly budget) are set by
 * Advance Money in the admin panel; the card holder sees them but cannot change them.
 * Card actions are real server calls, confirmed with the app PIN: activate, freeze / unfreeze, report lost,
 * request a physical card or a replacement, add money from the Advance Money balance, move money back. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var ST = { inactive: 'inactive', active: 'active', frozen: 'frozen', lost: 'lost', blocked: 'lost' };
  var TX = { spend: 'settled', refund: 'refunded', reversal: 'refunded' };
  var V2 = null, busy = null, at = 0;
  function rs(n) { return '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function key() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function apply(em, v) {
    V2 = v; at = Date.now();
    var s = em.S(), c = v.card || {}, u = AM.user() || {};
    var reqs = c.requests || [], open = reqs.filter(function (r) { return r.status === 'requested' || r.status === 'approved' || r.status === 'dispatched'; }).pop();
    s.card = { holder: c.holder || String(u.name || '').toUpperCase(), corp: c.employer_name || u.company_name || 'Advance Money', last4: c.last4 || String(c.card_ref || '').slice(-4),
      status: ST[c.status] || 'active', balance: Number(v.balance || 0), limit: Number(c.monthly_limit || 0), budget: Number(c.budget || 0),
      perTxn: Number(c.per_txn_limit || 0), physical: open ? open.label + ' · ' + ({ requested: 'requested', approved: 'approved', dispatched: 'on its way' }[open.status] || open.status) : null,
      requests: reqs, dept: '', reason: c.status_reason || '' };
    s.cardMoney = (v.txns || []).filter(function (t) { return t.type === 'recharge' || t.type === 'unload'; });
    s.txns = (v.txns || []).filter(function (t) { return TX[t.type]; }).map(function (t) {
      return { id: String(t.id), merchant: t.merchant || 'Card payment', cat: t.category || 'other', amount: Number(t.amount || 0), date: String(t.created_at || '').slice(0, 10),
        status: t.status === 'declined' ? 'declined' : t.status === 'done' ? TX[t.type] : 'pending', receipt: false, claimed: false, reason: t.decline_reason || '' };
    });
    // category budgets come from the limits Advance Money set on this card
    (v.categories || []).forEach(function (k) { var c2 = em.CAT.filter(function (x) { return x.id === k.key; })[0]; if (c2) c2.a = Number(k.limit || 0) || 0.0001; });
    s.wallet = v.wallet_available; s.rules = v.rules || {}; s.network = v.network || {}; s.kycDone = !!v.kyc_complete;
  }
  function refresh(em, force) {
    if (busy) return busy;
    if (!force && V2 && Date.now() - at < 15000) return Promise.resolve(V2);
    busy = AM.get('/api/v2/card').then(function (v) { busy = null; if (v && v.card) { apply(em, v); try { em.replace(em.cur() ? em.cur().name : 'dash', em.cur() ? em.cur().p : {}); } catch (e) {} } return v; },
      function (e) { busy = null; throw e; });
    return busy;
  }
  function act(em, reason, path, body, okMsg) {
    return AM.lock.verify(reason).then(function () {
      em.toast('Please wait…');
      return AM.post(path, body || {});
    }).then(function (v) {
      if (v && v.card) apply(em, Object.assign({}, V2 || {}, v));
      em.toast(okMsg); em.replace(em.cur() ? em.cur().name : 'card', em.cur() ? em.cur().p : {});
      return refresh(em, true).catch(function () {});
    }, function (e) { if (e && e.code === 'cancel') return; em.toast(AM.errText(e, 'That did not work. Nothing was changed.')); });
  }
  function amountSheet(em, title, sub, label, min, max, fn) {
    em.sheet('<h3 class="mid">' + esc(title) + '</h3><p class="sub" style="margin-top:8px">' + sub + '</p>' +
      '<label class="lbl" for="amt" style="display:block;margin-top:14px">Amount (₹)</label><input id="amt" inputmode="decimal" autocomplete="off" style="width:100%;margin-top:6px;padding:14px;border-radius:14px;border:1px solid rgba(var(--ov),.18);background:var(--surface-1,transparent);color:var(--text-1);font:600 20px var(--fh)">' +
      '<div class="chips" style="margin-top:10px">' + [500, 1000, 2000, 5000].filter(function (a) { return a >= min && a <= max; }).map(function (a) { return '<button data-a="' + a + '">' + rs(a) + '</button>'; }).join('') + '</div>' +
      '<p id="ae" style="color:#C62B3B;font-size:12.5px;min-height:16px;margin-top:8px"></p><div style="display:grid;gap:10px;margin-top:8px"><button class="btn" id="cy">' + esc(label) + '</button><button class="btn ghost" id="cn">Cancel</button></div>',
    function (s, close) {
      var i = s.querySelector('#amt'), e = s.querySelector('#ae');
      setTimeout(function () { try { i.focus(); } catch (x) {} }, 50);
      s.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { i.value = b.dataset.a; }; });
      s.querySelector('#cn').onclick = close;
      s.querySelector('#cy').onclick = function () {
        var a = Number(String(i.value).replace(/[,₹\s]/g, ''));
        if (!(a > 0)) { e.textContent = 'Enter an amount.'; return; }
        if (a < min) { e.textContent = 'The smallest amount is ' + rs(min) + '.'; return; }
        if (a > max) { e.textContent = 'You can use up to ' + rs(max) + ' here.'; return; }
        close(); fn(a);
      };
    });
  }
  X.after.push(function () {
    var em = window.__emx; if (!em) return;
    var s = em.S();
    s.card.status = 'none';
    X.cardP = refresh(em, true).catch(function () {});
    window.addEventListener('focus', function () { refresh(em, false).catch(function () {}); });

    // the card face: Advance Money logo
    var basePrepaid = em.prepaid;
    em.prepaid = function (o) {
      return basePrepaid(o).replace('<div class="top"><span>', '<div class="top"><span class="amb"><img src="/claude/am/logo.png" alt="" width="22" height="22"><span>Advance Money<small>' ).replace('</span><span>PREPAID</span>', '</small></span></span><span>PREPAID</span>');
    };
    var st = document.createElement('style');
    st.textContent = '#trend svg{display:block;width:100%;max-width:620px;max-height:200px;margin:0 auto}.amb{display:flex;align-items:center;gap:8px;text-transform:none;letter-spacing:0}.amb img{width:24px;height:24px;border-radius:7px;box-shadow:0 2px 6px rgba(0,0,0,.25)}.amb>span{font:700 12.5px var(--fh);line-height:1.1}.amb small{display:block;font:500 9.5px var(--fb);opacity:.75;margin-top:2px;text-transform:uppercase;letter-spacing:.06em}' +
      '.cm-row{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid rgba(var(--ov),.08);font-size:13px}.cm-row:last-child{border:0}.cm-row b{white-space:nowrap}';
    document.head.appendChild(st);

    // My Card screen: real controls, plus adding money and moving it back
    var baseCard = em.V.card;
    em.V.card = function (p) {
      var c = em.S().card;
      if (c.status === 'none') return em.bar('My Card') + '<div class="sk" aria-hidden="true"><i style="height:200px;margin-top:14px"></i><i style="height:140px;margin-top:14px"></i></div>';
      var h = baseCard(p);
      h = h.replace(/<p class="note">Card actions are sent to the issuer[\s\S]*?<\/p>/, '<p class="note">Card actions are confirmed with your app PIN. The app never stores the card PIN, CVV or full card number.' + (em.S().network && em.S().network.connected ? '' : ' Shop payments start once the card network partner is connected.') + '</p>');
      var money = '<div class="sec"><h2>Card money</h2><div class="card">' +
        '<button class="li" data-act="topup"' + (c.status === 'lost' ? ' disabled style="opacity:.45;cursor:not-allowed"' : '') + '>' + em.plate('cash', 'emerald', 40) + '<span class="m"><b>Add money</b><span>From your Advance Money balance' + (em.S().wallet != null ? ' (' + rs(em.S().wallet) + ' available)' : '') + '</span></span>' + em.ic('chev') + '</button>' +
        '<button class="li" data-act="unload">' + em.plate('submit', 'sapphire', 40) + '<span class="m"><b>Move money back</b><span>To your Advance Money balance</span></span>' + em.ic('chev') + '</button></div>' +
        ((em.S().cardMoney || []).length ? '<div class="card" style="margin-top:10px">' + em.S().cardMoney.slice(0, 5).map(function (t) { return '<div class="cm-row"><span>' + esc(t.merchant) + '<br><small class="lbl">' + em.fd(String(t.created_at).slice(0, 10)) + (t.status === 'failed' ? ' · failed' : '') + '</small></span><b>' + (t.type === 'recharge' ? '+' : '−') + rs(t.amount) + '</b></div>'; }).join('') + '</div>' : '') + '</div>';
      if (c.reason && c.status !== 'active') money = '<p class="note" style="margin-top:12px">' + esc(c.reason) + '</p>' + money;
      return h.replace('<div class="sec"><h2>Card controls</h2>', money + '<div class="sec"><h2>Card controls</h2>');
    };
    em.V.card.after = function (root) {
      var pc = root.querySelector('#pc'), fl = root.querySelector('#fl');
      if (fl) fl.onclick = function () { pc && pc.classList.toggle('flip'); };
      root.querySelectorAll('[data-act]').forEach(function (b) {
        if (b.disabled) return;
        b.onclick = function () {
          var a = b.dataset.act, s2 = em.S(), c = s2.card, r = s2.rules || {};
          if (a === 'txns') return em.go('txns');
          if (a === 'limits') return em.go('limits');
          if (a === 'activate') return em.confirmSheet('Activate your card', 'Activate once before the first use. You confirm with your app PIN.', 'Activate', false, function () { act(em, 'Activate your card', '/api/v2/card/activate', {}, 'Card activated'); });
          if (a === 'freeze') { var fr = c.status === 'frozen'; return em.confirmSheet(fr ? 'Unfreeze card?' : 'Freeze card?', fr ? 'Payments will be allowed again.' : 'All payments stop until you unfreeze it. You can unfreeze any time.', fr ? 'Unfreeze' : 'Freeze', false, function () { act(em, fr ? 'Unfreeze your card' : 'Freeze your card', '/api/v2/card/freeze', { frozen: !fr }, fr ? 'Card unfrozen' : 'Card frozen'); }); }
          if (a === 'lost') return em.confirmSheet('Report card lost?', 'The card is blocked straight away and cannot be unblocked. Your card balance stays safe and you can move it back or request a replacement.', 'Report lost', true, function () { act(em, 'Report your card lost', '/api/v2/card/report-lost', {}, 'Card blocked'); });
          if (a === 'physical') return em.confirmSheet('Request a physical card', 'Advance Money reviews the request and orders the card with the card partner. You will get a notification at each step.', 'Send request', false, function () { act(em, 'Request a physical card', '/api/v2/card/request', { kind: 'physical' }, 'Request sent'); });
          if (a === 'replace') return em.confirmSheet('Request a replacement', 'For a lost, blocked or damaged card. Advance Money orders it with the card partner.', 'Request replacement', false, function () { act(em, 'Request a replacement card', '/api/v2/card/request', { kind: 'replacement' }, 'Replacement requested'); });
          if (a === 'topup') {
            if (r.require_kyc && !s2.kycDone) return em.confirmSheet('Complete your KYC first', 'Adding money to the card needs your PAN, Aadhaar and selfie verified.', 'Complete KYC', false, function () { try { parent.__shell.go('#/profile/kyc'); } catch (e) { AM.post2host({ type: 'am:route', path: '/kyc' }); } });
            var room = Math.max(0, Number(r.max_balance || 0) - Number(c.balance || 0)), mx = Math.min(room, s2.wallet == null ? room : Number(s2.wallet));
            if (mx < Number(r.min_recharge || 0)) return em.toast(room < Number(r.min_recharge || 0) ? 'Your card is full (up to ' + rs(r.max_balance) + ').' : 'Your Advance Money balance is ' + rs(s2.wallet) + '. The smallest amount is ' + rs(r.min_recharge) + '.');
            return amountSheet(em, 'Add money to your card', 'From your Advance Money balance (' + rs(s2.wallet) + '). Smallest ' + rs(r.min_recharge) + ', card holds up to ' + rs(r.max_balance) + '.', 'Add money', Number(r.min_recharge || 1), mx, function (amt) { act(em, 'Add ' + rs(amt) + ' to your card', '/api/v2/card/recharge', { amount: amt, key: key() }, rs(amt) + ' added to your card'); });
          }
          if (a === 'unload') {
            if (!(c.balance > 0)) return em.toast('Your card balance is ₹0.');
            return amountSheet(em, 'Move money back', 'To your Advance Money balance. Card balance ' + rs(c.balance) + '.', 'Move money', 1, c.balance, function (amt) { act(em, 'Move ' + rs(amt) + ' back', '/api/v2/card/unload', { amount: amt, key: key() }, rs(amt) + ' moved to your balance'); });
          }
        };
      });
    };

    // limits: read-only, set by Advance Money
    em.V.limits = function () {
      var c = em.S().card;
      return em.bar('Spending limits') +
        '<div class="card" style="margin-top:12px"><div class="row"><span>Monthly card limit</span><b>' + (c.limit ? rs(c.limit) : 'No limit') + '</b></div><div class="row"><span>Monthly employer budget</span><b>' + rs(c.budget) + '</b></div><div class="row"><span>Per-transaction limit</span><b>' + (c.perTxn ? rs(c.perTxn) : 'No limit') + '</b></div><div class="row"><span>Cash withdrawal</span><b>Not allowed</b></div></div>' +
        '<div class="sec"><h2>Category limits this month</h2><div class="card">' + em.CAT.map(function (k) { var u = em.calc.used(k.id); return '<div class="row"><span>' + esc(k.n) + '</span><b>' + rs(u) + ' of ' + (k.a >= 1 ? rs(k.a) : 'No limit') + '</b></div>'; }).join('') + '</div></div>' +
        '<p class="note">Limits are set by Advance Money for your organisation. You cannot change them here. A payment over a limit is declined.</p>';
    };

    // transactions: show the decline reason
    var baseTxn = em.V.txn, baseTxnAfter = baseTxn.after;
    em.V.txn = function (p) { var h = baseTxn(p), t = em.S().txns.filter(function (x) { return x.id === p.id; })[0]; h = h.replace(/ \(sample\)/g, ''); return t && t.reason ? h.replace('<div class="row"><span class="lbl">Receipt</span>', '<div class="row"><span class="lbl">Declined because</span><b>' + esc(t.reason) + '</b></div><div class="row"><span class="lbl">Receipt</span>') : h; };
    em.V.txn.after = baseTxnAfter;
  });
})();

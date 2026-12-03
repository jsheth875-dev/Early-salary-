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
    load(em);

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

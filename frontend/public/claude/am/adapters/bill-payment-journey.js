/* Bill payments (Claude) <-> Advance Money BBPS endpoints.
 * GET /api/bbps/billers, POST /api/bbps/bill-fetch, POST /api/bbps/payments, GET /api/bbps/payments/{id};
 * history from GET /api/v2/activity/{eid}; complaints become support tickets (POST /api/v2/support/tickets);
 * saved billers and reminders: /api/v2/docs/reminders/bills.
 * The server allows fetch/pay only with a live BBPS provider (or the demo number). Without one, every category
 * shows as not available yet: no sample billers, bills or payments are ever shown to a real account. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var LIVE = !!(AM.mode && AM.mode.features && AM.mode.features.bill_payments);
  var CATMAP = { electricity: 'electricity', water: 'water', gas: 'gas', broadband: 'broadband', mobile: 'mobile_postpaid', loan: 'loan', dth: 'dth', lpg: 'lpg', landline: 'landline', fastag: 'fastag', card: 'credit_card', tax: 'tax' };
  var lastFetch = {}; // claude biller id -> {fetchId, biller, values}
  var stMap = function (s) { s = String(s || '').toLowerCase(); return /success|completed|paid/.test(s) ? 'successful' : /refund/.test(s) ? 'refunded' : /revers/.test(s) ? 'reversed' : /fail|declin/.test(s) ? 'failed' : /process/.test(s) ? 'processing' : 'pending'; };
  function saveSaved() { return AM.put('/api/v2/docs/reminders/bills', { data: { saved: store.saved } }).catch(function () {}); }

  X.api.push(function (API) {
    API.categories = function () { return Promise.resolve(CATS.map(function (c) { return { id: c.id, enabled: LIVE && !!CATMAP[c.id] }; })); };
    API.billers = function (q) {
      if (!LIVE) return Promise.resolve([]);
      var cats = q.cat === 'all' ? Object.keys(CATMAP) : [q.cat];
      return Promise.all(cats.map(function (c) {
        return AM.get('/api/bbps/billers?category=' + encodeURIComponent(CATMAP[c] || c)).then(function (r) {
          return ((r && r.billers) || []).map(function (b, i) {
            var label = (b.customer_params || ['Customer number'])[0];
            return { id: b.id, cat: c, name: b.name, state: null, popular: i < 3, methods: ['upi', 'debit', 'netbanking'], _cat: CATMAP[c] || c,
              fields: [{ id: 'cn', label: label, hint: 'As printed on your bill.', re: /^[A-Za-z0-9\-\/]{4,20}$/, err: 'Check the ' + label.toLowerCase() + '.', im: 'text' }] };
          });
        }, function () { return []; });
      })).then(function (lists) {
        var s = String(q.q || '').toLowerCase();
        return [].concat.apply([], lists).filter(function (b) { return !s || b.name.toLowerCase().indexOf(s) > -1; });
      });
    };
    API.fetchBill = function (b, v) {
      if (!LIVE) return Promise.reject({ code: 'downtime' });
      var val = Object.keys(v).map(function (k) { return v[k]; })[0] || '';
      return AM.post('/api/bbps/bill-fetch', { employee_id: AM.eid(), category: b._cat || CATMAP[b.cat] || b.cat, biller_id: b.id, biller_name: b.name, customer_params: { customer_number: val } }).then(function (r) {
        var f = (r && r.bill_fetch) || {};
        if (!f.id || !(Number(f.amount) > 0)) throw { code: 'nobill' };
        lastFetch[b.id] = { fetchId: f.id, biller: b, values: v };
        lastFetch._last = lastFetch[b.id];
        var o = { customer: f.customer_name || '', billNo: f.bill_number || f.id, amount: Number(f.amount), outstanding: Number(f.amount), gen: Date.parse(f.bill_date || f.created_at) || Date.now(), due: Date.parse(f.due_date) || Date.now() + 6 * 864e5, fee: 0 };
        if (b.cat === 'card') { o.minDue = Number(f.min_due || 0) || Math.round(o.amount * .05 / 10) * 10; o.total = o.amount; }
        return o;
      }, function (e) { throw { code: e && e.status === 503 ? 'downtime' : e && e.status === 400 ? 'invalid' : e && e.status === 0 ? 'network' : 'downtime' }; });
    };
    API.fees = function () { return Promise.resolve(0); };
    API.methods = function (pay) { return Promise.resolve([{ id: 'upi', n: 'UPI', d: 'Pay with any UPI app' }, { id: 'debit', n: 'Debit card', d: 'Authorise on your bank page' }, { id: 'netbanking', n: 'Net banking', d: 'Choose your bank' }].filter(function (m) { return (pay.methods || ['upi']).indexOf(m.id) > -1; })); };
    API.pay = function (p) {
      var f = lastFetch._last;
      if (!LIVE || !f) return Promise.reject({ code: 'downtime' });
      return AM.post('/api/bbps/payments', { employee_id: AM.eid(), bill_fetch_id: f.fetchId, biller_id: f.biller.id, biller_name: f.biller.name, category: f.biller._cat, customer_params: { customer_number: Object.keys(f.values).map(function (k) { return f.values[k]; })[0] || '' }, amount: p.amount, idempotency_key: p.key || (f.fetchId + '-pay') }).then(function (r) {
        var pay = (r && r.payment) || {};
        DB.txns.unshift({ id: pay.id, cat: p.cat, biller: p.biller, acct: p.acct, amount: p.amount, fee: 0, method: p.methodName, status: stMap(pay.status), at: Date.now(), bbps: pay.provider_ref_id || null, billNo: p.billNo, n: 0 });
        AM.receipts[pay.id] = function () { return { title: 'Bill payment · ' + p.biller, ref: pay.receipt_number || pay.provider_ref_id || pay.id, date: new Date().toLocaleString('en-IN'), status: pay.status, amount: p.amount, rows: [['Biller', p.biller], ['Account', p.acct || '-'], ['Bill number', p.billNo || '-'], ['Method', p.methodName || '-'], ['BBPS reference', pay.provider_ref_id || '-']] }; };
        return { id: pay.id, dup: !!r.idempotent };
      }, function (e) { throw { code: e && e.status === 503 ? 'downtime' : 'network', message: AM.errText(e) }; });
    };
    API.status = function (id) {
      return AM.get('/api/bbps/payments/' + encodeURIComponent(id)).then(function (r) {
        var pay = (r && r.payment) || {}, s = stMap(pay.status);
        var t = DB.txns.filter(function (x) { return x.id === id; })[0] || {};
        t.status = s; if (pay.provider_ref_id) t.bbps = pay.provider_ref_id;
        return { status: s, txn: t };
      });
    };
    API.complaint = function (id, reason, text) {
      return AM.post('/api/v2/support/tickets', { subject: 'Bill payment complaint: ' + (reason || 'issue'), category: 'Bill payment', description: (reason || '') + '. ' + (text || '') + ' (payment ' + id + ')', related_ref: id }).then(function (r) { return { id: (r.ticket && r.ticket.number) || '' }; });
    };
    API.setReminder = function (id, on) { var s = store.saved.filter(function (x) { return x.id === id; })[0]; if (s) s.reminder = !!on; return saveSaved().then(function () { return { ok: true }; }); };
    API.upcoming = function () { return Promise.resolve(store.saved.filter(function (s) { return s.amount; })); };
  });

  X.after.push(function () {
    DB.txns = []; DB.keys = {}; DB.complaints = []; store.saved = [];
    Promise.all([
      AM.get('/api/v2/activity/' + AM.eid()).catch(function () { return {}; }),
      AM.get('/api/v2/docs/reminders').catch(function () { return {}; }),
    ]).then(function (r) {
      var items = (r[0] && (r[0].items || r[0].activity)) || [];
      DB.txns = items.filter(function (a) { return a.kind === 'bill' || a.kind === 'recharge'; }).map(function (a) {
        AM.receipts[a.id] = function () { return { title: a.title, ref: a.reference || a.id, date: new Date(a.date).toLocaleString('en-IN'), status: a.status, amount: a.amount, rows: [['Category', a.category || 'Bill payment']] }; };
        return { id: a.id, cat: a.category && CATS.some(function (c) { return c.id === a.category; }) ? a.category : 'electricity', biller: a.title, acct: a.account || '', amount: Number(a.amount || 0), fee: Number(a.fee || 0), method: a.method || 'UPI', status: stMap(a.status), at: Date.parse(a.date) || Date.now(), bbps: a.reference || null, billNo: a.bill_number || '' };
      });
      var doc = ((r[1] && r[1].items) || []).filter(function (d) { return d._key === 'bills'; })[0];
      store.saved = (doc && doc.saved) || [];
      try { if (cur && (cur.name === 'home' || cur.name === 'history')) render(true); } catch (e) {}
    });
    // saving a biller after a successful payment is kept server-side too
    var push = store.saved.push;
    void push;
    setInterval(function () { var sig = JSON.stringify(store.saved); if (sig !== X._bs) { if (X._bs !== undefined) saveSaved(); X._bs = sig; } }, 3000);
  });
})();
/* Unavailable bill categories are shown clearly (not faded) with an "Unavailable" label; tapping one explains why.
   Bill payments open when the BBPS provider is live (admin switch + server provider). */
(function () {
  var X = window.AMX; if (!X || !X.live) return;
  X.after.push(function () {
    var st = document.createElement('style');
    st.textContent = '.cat.off,.cat[disabled],.cat[aria-disabled="true"]{opacity:1!important;filter:none!important;cursor:pointer}' +
      '.cat.off small{display:inline-block;margin-top:5px;padding:2px 7px;border-radius:99px;font-size:9.5px;font-weight:700;letter-spacing:.3px;text-transform:uppercase;background:rgba(212,175,119,.16);color:var(--gold-t,#9A6B1F)}';
    document.head.appendChild(st);
    var fix = function () { document.querySelectorAll('.cat.off[disabled]').forEach(function (b) { b.disabled = false; b.setAttribute('aria-disabled', 'true'); }); };
    new MutationObserver(fix).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'class'] });
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest && e.target.closest('.cat.off'); if (!b) return;
      e.preventDefault(); e.stopImmediatePropagation();
      var m = 'Bill payments for this category are not available yet. They open as soon as our bill payment (BBPS) partner is live. Nothing is charged.';
      if (typeof window.toast === 'function') window.toast(m); else alert(m);
    }, true);
  });
})();

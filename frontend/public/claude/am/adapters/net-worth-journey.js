/* Net Worth (Claude) <-> Advance Money backend.
 * Book (assets, liabilities, monthly history, profile): GET/PUT /api/v2/docs/networth/book.
 * First use imports the existing snapshot (GET /api/wallet/networth/{eid}); every change also updates that
 * snapshot (POST /api/wallet/networth) so existing screens and reports stay consistent.
 * Early Salary outstanding is shown as a read-only liability from GET /api/early-salary/history/{eid}. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var loaded = false;
  var num = function (v) { return Number(v) || 0; };
  function book() { return { assets: DB.assets.filter(function (a) { return a.src !== 'module'; }), liabs: DB.liabs.filter(function (l) { return l.src !== 'module'; }), snaps: DB.snaps, profile: DB.profile, consents: DB.consents || [] }; }
  function legacySync() {
    var A = function (c) { return DB.assets.filter(function (a) { return c.indexOf(a.cat) >= 0; }).reduce(function (s, a) { return s + num(a.value) * num(a.own || 100) / 100; }, 0); };
    var all = DB.assets.reduce(function (s, a) { return s + num(a.value) * num(a.own || 100) / 100; }, 0);
    var bank = A(['sav', 'cash', 'fd']), inv = A(['mf', 'eq', 'epf', 'ppf', 'nps', 'bond']), prop = A(['resi', 'land', 'comm', 'prop']);
    var cc = DB.liabs.filter(function (l) { return l.cat === 'cc' && l.src !== 'module'; }).reduce(function (s, l) { return s + num(l.out); }, 0);
    var loans = DB.liabs.filter(function (l) { return l.cat !== 'cc' && l.src !== 'module'; }).reduce(function (s, l) { return s + num(l.out); }, 0);
    return AM.post('/api/wallet/networth', { employee_id: AM.eid(), cash: 0, bank_balance: bank, investments: inv, property_value: prop, other_assets: Math.max(0, all - bank - inv - prop), credit_card_debt: cc, loans: loans, other_liabilities: 0 }).catch(function () {});
  }
  function save() { return AM.put('/api/v2/docs/networth/book', { data: book() }).then(function () { legacySync(); }, function () { throw { code: 'sync' }; }); }
  function esLiability() {
    return AM.get('/api/early-salary/history/' + AM.eid()).then(function (r) {
      var open = ((r && (r.history || r.requests)) || []).filter(function (h) { var s = String(h.status || ''); return /disbursed|approved|completed/.test(s) && !h.repaid && String(h.repayment_status || '') !== 'paid'; });
      var out = open.reduce(function (s, h) { return s + num(h.next_due_amount || h.repayment_total_amount || h.total_repayment_amount); }, 0);
      return out > 0 ? [ml({ id: 'es-live', cat: 'es', lender: 'Early Salary', out: out, src: 'module' })] : [];
    }, function () { return []; });
  }
  function load() {
    return Promise.all([AM.get('/api/v2/docs/networth'), esLiability()]).then(function (r) {
      var b = ((r[0] && r[0].items) || [])[0];
      var es = r[1];
      if (b) { DB.assets = b.assets || []; DB.liabs = (b.liabs || []).concat(es); DB.snaps = b.snaps || []; DB.profile = b.profile || {}; DB.consents = b.consents || []; DB.sample = false; snap(); return true; }
      return AM.get('/api/wallet/networth/' + AM.eid()).then(function (x) {
        var s = (x && x.snapshot) || null;
        DB.assets = []; DB.liabs = es; DB.snaps = []; DB.profile = {}; DB.consents = []; DB.sample = false;
        if (s) {
          if (num(s.bank_balance) + num(s.cash)) DB.assets.push(mk({ cat: 'sav', name: 'Bank and cash', value: num(s.bank_balance) + num(s.cash) }));
          if (num(s.investments)) DB.assets.push(mk({ cat: 'mf', name: 'Investments', value: num(s.investments) }));
          if (num(s.property_value)) DB.assets.push(mk({ cat: 'resi', name: 'Property', value: num(s.property_value) }));
          if (num(s.other_assets)) DB.assets.push(mk({ cat: 'veh', name: 'Vehicles and other assets', value: num(s.other_assets) }));
          if (num(s.loans)) DB.liabs.push(ml({ cat: 'pers', lender: 'Loans', out: num(s.loans) }));
          if (num(s.credit_card_debt)) DB.liabs.push(ml({ cat: 'cc', lender: 'Credit cards', out: num(s.credit_card_debt) }));
        }
        snap();
        return DB.assets.length || DB.liabs.filter(function (l) { return l.src !== 'module'; }).length ? save().then(function () { return true; }) : true;
      }, function () { DB.assets = []; DB.liabs = es; DB.snaps = []; DB.sample = false; snap(); return true; });
    });
  }
  X.api.push(function (API) {
    var o = {};
    ['saveAsset', 'delAsset', 'saveLiab', 'delLiab', 'profile', 'wipe'].forEach(function (k) { o[k] = API[k]; });
    API.load = function () { if (loaded) return Promise.resolve(true); return load().then(function (x) { loaded = true; return x; }, function () { throw { code: 'network' }; }); };
    ['saveAsset', 'delAsset', 'saveLiab', 'delLiab', 'profile'].forEach(function (k) {
      API[k] = function (v) { return o[k](v).then(function (r) { return save().then(function () { return r; }); }); };
    });
    API.wipe = function () { return o.wipe().then(function () { return AM.del('/api/v2/docs/networth/book').catch(function () {}).then(function () { legacySync(); return true; }); }); };
    // this module's own lock screen is skipped for real accounts: the app lock (mPIN / fingerprint) protects the
    // session. No biometric result is ever simulated.
    API.bio = function () { return Promise.reject({ code: 'bio' }); };
  });
  X.after.push(function () {
    // never show the prototype's sample wealth to a real account
    DB.assets = []; DB.liabs = []; DB.snaps = []; DB.profile = {}; DB.sample = false;
    var LK = AM.lock, guarded = LK && (LK.supported || LK.native);
    if (!guarded) {
      try { store.locked = false; } catch (e) {}
      setTimeout(function () { try { if (cur && cur.name === 'lock') { stack = []; go('dash'); } } catch (e) {} }, 0);
      return;
    }
    // locked view: unlock with the app PIN or the device biometric (am/lock.js)
    var baseLockAfter = V.lock && V.lock.after;
    V.lock.after = function (root) {
      if (baseLockAfter) try { baseLockAfter(root); } catch (e) {}
      var open = function () { LK.verify('Unlock your wealth view').then(function () { try { store.locked = false; } catch (e) {} stack = []; go('dash'); }, function () {}); };
      ['#bi', '#pi'].forEach(function (k) { var b = root.querySelector(k); if (b) b.onclick = open; });
      var bi = root.querySelector('#bi'); if (bi) bi.textContent = 'Unlock';
      var pi = root.querySelector('#pi'); if (pi) pi.style.display = 'none';
      var ld = root.querySelector('#ld'); if (ld) ld.textContent = 'Use your app PIN' + (LK.native || LK.bioOn() ? ' or your fingerprint / face.' : '.');
    };
  });
})();

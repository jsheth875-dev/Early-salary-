/* Tax Planner (Claude) <-> Advance Money backend. Calculations run on the device (the module's tax engine).
 * The user's inputs, salary-structure comparisons and saved reports are the user's record in
 * /api/v2/docs/tax/planner. Real accounts start empty (no sample salary); the monthly salary on record
 * is never filled in for them.
 * Share links and document reading (OCR) are not connected. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var loaded = false, last = '';
  function snapshot() { return { I: store.I, S: store.S, P: store.P, reports: store.reports, ins: store.ins }; }
  function save() { var sig = JSON.stringify(snapshot()); if (sig === last) return Promise.resolve(); last = sig; return AM.put('/api/v2/docs/tax/planner', { data: JSON.parse(sig) }).catch(function () { last = ''; }); }
  X.api.push(function (API) {
    API.load = function () {
      if (loaded) return Promise.resolve(true);
      return AM.get('/api/v2/docs/tax').then(function (r) {
        var d = ((r && r.items) || []).filter(function (x) { return x._key === 'planner'; })[0];
        if (d) { store.I = d.I || {}; store.S = d.S || { tab: 'A', A: {}, B: {} }; store.P = d.P || {}; store.reports = d.reports || []; store.ins = d.ins || {}; }
        store.sample = false; loaded = true; last = JSON.stringify(snapshot());
        return true;
      }, function () { throw { code: 'network' }; });
    };
    API.save = function (rep) { store.reports.unshift(rep); return save().then(function () { return rep; }); };
    API.link = function () { return Promise.reject({ code: 'share', message: 'Share links are not available yet. Download the report and share it from your device.' }); };
    API.revoke = function () { return Promise.resolve(null); };
    API.ocr = function () { return Promise.reject({ code: 'ocr' }); };
  });
  X.after.push(function () {
    try { seed('empty'); store.sample = false; } catch (e) {}
    setInterval(function () { if (loaded) save(); }, 4000);
    window.addEventListener('pagehide', function () { if (loaded) save(); });
  });
})();

/* HDFC Bank PIXEL (Claude) <-> Advance Money backend (referral model; HDFC Bank decides everything).
 * POST /api/v2/pixel/referral (consent + 30-day dedupe on the server), GET /api/v2/pixel/applications,
 * POST /api/v2/pixel/applications/{id}/status (user-reported status). Consents are recorded with the referral.
 * The admin "pixel" switch is enforced by the server. No bank decision is ever shown unless the user reports it. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var apps = [];
  function load() {
    return AM.get('/api/v2/pixel/applications').then(function (r) {
      apps = ((r && r.applications) || []).slice().sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
      store.leads = apps.map(function (a) { return { ref: a.reference, id: a.id, product: a.product, network: a.network, model: 'referral', at: Date.parse(a.created_at) || Date.now(), status: a.status }; });
      var cur0 = apps[0];
      if (cur0) { store.lead = store.leads[0]; store.events = (cur0.events || []).map(function (e) { return { s: e.s, at: Date.parse(e.at) || Date.now(), src: e.src || 'This app' }; }); store.feed = true; }
      return true;
    });
  }
  X.api.push(function (API) {
    API.load = function () { return load().catch(function () { throw { code: 'network' }; }); };
    API.saveConsent = function (c) { store.consents.unshift(c); return Promise.resolve(c); }; // recorded with the referral below
    API.createLead = function (o) {
      return AM.post('/api/v2/pixel/referral', { product: o.product, network: o.network || 'RuPay', consents: { share_details: true, contact: true, terms: true }, eligibility: (store.elig && store.elig.v) || {}, force: !!o.force }).then(function (r) {
        var a = r.application || {};
        apps.unshift(a);
        var lead = { ref: a.reference, id: a.id, product: a.product, network: a.network, model: 'referral', source: 'in-app', at: Date.now(), status: a.status, consent: o.consentId };
        store.leads.unshift(lead); store.events = [{ s: 'initiated', at: Date.now(), src: 'This app' }]; store.feed = true;
        if (r.official_url) CFG.officialUrl = r.official_url;
        return lead;
      }, function (e) {
        if (e && e.status === 409) { var m = /\((ARH-PX-[A-Z0-9]+)\)/.exec(AM.errText(e)); throw { code: 'duplicate', ref: m && m[1] }; }
        if (e && e.status === 403) throw { code: 'api', message: 'PIXEL is not available for your account.' };
        throw { code: e && e.status === 0 ? 'network' : 'api' };
      });
    };
    API.submit = function () { return Promise.reject({ code: 'api' }); }; // the app refers you to HDFC Bank; it does not submit applications
    API.feed = function () { return load().then(function () { return store.events.length ? store.events : null; }); };
  });
  X.after.push(function () {
    store.leads = []; store.events = []; store.feed = false; store.seen = {}; store.lead = null; store.consents = [];
    try { CFG.model = 'referral'; } catch (e) {}
    // the prototype's "Development preview" notes are replaced by the real referral disclosure
    var fix = function (root) {
      (root || document).querySelectorAll('.ban').forEach(function (b) {
        if (/^\s*Development preview/.test(b.textContent || '') && !b.dataset.am) {
          b.dataset.am = '1';
          b.innerHTML = '<b>Referral to HDFC Bank.</b> HDFC Bank Limited is the card issuer and decides every application. Advance Money records your referral and consent, and you apply on the official HDFC Bank page.';
        }
      });
    };
    fix(); new MutationObserver(function () { fix(); }).observe(document.body, { childList: true, subtree: true });
  });
})();

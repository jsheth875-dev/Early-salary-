/* Theme switch: no page-transition snapshots. They capture every open screen at once and can crash a phone
 * WebView (the page then reloads and asks to sign in). The plain fade is used instead. */
try { Object.defineProperty(document, 'startViewTransition', { value: undefined, configurable: true }); } catch (e) {}
/* Advance Money host core for the Claude app shell.
 * Owns: backend URL, session (shared with the Expo app: localStorage auth_token / user), demo detection
 * (server decides: GET /api/v2/me/mode), real API calls, logout, receipts (Advance Money stamped document)
 * and shell events. Modules read it as parent.AM (see bridge.js). No business data is ever invented here. */
(function () {
  'use strict';
  var Q = new URLSearchParams(location.search);
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  var apiParam = Q.get('api');
  if (apiParam) ls('am_api', apiParam);
  var API_BASE = (ls('am_api') || (location.port === '8081' || location.port === '8082' ? location.protocol + '//' + location.hostname + ':8001' : location.origin)).replace(/\/$/, '');

  function token() { var t = ls('auth_token'); if (!t) return ''; try { var j = JSON.parse(t); if (typeof j === 'string') return j; } catch (e) {} return t; }
  function user() { try { return JSON.parse(ls('user') || 'null') || {}; } catch (e) { return {}; } }

  function ApiError(status, detail) { this.status = status; this.detail = detail; this.message = typeof detail === 'string' ? detail : 'Request failed (' + status + ')'; }
  function call(method, path, body, opt) {
    opt = opt || {};
    var headers = { 'Accept': 'application/json' };
    var t = token(); if (t) headers.Authorization = 'Bearer ' + t;
    if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    // a request that hangs ends after 25 s with a clear message instead of leaving a screen loading forever
    var ctl = window.AbortController ? new AbortController() : null, tm = ctl ? setTimeout(function () { ctl.abort(); }, opt.timeout || 25000) : 0;
    return fetch(API_BASE + path, { method: method, headers: headers, signal: ctl ? ctl.signal : undefined, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) })
      .then(function (r) {
        clearTimeout(tm);
        return r.text().then(function (txt) {
          var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = txt; }
          // 8-hour login expired: renew it with the saved login (90 days) and repeat the request once;
          // only if that fails is the person asked to sign in again
          if (r.status === 401 && !opt.noAuthRedirect && !opt.retried && t) {
            return AM.refresh().then(function () { return call(method, path, body, Object.assign({}, opt, { retried: true })); },
              function () { AM.expired(); throw new ApiError(401, j && j.detail !== undefined ? j.detail : j); });
          }
          if (r.status === 401 && !opt.noAuthRedirect) AM.expired();
          if (!r.ok) throw new ApiError(r.status, j && j.detail !== undefined ? j.detail : j);
          return j;
        });
      }, function () { clearTimeout(tm); throw new ApiError(0, 'Could not reach the server. Check your connection and try again.'); });
  }
  var refreshing = null;

  var AM = window.AM = {
    version: '1.0.0',
    brand: 'Advance Money',
    apiBase: API_BASE,
    token: token,
    user: user,
    eid: function () { return user().employee_id || ''; },
    get: function (p, o) { return call('GET', p, undefined, o); },
    post: function (p, b, o) { return call('POST', p, b === undefined ? {} : b, o); },
    put: function (p, b, o) { return call('PUT', p, b === undefined ? {} : b, o); },
    patch: function (p, b, o) { return call('PATCH', p, b === undefined ? {} : b, o); },
    del: function (p, o) { return call('DELETE', p, undefined, o); },
    errText: function (e, f) { return (e && typeof e.detail === 'string' && e.detail) || (e && e.message) || f || 'Something went wrong. Please try again.'; },
    demo: false,
    mode: { enabled: {}, features: {} },
    feature: function (k) { return !AM.mode.enabled || AM.mode.enabled[k] !== false; },
    native: !!window.ReactNativeWebView,
    post2host: function (msg) { try { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); else if (window.parent !== window) window.parent.postMessage(msg, location.origin); } catch (e) {} },
    cache: {},
    once: function (key, ms, fn) { var c = AM.cache[key]; if (c && Date.now() - c.at < ms) return c.p; var p = fn(); AM.cache[key] = { at: Date.now(), p: p }; p.catch(function () { delete AM.cache[key]; }); return p; },
    bust: function (prefix) { Object.keys(AM.cache).forEach(function (k) { if (!prefix || k.indexOf(prefix) === 0) delete AM.cache[k]; }); },
  };

  AM.persistSession = function (u, t, refresh) {
    ls('auth_token', t); ls('user', JSON.stringify(u || {}));
    if (refresh) ls('advance_pay_refresh_token', refresh);
    try { sessionStorage.setItem('arham.session', JSON.stringify({ exp: Date.now() + 12 * 3600e3 })); } catch (e) {}
    AM.post2host({ type: 'am:session', user: u, token: t, refresh: refresh || null });
    return AM.loadMode();
  };
  /* renew the session with the saved login; one renewal at a time, shared by all waiting requests */
  AM.refresh = function () {
    if (refreshing) return refreshing;
    var rt = ls('advance_pay_refresh_token');
    if (!rt) return Promise.reject(new ApiError(401, 'No saved login'));
    var tok0 = token();
    refreshing = call('POST', '/api/refresh-session', { refresh_token: rt }, { noAuthRedirect: true }).then(function (r) {
      if (!r || !r.token) throw new ApiError(401, 'Saved login is not valid');
      if (token() !== tok0 && token()) return true; // signed in again meanwhile
      AM.persistSession(r.user || user(), r.token, r.refresh_token || rt);
      return true;
    });
    refreshing.then(function () { refreshing = null; }, function () { refreshing = null; });
    return refreshing;
  };
  AM.expired = function () {
    if (AM._expiring) return; AM._expiring = true;
    try { sessionStorage.removeItem('arham.session'); } catch (e) {}
    AM.post2host({ type: 'am:expired' });
    setTimeout(function () { AM._expiring = false; if (window.__shell) window.__shell.openGate(); }, 50);
  };
  AM.logout = function () {
    var t = token();
    if (t) call('POST', '/api/logout', {}, { noAuthRedirect: true }).catch(function () {});
    ls('auth_token', null); ls('user', null); ls('advance_pay_refresh_token', null);
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('am_home_') === 0) localStorage.removeItem(k); }); } catch (e) {}
    try { sessionStorage.removeItem('arham.session'); } catch (e) {}
    AM.bust(); AM.demo = false;
    AM.post2host({ type: 'am:logout' });
  };
  /* open an external https page (DigiLocker...): the phone app opens it in the browser, the web app in a new tab */
  AM.openUrl = function (url) {
    if (window.ReactNativeWebView) { AM.post2host({ type: 'am:open-url', url: url }); return true; }
    var w = window.open(url, '_blank', 'noopener'); if (!w) location.href = url; return true;
  };
  AM.lenderName = function () { var l = (AM.mode && AM.mode.lender) || {}; return l.name || 'our RBI-registered lending partner'; };
  AM.lenderType = function () { var l = (AM.mode && AM.mode.lender) || {}; return l.type || 'RBI-registered NBFC'; };
  AM.loadMode = function () {
    if (!token()) { AM.demo = false; return Promise.resolve(); }
    return call('GET', '/api/v2/me/mode', undefined, { noAuthRedirect: true }).then(function (m) {
      AM.demo = false; /* no demo mode: every account sees its real data */ AM.mode = { enabled: (m && m.enabled) || {}, features: (m && m.features) || {}, lender: (m && m.lender) || {} };
    }, function (e) {
      AM.demo = false;
      // expired 8-hour login: renew with the saved login; only an invalid saved login signs the person out
      var drop = function () { ls('auth_token', null); try { sessionStorage.removeItem('arham.session'); } catch (x) {} };
      if (e && e.status === 401 && !AM._modeRenewed) { AM._modeRenewed = true; return AM.refresh().then(function () { return AM.loadMode(); }, drop); }
      if (e && e.status === 401) drop();
    });
  };

  /* A signed-in Expo session opens straight into the app (no second login). */
  if (token()) { try { sessionStorage.setItem('arham.session', JSON.stringify({ exp: Date.now() + 12 * 3600e3 })); } catch (e) {} }
  AM.ready = AM.loadMode();
  /* signed out: wake the server while the sign-in screen shows, so sending the code is quick */
  if (!token()) { try { fetch(API_BASE + '/api/', { method: 'GET', cache: 'no-store' }).catch(function () {}); } catch (e) {} }
  /* New screens after a website deploy: version.json changes with every deploy. When the app comes back to the
   * screen after a minute or more away and a newer version is out, it reloads once to the new screens (the
   * saved login is kept; the app PIN is asked as usual). Nothing is lost mid-way: it never reloads while in use. */
  (function () {
    var boot = null, checked = 0, hiddenAt = 0, newer = false;
    function check() {
      if (Date.now() - checked < 5 * 60 * 1000) return Promise.resolve(newer);
      checked = Date.now();
      return fetch('/claude/version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j || !j.v || j.v === 'dev') return newer;
          if (boot === null) {
            boot = j.v;
            // The screens are served from the phone's saved copy first (fast start) and refreshed in the background.
            // If this start used an older copy than the latest deploy, reload once, straight away if nothing has been
            // touched yet (otherwise the next time the app comes back), so the new screens are used.
            var seen = null; try { seen = localStorage.getItem('am_web_v'); localStorage.setItem('am_web_v', j.v); } catch (e) {}
            if (seen && seen !== j.v) {
              newer = true;
              setTimeout(function () { if (!touched && !AM.__touched) { try { sessionStorage.setItem('am_updated', '1'); } catch (e) {} location.reload(); } }, 1500);
            }
          } else if (j.v !== boot) newer = true;
          return newer;
        }, function () { return newer; });
    }
    var touched = false;
    ['pointerdown', 'keydown'].forEach(function (t) { window.addEventListener(t, function () { touched = true; }, { capture: true, once: true }); });
    AM.webVersion = function () { return boot; };
    check();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      var away = hiddenAt && Date.now() - hiddenAt > 60 * 1000;
      check().then(function (n) { if (n && away) { try { sessionStorage.setItem('am_updated', '1'); } catch (e) {} location.reload(); } });
    });
  })();

  /* ---------- receipts: Advance Money stamped document (print / save as PDF) ---------- */
  function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
  // the Advance Money logo, embedded in every receipt (works in print, PDF and the downloaded file)
  var LOGO = location.origin + '/claude/am/logo.png';
  AM.logoData = function () { return LOGO; };
  try {
    fetch('/claude/am/logo.png').then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) {
      if (!b) return; var fr = new FileReader(); fr.onload = function () { LOGO = String(fr.result || LOGO); }; fr.readAsDataURL(b);
    }).catch(function () {});
  } catch (e) {}
  AM.receipt = function (r) {
    // r: {title, ref, date, status, rows:[[label,value]], amount, note}
    var u = user();
    var st = String(r.status || 'Recorded');
    var ok = /success|paid|approved|disbursed|completed|submitted|recorded|verified/i.test(st);
    var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(r.title || 'Receipt') + ' — Advance Money</title>' +
      '<style>@page{size:A4;margin:18mm}body{font:14px/1.5 Inter,system-ui,sans-serif;color:#101C17;margin:0;padding:28px;background:#fff}' +
      '.hd{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #046A4D;padding-bottom:14px}' +
      '.lg{display:flex;align-items:center;gap:10px}.mk{width:44px;height:44px;border-radius:12px;display:block;box-shadow:0 2px 8px rgba(4,106,77,.25)}' +
      '.wm{position:fixed;inset:0;display:grid;place-items:center;pointer-events:none;z-index:0}.wm img{width:46%;opacity:.05}body>*{position:relative;z-index:1}' +
      '.bn{font:700 20px Sora,Inter,sans-serif;color:#003D2B}.sb{font-size:11px;color:#566A5F}h1{font:600 18px Sora,Inter,sans-serif;margin:22px 0 4px}' +
      '.amt{font:700 32px Sora,Inter,sans-serif;color:#046A4D;margin:6px 0 16px}table{width:100%;border-collapse:collapse}td{padding:9px 0;border-bottom:1px solid #E5ECE8;vertical-align:top}td:last-child{text-align:right;font-weight:600}' +
      '.stamp{position:relative;margin:28px 0 0 auto;width:170px;height:170px;border-radius:50%;border:4px double ' + (ok ? '#046A4D' : '#B45F06') + ';color:' + (ok ? '#046A4D' : '#B45F06') + ';display:grid;place-items:center;text-align:center;transform:rotate(-12deg);opacity:.85}' +
      '.stamp b{font:800 15px Sora,Inter,sans-serif;letter-spacing:1px;display:block}.stamp i{font-style:normal;font-size:10px;letter-spacing:2px;display:block}.stamp s{text-decoration:none;font:700 18px Sora,Inter,sans-serif;display:block;margin:4px 0}' +
      '.ft{margin-top:26px;font-size:11px;color:#566A5F;border-top:1px solid #E5ECE8;padding-top:10px}.pr{margin-top:18px}@media print{.pr{display:none}}' +
      'button{font:600 14px Inter,sans-serif;background:#046A4D;color:#fff;border:0;border-radius:99px;padding:12px 22px;cursor:pointer}</style></head><body>' +
      '<div class="wm" aria-hidden="true"><img src="' + LOGO + '" alt=""></div>' +
      '<div class="hd"><div class="lg"><img class="mk" src="' + LOGO + '" alt="Advance Money"><div><div class="bn">Advance Money</div><div class="sb">Official transaction receipt</div></div></div>' +
      '<div class="sb">Generated ' + esc(new Date().toLocaleString('en-IN')) + '</div></div>' +
      '<h1>' + esc(r.title || 'Receipt') + '</h1>' + (r.amount != null ? '<div class="amt">₹' + esc(Number(r.amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })) + '</div>' : '') +
      '<table>' + [['Customer', u.name || '—'], ['Reference', r.ref || '—'], ['Date', r.date || '—'], ['Status', st]].concat(r.rows || []).map(function (x) { return '<tr><td>' + esc(x[0]) + '</td><td>' + esc(x[1]) + '</td></tr>'; }).join('') + '</table>' +
      '<div class="stamp"><div><i>ADVANCE MONEY</i><s>' + esc(ok ? 'VERIFIED' : st.toUpperCase().slice(0, 12)) + '</s><b>' + esc(new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()) + '</b><i>ELECTRONIC STAMP</i></div></div>' +
      '<div class="ft">' + esc(r.note || 'This is a computer-generated receipt from Advance Money and does not need a physical signature. Amounts and status are as recorded by our systems and partners at the time of generation.') + '</div>' +
      '<div class="pr"><button onclick="window.print()">Download / print PDF</button></div></body></html>';
    var w = window.open('', '_blank');
    if (w) { w.document.open(); w.document.write(html); w.document.close(); }
    else { var b = new Blob([html], { type: 'text/html' }); var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'advance-money-receipt-' + (r.ref || Date.now()) + '.html'; a.click(); }
    return true;
  };

  /* ---------- modules: connected to the backend vs served by the app (live accounts) ----------
     A module listed false here is opened as the app's own screen for real accounts, so no prototype data
     is ever shown. The demo number always gets the full prototype. */
  AM.CONNECTED = { home: true, early: true, profile: true, calc: true, goals: true, networth: true, bills: true, insurance: true, documents: true, tax: true, cards: true, expense: true };
  AM.APP_ROUTE = { bills: '/pay', goals: '/goal-tracker', insurance: '/my-insurance', documents: '/document-locker', networth: '/networth-calculator', tax: '/tax-calculator', cards: '/my-card', expense: '/expense-history' };
  AM.redirect = function (r) {
    if (AM.demo || !r || !r.m || AM.CONNECTED[r.m] !== false) return false;
    var path = AM.APP_ROUTE[r.m]; if (!path) return false;
    if (r.m === 'bills' && r.p && r.p.cat) path += '?cat=' + encodeURIComponent(r.p.cat);
    AM.post2host({ type: 'am:route', path: path });
    return true;
  };
  /* destinations that live in the app (not in the Claude modules) */
  AM.HOST = { vehicle: '/my-vehicle', vehicles: '/my-vehicle', vouchers: '/vouchers', 'group-health': '/group-health', conveyance: '/conveyance-history', travel: '/travel-request', approvals: '/my-approvals', kyc: '/kyc' };

  /* ---------- shell events handled by the host (return true = handled) ---------- */
  AM.receipts = {}; // modules register receipt builders by ref
  AM.onEvent = function (name, d, from, sh) {
    switch (name) {
      case 'receipt:download': case 'receipt:share': {
        if (d && d.bytes) return true; // the screen already made the receipt file (with the Advance Money logo)
        var b = d && (AM.receipts[d.id] || AM.receipts[d.ref]);
        if (b) { AM.receipt(typeof b === 'function' ? b() : b); return true; }
        if (d && d.receipt) { AM.receipt(d.receipt); return true; }
        sh.toast('Receipt is not available for this item yet.'); return true;
      }
      case 'legal:open': {
        var map = { terms: '/terms-conditions', privacy: '/privacy-policy' };
        var doc = d && d.doc;
        if (map[doc]) { window.open(map[doc], '_blank'); return true; }
        if (AM.onLegal && AM.onLegal(doc, d)) return true;
        return false;
      }
      case 'auth:logout': return false; // shell logout() calls AM.logout()
      case 'nav:go': if (d && AM.HOST[d.id]) { AM.post2host({ type: 'am:route', path: AM.HOST[d.id] }); return true; } return false;
      default: return false;
    }
  };
})();

/* Tell the phone app which mode (light / dark) the screens are in, so its lock screen (mPIN / fingerprint)
   opens in the same mode after the app was left. */
(function () {
  var AM = window.AM; if (!AM || !window.ReactNativeWebView) return;
  var last = '';
  function send() {
    var t = document.documentElement.getAttribute('data-theme');
    if ((t === 'light' || t === 'dark') && t !== last) { last = t; AM.post2host({ type: 'am:theme', theme: t }); }
  }
  window.addEventListener('theme:changed', function () { setTimeout(send, 0); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', send); else send();
  setTimeout(send, 1500);
})();

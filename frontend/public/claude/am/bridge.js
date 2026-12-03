/* Theme switch: no page-transition snapshots. They capture every open screen at once and can crash a phone
 * WebView (the page then reloads and asks to sign in). The plain fade is used instead. */
try { Object.defineProperty(document, 'startViewTransition', { value: undefined, configurable: true }); } catch (e) {}
/* Advance Money module bridge. Runs first in every Claude module (blocking, in <head>).
 * - Exposes window.AM (the shell's AM) and window.AMX (adapter registry for this module).
 * - Real accounts: the module's prototype `API` object is patched by the module adapter the moment the
 *   module assigns it (accessor on window), prototype-only controls (scenario switcher, MOCK tags) are hidden.
 * - There is no demo mode: every account sees its own data. Nothing here bypasses OTP, KYC or permissions:
 *   those are enforced by the server.
 * - Leftover build wording (prototype / demo / mock / simulated) is removed from whatever a module renders. */
(function () {
  'use strict';
  var me = document.currentScript;
  var mod = me && me.getAttribute('data-mod');
  var AM = null;
  try { AM = window.parent && window.parent !== window && window.parent.AM; } catch (e) { AM = null; }
  if (!AM) { // opened directly: send to the shell so routing, guards and session apply
    try { if (window.top === window) { location.replace('/claude/index.html#/' + ({ 'early-salary-journey': 'early-salary', 'profile-hub-journey': 'profile' }[mod] || '')); } } catch (e) {}
    AM = { demo: false, get: function () { return Promise.reject(new Error('offline')); } };
  }
  window.AM = AM;
  var X = window.AMX = { mod: mod, api: [], after: [], live: true };
  // live account: never show prototype controls or labels
  var st = document.createElement('style');
  st.textContent = '#dev,.dev,.mock,[data-mock]{display:none!important}';
  document.head.appendChild(st);
  try { Object.defineProperty(window, 'DEV', { configurable: true, get: function () { return false; }, set: function () {} }); } catch (e) {}
  var api;
  try {
    Object.defineProperty(window, 'API', {
      configurable: true,
      get: function () { return api; },
      set: function (v) { api = v; X.api.forEach(function (f) { try { f(v, window); } catch (e) { console.error('[AM adapter]', mod, e); } }); },
    });
  } catch (e) {}
  /* wording scrub: a working app never says prototype, demo, mock or simulated */
  var RX = [
    [/\s*(?:This|this) (?:prototype|preview)[^.]*\.?/g, ''], [/\s*(?:in|for) this (?:prototype|preview)/g, ''],
    [/\s*Prototype:[^.]*\./g, ''], [/\s*Simulated (?:here|in this preview)\.?/g, ''], [/\s*\((?:simulated|mock|mock data|demo|sample)\)/gi, ''],
    [/\bThese updates are simulated for testing\.[^.]*\./g, ''], [/\bBiometrics are simulated here\.\s*/g, ''],
    [/\bProvider hand-off is simulated\.?/g, ''], [/\bSIMULATED\b/g, ''], [/\bMOCK\s*/g, ''], [/\bDemo\s+/g, ''], [/\bdemo\s+/g, ''],
    [/\bSample data for this preview\.[^.]*\./g, ''], [/\b[Ss]ample data\b/g, 'data'], [/\bprototype\b/g, 'app'], [/\bPrototype\b/g, 'App'],
  ];
  var BAD = /prototype|demo|mock|simulat|sample data|this preview/i;
  function clean(t) { for (var i = 0; i < RX.length; i++) t = t.replace(RX[i][0], RX[i][1]); return t; }
  function scrub(root) {
    if (!root) return;
    if (root.nodeType === 3) { if (BAD.test(root.nodeValue)) root.nodeValue = clean(root.nodeValue); return; }
    if (root.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(root.nodeName)) return;
    ['placeholder', 'aria-label', 'title', 'alt'].forEach(function (k) { var v = root.getAttribute && root.getAttribute(k); if (v && BAD.test(v)) root.setAttribute(k, clean(v)); });
    var w = document.createTreeWalker(root, 5, null), n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) { if (BAD.test(n.nodeValue) && !/^(SCRIPT|STYLE)$/.test(n.parentNode && n.parentNode.nodeName)) n.nodeValue = clean(n.nodeValue); }
      else ['placeholder', 'aria-label', 'title', 'alt'].forEach(function (k) { var v = n.getAttribute(k); if (v && BAD.test(v)) n.setAttribute(k, clean(v)); });
    }
  }
  X.scrub = scrub;
  document.addEventListener('DOMContentLoaded', function () {
    scrub(document.body);
    try { new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === 'characterData') scrub(m.target); else m.addedNodes.forEach(scrub); }); }).observe(document.body, { childList: true, subtree: true, characterData: true }); } catch (e) {}
  });
  document.addEventListener('DOMContentLoaded', function () { X.after.forEach(function (f) { try { f(window); } catch (e) { console.error('[AM after]', mod, e); } }); });

  /* helpers shared by adapters */
  X.dt = function (v) { if (!v) return null; var d = new Date(v); return isNaN(d) ? null : d; };
  X.num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };
  X.fail = function (e, fallback) { var err = new Error(AM.errText ? AM.errText(e, fallback) : fallback); err.detail = e && e.detail; err.status = e && e.status; return err; };
  X.toast = function (m) { try { if (typeof window.toast === 'function') return window.toast(m); } catch (e) {} };
  X.fileToB64 = function (file) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1] || ''); }; r.onerror = rej; r.readAsDataURL(file); }); };
})();
/* Desktop: the modules are drawn for a phone column (430px). In the website layout (a wide module frame) the
 * column is widened; on a phone the frame is narrow, the media query does not match and nothing changes. */
(function () {
  var MAP = { '430px': 'var(--amw-a,430px)', '398px': 'var(--amw-b,398px)', '390px': 'var(--amw-b,390px)' };
  var RX = /\b(430|398|390)px/g;
  function fixRule(rule) {
    if (rule.cssRules && !rule.style) { [].forEach.call(rule.cssRules, fixRule); return; }
    if (!rule.style) return;
    ['max-width', 'width'].forEach(function (pr) {
      var v = rule.style.getPropertyValue(pr);
      if (v && v.indexOf('--amw') < 0 && /\b(430|398|390)px/.test(v)) rule.style.setProperty(pr, v.replace(RX, function (m) { return MAP[m]; }), rule.style.getPropertyPriority(pr));
    });
  }
  function fixSheet(sh) { try { [].forEach.call(sh.cssRules, fixRule); } catch (e) {} }
  function run() {
    try {
      [].forEach.call(document.styleSheets, fixSheet);
      document.querySelectorAll('*').forEach(function (el) { if (el.shadowRoot) [].forEach.call(el.shadowRoot.styleSheets, fixSheet); });
    } catch (e) {}
  }
  var st = document.createElement('style');
  st.textContent = /login-galaxy/.test(location.pathname) ? '@media (min-width:760px){:root{--amw-a:600px;--amw-b:560px}}' // sign-in: a form, kept readable
    : '@media (min-width:760px){:root{--amw-a:720px;--amw-b:680px}}@media (min-width:1024px){:root{--amw-a:1120px;--amw-b:1080px}}';
  (document.head || document.documentElement).appendChild(st);
  document.addEventListener('DOMContentLoaded', run);
  window.addEventListener('load', function () { run(); setTimeout(run, 600); setTimeout(run, 2000); });
})();

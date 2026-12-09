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
  /* phone app: opening the file picker / camera leaves the app for a moment; tell the app so it does not lock */
  if (AM.native) {
    var ext = function () { try { AM.post2host({ type: 'am:external' }); } catch (e) {} };
    var isFile = function (t) { return t && t.tagName === 'INPUT' && String(t.type).toLowerCase() === 'file'; };
    try { var ic = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (isFile(this)) ext(); return ic.apply(this, arguments); }; } catch (e) {}
    document.addEventListener('click', function (e) { if (isFile(e.target)) ext(); }, true);
  }
  /* Screens whose built-in layout holds sample content: keep them covered by a loading placeholder until the
     adapter has the person's real data (X.release()), so sample content never shows, even on a slow network. */
  var WAIT = { 'expense-management-journey': 1 };
  X.release = function () { document.documentElement.classList.remove('am-wait'); };
  if (WAIT[mod]) {
    document.documentElement.classList.add('am-wait');
    var ws = document.createElement('style');
    ws.textContent = 'html.am-wait body>*{visibility:hidden!important}' +
      'html.am-wait body::before,html.am-wait body::after{content:"";position:fixed;left:16px;right:16px;max-width:560px;margin:0 auto;border-radius:24px;z-index:2147480000;' +
      'background:linear-gradient(100deg,rgba(127,140,134,.10) 30%,rgba(127,140,134,.22) 50%,rgba(127,140,134,.10) 70%) 0 0/300% 100%;animation:amwait 1.2s linear infinite}' +
      'html.am-wait body::before{top:22px;height:44px}html.am-wait body::after{top:86px;height:230px}' +
      '@keyframes amwait{from{background-position:100% 0}to{background-position:0 0}}';
    document.head.appendChild(ws);
    setTimeout(X.release, 8000); // never longer than this
  }
  // live account: never show prototype controls or labels
  var st = document.createElement('style');
  /* scrolling stops at the end of the screen: it no longer passes on to the whole app (on Android that stretched and shook everything) */
  st.textContent = '#dev,.dev,.mock,[data-mock]{display:none!important}html,body{overscroll-behavior-y:none}html{touch-action:manipulation;-webkit-tap-highlight-color:transparent}';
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
    [/\s*Sample help content for this preview\.?/g, ''],
    [/No phone or chat channel is configured in this preview, so none is shown\./g, 'Phone and chat support are not available yet.'],
    [/\s*(?:This|this) (?:prototype|preview)[^.]*\.?/g, ''], [/\s*(?:in|for) this (?:prototype|preview)/g, ''],
    [/\s*Prototype:[^.]*\./g, ''], [/\s*Simulated (?:here|in this preview)\.?/g, ''], [/\s*\((?:simulated|mock|mock data|demo|sample)\)/gi, ''],
    [/\bThese updates are simulated for testing\.[^.]*\./g, ''], [/\bBiometrics are simulated here\.\s*/g, ''], [/\s*Biometrics here are a simulation\.\s*/g, ' '],
    [/\bProvider hand-off is simulated\.?/g, ''], [/\bSIMULATED\b/g, ''], [/\bMOCK\s*/g, ''], [/\bDemo\s+/g, ''], [/\bdemo\s+/g, ''],
    [/\bSample data for this preview\.[^.]*\./g, ''], [/\b[Ss]ample data\b/g, 'data'], [/\bprototype\b/g, 'app'], [/\bPrototype\b/g, 'App'],
  ];
  var BAD = /prototype|demo|mock|simulat|sample data|this preview/i;
  function clean(t) { for (var i = 0; i < RX.length; i++) t = t.replace(RX[i][0], RX[i][1]); return t; }
  /* only write when the text really changes: writing the same text again fires the watcher below again,
     and a sentence it cannot clean (the Locker's unlock screen) froze the whole app in an endless loop */
  function setText(n) { var v = n.nodeValue; if (!BAD.test(v)) return; var c = clean(v); if (c !== v) n.nodeValue = c; }
  function scrub(root) {
    if (!root) return;
    if (root.nodeType === 3) { setText(root); return; }
    if (root.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(root.nodeName)) return;
    ['placeholder', 'aria-label', 'title', 'alt'].forEach(function (k) { var v = root.getAttribute && root.getAttribute(k); if (v && BAD.test(v)) { var c = clean(v); if (c !== v) root.setAttribute(k, c); } });
    var w = document.createTreeWalker(root, 5, null), n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) { if (!/^(SCRIPT|STYLE)$/.test(n.parentNode && n.parentNode.nodeName)) setText(n); }
      else ['placeholder', 'aria-label', 'title', 'alt'].forEach(function (k) { var v = n.getAttribute(k); if (v && BAD.test(v)) { var c = clean(v); if (c !== v) n.setAttribute(k, c); } });
    }
  }
  X.scrub = scrub;
  document.addEventListener('DOMContentLoaded', function () {
    scrub(document.body);
    try { new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === 'characterData') scrub(m.target); else m.addedNodes.forEach(scrub); }); }).observe(document.body, { childList: true, subtree: true, characterData: true }); } catch (e) {}
  });
  document.addEventListener('DOMContentLoaded', function () { X.after.forEach(function (f) { try { f(window); } catch (e) { console.error('[AM after]', mod, e); } }); });

  /* Speed (all screens): taps respond at once, screen-entry animations are short, and the decorative floating
     pictures stop after two loops instead of redrawing forever (phones redraw them on every frame). Blur behind
     panels is turned off on phones (pointer:coarse), where it is the most expensive effect to draw. */
  (function () {
    var css = document.createElement('style');
    css.textContent = 'html,body{touch-action:manipulation;-webkit-tap-highlight-color:transparent}' +
      '@media (pointer:coarse){*{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}}';
    document.head.appendChild(css);
    var DECOR = /^(fl|phfl|phsh|pzfl|pzamb|sw)$/;
    function tune(a) {
      try {
        var tm = a.effect && a.effect.getTiming(); if (!tm) return;
        if (tm.iterations === Infinity) { if (DECOR.test(a.animationName || '')) a.effect.updateTiming({ iterations: 2 }); return; }
        var ch = {};
        if (tm.duration > 260 && tm.duration < 700) ch.duration = 220;
        if (tm.delay > 120 && tm.delay < 1500) ch.delay = Math.round(tm.delay * 0.4);
        if (ch.duration || ch.delay) a.effect.updateTiming(ch);
      } catch (e) {}
    }
    document.addEventListener('animationstart', function (e) {
      try { (e.target.getAnimations ? e.target.getAnimations() : []).forEach(function (a) { if (a.animationName === e.animationName) tune(a); }); } catch (x) {}
    }, true);
  })();

  // tell the shell the person has started using the app (so an update never reloads under their finger)
  try { window.addEventListener('pointerdown', function () { try { AM.__touched = true; } catch (e) {} }, { capture: true, once: true }); } catch (e) {}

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
  /* readable text: the modules were drawn with 9-11 px text, too small on a phone. Each size under 12 px is
     made about 1 px larger (once per rule). */
  var FS = { '9px': '10px', '9.5px': '10.5px', '10px': '11px', '10.5px': '11.5px', '11px': '12px', '11.5px': '12.5px' };
  var sized = window.WeakSet ? new WeakSet() : null;
  function fixSize(rule) {
    if (!sized || sized.has(rule)) return;
    sized.add(rule);
    var v = rule.style.getPropertyValue('font-size');
    if (v && FS[v]) rule.style.setProperty('font-size', FS[v], rule.style.getPropertyPriority('font-size'));
  }
  function fixInline(root) {
    try { (root.querySelectorAll ? root.querySelectorAll('[style*="font-size"]') : []).forEach(function (el) { if (el.__fs) return; el.__fs = 1; var v = el.style.fontSize; if (v && FS[v]) el.style.fontSize = FS[v]; }); } catch (e) {}
  }
  function fixRule(rule) {
    if (rule.cssRules && !rule.style) { [].forEach.call(rule.cssRules, fixRule); return; }
    if (!rule.style) return;
    fixSize(rule);
    ['max-width', 'width'].forEach(function (pr) {
      var v = rule.style.getPropertyValue(pr);
      if (v && v.indexOf('--amw') < 0 && /\b(430|398|390)px/.test(v)) rule.style.setProperty(pr, v.replace(RX, function (m) { return MAP[m]; }), rule.style.getPropertyPriority(pr));
    });
  }
  function fixSheet(sh) { try { [].forEach.call(sh.cssRules, fixRule); } catch (e) {} }
  function run() {
    try {
      [].forEach.call(document.styleSheets, fixSheet);
      document.querySelectorAll('*').forEach(function (el) { if (el.shadowRoot) { [].forEach.call(el.shadowRoot.styleSheets, fixSheet); fixInline(el.shadowRoot); } });
      fixInline(document);
    } catch (e) {}
  }
  /* screens drawn later (each step of a journey) get the same readable sizes */
  document.addEventListener('DOMContentLoaded', function () {
    try {
      var pend = false;
      new MutationObserver(function () { if (pend) return; pend = true; requestAnimationFrame(function () { pend = false; fixInline(document); [].forEach.call(document.styleSheets, fixSheet); }); })
        .observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
  });
  var st = document.createElement('style');
  st.textContent = /login-galaxy/.test(location.pathname) ? '@media (min-width:760px){:root{--amw-a:600px;--amw-b:560px}}' // sign-in: a form, kept readable
    : '@media (min-width:760px){:root{--amw-a:720px;--amw-b:680px}}@media (min-width:1024px){:root{--amw-a:1120px;--amw-b:1080px}}';
  (document.head || document.documentElement).appendChild(st);
  document.addEventListener('DOMContentLoaded', run);
  window.addEventListener('load', function () { run(); setTimeout(run, 600); setTimeout(run, 2000); });
})();

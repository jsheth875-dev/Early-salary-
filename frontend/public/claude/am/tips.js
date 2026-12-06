/* Feature tips: a short Claude-style tour, shown once to a NEW account right after it is created (and after the
 * app PIN is set). Seen state is saved on the server (/api/me/feature-tips, key "claude_tour") so it never shows again
 * on any device. Existing accounts never see it. */
(function () {
  'use strict';
  var AM = window.AM; if (!AM) return;
  var KEY = 'claude_tour', FLAG = 'am_new_account';
  var TIPS = [
    { t: 'Your salary, before payday', b: 'Early Salary gives you part of the salary you have already earned. Complete KYC once (PAN, Aadhaar via DigiLocker, selfie), then a quick eligibility check every 30 days.', i: '<path d="M3 7h18v10H3z"/><circle cx="12" cy="12" r="2.5"/><path d="M7 7V5h10v2"/>' },
    { t: 'Everything on Home', b: 'The Early Salary card always shows your next step: complete KYC, check eligibility, track a request or repay. Tap it to continue.', i: '<path d="M3 11l9-7 9 7v9H3z"/><path d="M9 20v-6h6v6"/>' },
    { t: 'Pay and plan', b: 'Pay tab: bills and recharges, and the HDFC PIXEL card. Home also has calculators, expenses, tax planning and net worth.', i: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>' },
    { t: 'Locker, protected', b: 'Goals, insurance, documents and net worth live in your Locker. They open with your app PIN or fingerprint.', i: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>' },
    { t: 'Profile has the rest', b: 'Early Salary history, KYC re-verification, bank account, my vehicles, security, support tickets and receipts.', i: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6"/>' },
  ];
  var st = document.createElement('style');
  st.textContent = '.amtp{position:fixed;inset:0;z-index:2147482000;background:rgba(4,8,6,.55);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:flex;align-items:flex-end;justify-content:center;padding:16px;animation:amtpIn .25s ease}' +
    '@keyframes amtpIn{from{opacity:0}to{opacity:1}}' +
    '.amtp .cd{width:100%;max-width:420px;border-radius:26px;padding:22px 20px 18px;background:var(--surface,#fff);color:var(--text,#101C17);box-shadow:0 30px 80px rgba(0,0,0,.35);font-family:Inter,system-ui,sans-serif;animation:amtpUp .35s cubic-bezier(.2,.9,.3,1.1)}' +
    '@media (prefers-color-scheme:dark){.amtp .cd{background:#111715;color:#F5F7F6}}[data-theme="dark"] .amtp .cd{background:#111715;color:#F5F7F6}[data-theme="light"] .amtp .cd{background:#fff;color:#101C17}' +
    '@keyframes amtpUp{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}' +
    '.amtp .ic{width:48px;height:48px;border-radius:16px;display:grid;place-items:center;background:linear-gradient(135deg,#00D68F,#046A4D);color:#fff;margin-bottom:14px}' +
    '.amtp h3{font:600 19px Sora,Inter,sans-serif;margin:0 0 6px;letter-spacing:-.2px}.amtp p{margin:0;font-size:14px;line-height:1.5;opacity:.75}' +
    '.amtp .ft{display:flex;align-items:center;justify-content:space-between;margin-top:20px}.amtp .dt{display:flex;gap:6px}.amtp .dt i{width:7px;height:7px;border-radius:9px;background:currentColor;opacity:.2;transition:all .2s}.amtp .dt i.on{width:20px;opacity:1;background:#00B97B}' +
    '.amtp button{border:0;cursor:pointer;font:600 14px Inter,sans-serif;border-radius:99px;padding:11px 20px}.amtp .nx{background:linear-gradient(135deg,#00D68F,#046A4D);color:#fff}.amtp .sk{background:none;color:inherit;opacity:.6;padding:11px 8px}';
  document.head.appendChild(st);

  AM.tips = {};
  var shown = false;
  /* short step message (same sheet look): resolves true for the action button, false for Later / OK */
  AM.ask = function (o) {
    return new Promise(function (res) {
      var d = document.createElement('div'); d.className = 'amtp'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-label', o.title || '');
      var e = function (t) { var x = document.createElement('div'); x.textContent = t == null ? '' : String(t); return x.innerHTML; };
      d.innerHTML = '<div class="cd"><h3>' + e(o.title) + '</h3><p>' + e(o.msg) + '</p><div class="ft" style="justify-content:flex-end;gap:6px">' +
        (o.cancel ? '<button class="sk" id="ac">' + e(o.cancel) + '</button>' : '') + (o.ok ? '<button class="nx" id="ao">' + e(o.ok) + '</button>' : '') + '</div></div>';
      document.body.appendChild(d);
      var fin = function (v) { d.remove(); res(v); };
      var ok = d.querySelector('#ao'), ca = d.querySelector('#ac');
      if (ok) ok.onclick = function () { fin(true); };
      if (ca) ca.onclick = function () { fin(false); };
      d.onclick = function (ev) { if (ev.target === d) fin(false); };
      setTimeout(function () { try { (ok || ca).focus(); } catch (x) {} }, 50);
    });
  };
  AM.tips.markNew = function () { try { localStorage.setItem(FLAG, String((AM.user() || {}).id || '1')); } catch (e) {} };
  AM.tips.maybe = function () {
    var flag = null; try { flag = localStorage.getItem(FLAG); } catch (e) {}
    if (!(AM.token && AM.token())) return Promise.resolve(false);
    if (AM.demo) return Promise.resolve(false);
    // a local flag only counts for the account that set it, never another account that signs in later
    var me = String((AM.user() || {}).id || '1');
    if (flag && flag !== me && flag !== '1') { try { localStorage.removeItem(FLAG); } catch (e) {} flag = null; }
    if (shown) return Promise.resolve(false);
    // the server says whether this is a new account (first sign-in, KYC not started) and whether the tour was seen
    return AM.get('/api/me/feature-tips').then(function (r) {
      if (!r || r.enabled === false || (r.seen || []).indexOf(KEY) >= 0) { done(false); return false; }
      if (!flag && !r.new_account) return false;
      shown = true; show(); return true;
    }, function () { return false; });
  };
  function done(save) {
    try { localStorage.removeItem(FLAG); } catch (e) {}
    if (save) AM.put('/api/me/feature-tips', { enabled: true, seen: [KEY], once: [] }).catch(function () {});
  }
  function show() {
    var i = 0, d = document.createElement('div'); d.className = 'amtp'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Welcome to Advance Money');
    document.body.appendChild(d);
    function draw() {
      var x = TIPS[i];
      d.innerHTML = '<div class="cd"><div class="ic"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + x.i + '</svg></div>' +
        '<h3>' + x.t + '</h3><p>' + x.b + '</p><div class="ft"><div class="dt">' + TIPS.map(function (_, k) { return '<i class="' + (k === i ? 'on' : '') + '"></i>'; }).join('') + '</div>' +
        '<div>' + (i < TIPS.length - 1 ? '<button class="sk" id="sk">Skip</button>' : '') + '<button class="nx" id="nx">' + (i < TIPS.length - 1 ? 'Next' : 'Get started') + '</button></div></div></div>';
      d.querySelector('#nx').onclick = function () { if (i < TIPS.length - 1) { i++; draw(); } else close(); };
      var sk = d.querySelector('#sk'); if (sk) sk.onclick = close;
    }
    function close() { d.remove(); done(true); setTimeout(function () { try { if (typeof AM.tips.onDone === 'function') AM.tips.onDone(); } catch (e) {} }, 350); }
    draw();
  }
})();

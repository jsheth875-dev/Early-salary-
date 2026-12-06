/* Advance Money app lock for the web app (the phone app uses its own mPIN + fingerprint lock, SecurityGate).
 * - One 4-digit app PIN (the same length as the phone app's mPIN) per account on this device, created right after the first sign-in (like the phone app's
 *   mPIN). Stored only as a PBKDF2 hash (100,000 rounds, random salt) in this browser, never sent anywhere.
 * - Fingerprint / face: the device's own check (WebAuthn platform authenticator, user verification required).
 *   Nothing is simulated: if the device has no biometric, the option is not offered.
 * - The app locks when it is opened and when it comes back after the auto-lock time (default 2 minutes).
 * - 5 wrong PINs: signed out, sign in again with OTP (as on the phone app).
 * - AM.lock.verify(reason) asks for the PIN / biometric before sensitive screens (Locker, money actions).
 *   Inside the phone app it asks the phone app's own mPIN / fingerprint instead. */
(function () {
  'use strict';
  var AM = window.AM; if (!AM) return;
  var NATIVE = !!window.ReactNativeWebView;
  var SUBTLE = !!(window.crypto && crypto.subtle);
  var MAX_FAILS = 5;
  var L = AM.lock = {};
  function uid() { var u = AM.user() || {}; return String(u.id || u.employee_id || u.mobile || ''); }
  function key() { return 'am_lock_' + uid(); }
  function read() { try { return JSON.parse(localStorage.getItem(key()) || '{}') || {}; } catch (e) { return {}; } }
  function write(d) { try { localStorage.setItem(key(), JSON.stringify(d)); } catch (e) {} }
  L.data = function () { var d = read(); d.lock = d.lock || { on: true, min: 2 }; d.bio = d.bio || { on: false, cred: null }; return d; };
  L.save = function (patch) { var d = L.data(); Object.keys(patch).forEach(function (k) { d[k] = patch[k]; }); write(d); return d; };
  var PIN_LEN = 4; L.LEN = PIN_LEN;
  /* a PIN saved before the switch to 4 digits (no len) does not count: the person creates a new 4-digit PIN */
  L.hasPin = function () { var p = L.data().pin; return !!(p && p.hash && p.len === PIN_LEN); };
  L.oldPin = function () { var p = L.data().pin; return !!(p && p.hash && p.len !== PIN_LEN); };
  L.native = NATIVE;
  L.supported = SUBTLE && !NATIVE;

  function b64(buf) { var s = '', b = new Uint8Array(buf); for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
  function derive(pin, salt) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
      .then(function (k) { return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: 100000, hash: 'SHA-256' }, k, 256); }).then(b64);
  }
  L.derive = derive;
  L.weak = function (p) { return /^(\d)\1+$/.test(p) || '0123456789'.indexOf(p) >= 0 || '9876543210'.indexOf(p) >= 0; };
  L.setPin = function (pin) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    return derive(pin, salt).then(function (h) { var d = L.data(); d.pin = { salt: Array.from(salt), hash: h, len: PIN_LEN }; d.fails = 0; write(d); return true; });
  };
  /* resolves true / false; rejects {code:'signedout'} after too many wrong PINs */
  L.check = function (pin) {
    var d = L.data();
    if (!L.hasPin()) return Promise.resolve(false);
    return derive(String(pin || ''), new Uint8Array(d.pin.salt)).then(function (h) {
      var dd = L.data();
      if (h === dd.pin.hash) { dd.fails = 0; write(dd); return true; }
      dd.fails = (dd.fails || 0) + 1; write(dd);
      if (dd.fails >= MAX_FAILS) { signOutAfterFails(); throw { code: 'signedout' }; }
      return false;
    });
  };
  L.left = function () { return Math.max(0, MAX_FAILS - (L.data().fails || 0)); };

  /* ---------- biometric (device check) ---------- */
  L.bioAvailable = function () {
    if (NATIVE || !window.PublicKeyCredential || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return Promise.resolve(false);
    return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; });
  };
  L.bioOn = function () { var b = L.data().bio; return !!(b && b.on && b.cred); };
  L.bioEnable = function () {
    var u = AM.user() || {};
    return navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Advance Money' },
      user: { id: new TextEncoder().encode(uid().slice(0, 60) || 'user'), name: String(u.mobile || u.email || 'user'), displayName: String(u.name || 'Advance Money user') },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000,
    } }).then(function (c) { L.save({ bio: { on: true, cred: Array.from(new Uint8Array(c.rawId)) } }); return true; });
  };
  L.bioDisable = function () { L.save({ bio: { on: false, cred: null } }); };
  L.bioCheck = function () {
    var b = L.data().bio; if (!b || !b.on || !b.cred) return Promise.reject({ code: 'bio' });
    return navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: new Uint8Array(b.cred) }], userVerification: 'required', timeout: 60000 } })
      .then(function (a) { if (!a) throw { code: 'bio' }; var d = L.data(); d.fails = 0; write(d); return true; }, function () { throw { code: 'bio' }; });
  };

  /* ---------- UI ---------- */
  var css = document.createElement('style');
  css.textContent =
    '.amlk{position:fixed;inset:0;z-index:2147483000;background:radial-gradient(120% 80% at 50% 0%,#0E2A20 0%,#080B0A 60%);color:#F5F7F6;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px 16px;font-family:Inter,system-ui,sans-serif;animation:amlkIn .28s ease}' +
    '.amlk.amsh{background:rgba(6,11,9,.95);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}' +
    /* light mode: the lock looks like the mode the app was last in */
    '.amlk.lt{background:radial-gradient(120% 80% at 50% 0%,#DDF5EA 0%,#F7F9F8 62%);color:#0B1F17}.amlk.lt.amsh{background:rgba(247,249,248,.97)}' +
    '.amlk.lt p{color:rgba(11,31,23,.64)}.amlk.lt .dots i{border-color:rgba(11,31,23,.55)}.amlk.lt .er{color:#C62B3B}' +
    '.amlk.lt .kp button{background:#fff!important;border-color:rgba(11,31,23,.14)!important;color:#0B1F17!important;box-shadow:0 2px 8px -4px rgba(20,44,34,.25)}.amlk.lt .kp button:active{background:#CFF3E4!important}' +
    '.amlk.lt .kp button.ghost{background:transparent!important;box-shadow:none;color:#047857!important}.amlk.lt .lnk{color:#047857}.amlk.lt .btn.gh{background:rgba(11,31,23,.07);color:#0B1F17}' +
    '@keyframes amlkIn{from{opacity:0}to{opacity:1}}' +
    '.amlk .bx{width:100%;max-width:360px;text-align:center}' +
    '.amlk .mk{width:56px;height:56px;border-radius:18px;margin:0 auto 14px;display:grid;place-items:center;background:url(/claude/am/logo.png) center/cover,linear-gradient(135deg,#00D68F,#046A4D);color:transparent!important;box-shadow:0 10px 40px rgba(0,214,143,.35);font:700 24px Sora,Inter,sans-serif;color:#fff}' +
    '.amlk h2{font:600 21px Sora,Inter,sans-serif;margin:0 0 6px;letter-spacing:-.2px}.amlk p{margin:0;color:rgba(245,247,246,.80);font-size:13.5px;line-height:1.45}' +
    '.amlk .dots{display:flex;gap:12px;justify-content:center;margin:24px 0 8px}.amlk .dots i{width:14px;height:14px;border-radius:50%;border:2px solid rgba(245,247,246,.70);transition:all .15s}.amlk .dots i.f{background:#00D68F;border-color:#00D68F;transform:scale(1.08)}' +
    '.amlk .dots.sh{animation:amlkSh .35s}@keyframes amlkSh{25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}' +
    '.amlk .er{min-height:20px;color:#FF8A80;font-size:13px;margin:4px 0 8px}' +
    '.amlk .kp{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;max-width:290px;margin:0 auto}' +
    '.amlk .kp button{height:60px;border-radius:18px;border:1px solid rgba(255,255,255,.14)!important;background:#18221E!important;color:#FFFFFF!important;font:600 24px Sora,Inter,sans-serif!important;opacity:1!important;visibility:visible!important;text-indent:0!important;letter-spacing:0!important;line-height:1!important;display:flex!important;align-items:center;justify-content:center;padding:0!important;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.amlk .kp button:active{background:#0E4A35!important}.amlk .kp button.ghost{background:transparent!important;border-color:transparent!important;font-size:13px!important;font-weight:600;color:#7BE6C2!important}' +
    '.amlk .lnk{margin-top:18px;background:none;border:0;color:#7BE6C2;font:600 13.5px Inter,sans-serif;cursor:pointer}' +
    '.amlk .btn{width:100%;height:50px;border-radius:99px;border:0;background:linear-gradient(135deg,#00D68F,#046A4D);color:#fff;font:600 15px Inter,sans-serif;cursor:pointer;margin-top:14px}' +
    '.amlk .btn.gh{background:rgba(255,255,255,.08);color:#F5F7F6}' +
    '.amlk .kp button svg{stroke:currentColor!important;width:24px;height:24px}.amlk h2{color:inherit!important}.amlk input.hid{position:absolute;opacity:0;pointer-events:none;width:1px;height:1px}';
  document.head.appendChild(css);

  function isLight() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t !== 'light' && t !== 'dark') {
      var p = null; try { p = localStorage.getItem('arham.theme'); } catch (e) {}
      t = p === 'light' || p === 'dark' ? p : ((window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark');
    }
    return t === 'light';
  }
  function el(html, sheet) { var d = document.createElement('div'); d.className = 'amlk' + (sheet ? ' amsh' : '') + (isLight() ? ' lt' : ''); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.innerHTML = '<div class="bx">' + html + '</div>'; d.tabIndex = -1; document.body.appendChild(d); try { window.focus(); d.focus(); } catch (e) {} return d; }
  function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
  var BIO_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" style="vertical-align:-3px;margin-right:4px"><path d="M12 11v4M8 9a4 4 0 0 1 8 0v3M5 12a7 7 0 0 1 14 0v2M9 19c1-1.5 1-3 1-5M14 19c.5-1 1-2.5 1-4"/></svg>';

  /* keypad: onDone(pin) returns a Promise that resolves {ok:true} or {ok:false,msg} */
  function pad(root, len, onDone, extra) {
    var v = '', busy = false, dots = root.querySelector('.dots'), er = root.querySelector('.er');
    function draw() { dots.innerHTML = Array.apply(null, Array(len)).map(function (_, i) { return '<i class="' + (i < v.length ? 'f' : '') + '"></i>'; }).join(''); }
    function press(k) {
      if (busy) return;
      if (k === 'del') { v = v.slice(0, -1); draw(); return; }
      if (v.length >= len) return;
      v += k; er.textContent = ''; draw();
      if (v.length === len) {
        busy = true;
        Promise.resolve(onDone(v)).then(function (r) {
          busy = false;
          if (r && r.ok) return;
          v = ''; draw(); er.textContent = (r && r.msg) || 'Wrong PIN'; dots.classList.remove('sh'); void dots.offsetWidth; dots.classList.add('sh');
        }, function () { busy = false; v = ''; draw(); });
      }
    }
    var kp = root.querySelector('.kp');
    kp.innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', extra ? 'x' : '', '0', 'del'].map(function (k) {
      if (k === '') return '<span></span>';
      if (k === 'x') return '<button type="button" class="ghost" data-x="1" aria-label="' + esc(extra.label) + '">' + extra.html + '</button>';
      return '<button type="button" data-k="' + k + '" aria-label="' + (k === 'del' ? 'Delete' : k) + '">' + (k === 'del' ? '⌫' : k) + '</button>';
    }).join('');
    kp.onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.x) return extra.run(); press(b.dataset.k); };
    var kd = function (e) { if (!document.body.contains(root)) return document.removeEventListener('keydown', kd); if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
    document.addEventListener('keydown', kd);
    draw();
  }

  var lockEl = null, lastActive = Date.now(), setupEl = null;
  function signOutAfterFails() {
    var d = L.data(); d.fails = 0; write(d);
    if (lockEl) { lockEl.remove(); lockEl = null; }
    try { if (window.__shell && window.__shell.onEvent) window.__shell.onEvent('auth:logout'); else AM.logout(); } catch (e) { AM.logout(); }
    setTimeout(function () { try { if (window.__shell) window.__shell.openGate(); } catch (e) {} }, 60);
  }

  /* create the PIN (first sign-in on this device): enter, confirm, then offer fingerprint / face */
  L.setup = function (opts) {
    opts = opts || {};
    if (!L.supported) return Promise.resolve(false);
    if (setupEl) return Promise.resolve(false);
    return new Promise(function (res) {
      var first = null;
      var r = setupEl = el('<div class="mk">A</div><h2 id="t">Create your app PIN</h2><p id="d">' + esc(opts.reason || (L.oldPin() ? 'Advance Money now uses a 4-digit PIN, the same as the phone app. Choose your new PIN.' : 'Choose a 4-digit PIN. You will use it to open Advance Money and your Locker, and to confirm money actions.')) + '</p><div class="dots"></div><div class="er"></div><div class="kp"></div>' +
        (opts.cancel ? '<button class="lnk" id="cx">Not now</button>' : '<button class="lnk" id="lo">Log out</button>'));
      function finish(ok) { r.remove(); setupEl = null; res(ok); }
      var lo = r.querySelector('#lo'); if (lo) lo.onclick = function () { finish(false); signOutAfterFails(); };
      var cx = r.querySelector('#cx'); if (cx) cx.onclick = function () { finish(false); };
      pad(r, PIN_LEN, function (p) {
        if (!first) {
          if (L.weak(p)) return { ok: false, msg: 'That PIN is easy to guess. Try another.' };
          first = p; r.querySelector('#t').textContent = 'Confirm your PIN'; r.querySelector('#d').textContent = 'Enter the same 4 digits again.';
          return { ok: false, msg: ' ' };
        }
        if (p !== first) { first = null; r.querySelector('#t').textContent = 'Create your app PIN'; r.querySelector('#d').textContent = 'The PINs did not match. Choose your PIN again.'; return { ok: false, msg: 'PINs did not match' }; }
        return L.setPin(p).then(function () {
          return L.bioAvailable().then(function (av) {
            if (!av) { finish(true); return { ok: true }; }
            r.querySelector('.bx').innerHTML = '<div class="mk" style="background:linear-gradient(135deg,#00D68F,#046A4D);color:#fff!important">' + BIO_SVG.replace('width="16" height="16"', 'width="26" height="26"').replace('margin-right:4px', '') + '</div><h2>Unlock with fingerprint or face?</h2><p>Use your device’s fingerprint or face to open Advance Money. Your PIN always works too.</p><div class="er" id="be"></div>' +
              '<button class="btn" id="by">Turn on</button><button class="btn gh" id="bn">Not now</button>';
            r.querySelector('#by').onclick = function () { L.bioEnable().then(function () { finish(true); }, function () { r.querySelector('#be').textContent = 'Could not turn it on. You can try again from Profile, Security.'; }); };
            r.querySelector('#bn').onclick = function () { finish(true); };
            return { ok: true };
          });
        });
      });
    });
  };

  /* full-screen lock */
  L.lockNow = function () {
    if (!L.supported || !L.hasPin() || lockEl || !AM.token || !AM.token()) return;
    var bio = L.bioOn();
    lockEl = el('<div class="mk">A</div><h2>Welcome back' + (((AM.user() || {}).name || '').split(' ')[0] ? ', ' + esc(((AM.user() || {}).name || '').split(' ')[0]) : '') + '</h2><p>Enter your app PIN' + (bio ? ' or use your fingerprint / face' : '') + '.</p><div class="dots"></div><div class="er"></div><div class="kp"></div><button class="lnk" id="fg">Forgot PIN? Sign in with OTP</button>');
    var r = lockEl;
    function open() { if (r.parentNode) r.remove(); if (lockEl === r) lockEl = null; lastActive = Date.now(); }
    r.querySelector('#fg').onclick = function () { r.remove(); lockEl = null; L.save({ pin: null, bio: { on: false, cred: null } }); signOutAfterFails(); };
    pad(r, PIN_LEN, function (p) {
      return L.check(p).then(function (ok) { if (ok) { open(); return { ok: true }; } var n = L.left(); return { ok: false, msg: 'Wrong PIN. ' + n + ' tr' + (n === 1 ? 'y' : 'ies') + ' left, then you sign in with OTP again.' }; },
        function () { return { ok: true }; });
    }, bio ? { label: 'Use fingerprint or face', html: BIO_SVG, run: function () { L.bioCheck().then(open, function () { r.querySelector('.er').textContent = 'Not recognised. Enter your PIN.'; }); } } : null);
    if (bio) setTimeout(function () { if (lockEl === r) L.bioCheck().then(open, function () {}); }, 350);
  };

  /* confirm before a sensitive screen. Resolves true, rejects {code:'cancel'} */
  var pending = {};
  L.verify = function (reason) {
    if (NATIVE) {
      var id = 'c' + Date.now() + Math.random().toString(36).slice(2, 6);
      return new Promise(function (res, rej) { pending[id] = function (ok) { ok ? res(true) : rej({ code: 'cancel' }); }; AM.post2host({ type: 'am:confirm', id: id, reason: reason || 'Confirm it is you' }); });
    }
    if (!L.supported) return Promise.resolve(true);
    if (!L.hasPin()) return L.setup({ reason: 'Create a 4-digit app PIN to protect your ' + (reason ? 'data' : 'account') + '.', cancel: true }).then(function (ok) { if (!ok) throw { code: 'cancel' }; return true; });
    return new Promise(function (res, rej) {
      var bio = L.bioOn();
      var r = el('<div class="mk">A</div><h2>Confirm it is you</h2><p>' + esc(reason || 'Enter your app PIN.') + '</p><div class="dots"></div><div class="er"></div><div class="kp"></div><button class="lnk" id="cx">Cancel</button>', true);
      function done(ok) { r.remove(); ok ? res(true) : rej({ code: 'cancel' }); }
      r.querySelector('#cx').onclick = function () { done(false); };
      pad(r, PIN_LEN, function (p) {
        return L.check(p).then(function (ok) { if (ok) { done(true); return { ok: true }; } var n = L.left(); return { ok: false, msg: 'Wrong PIN. ' + n + ' tr' + (n === 1 ? 'y' : 'ies') + ' left.' }; },
          function () { r.remove(); rej({ code: 'signedout' }); return { ok: true }; });
      }, bio ? { label: 'Use fingerprint or face', html: BIO_SVG, run: function () { L.bioCheck().then(function () { done(true); }, function () { r.querySelector('.er').textContent = 'Not recognised. Enter your PIN.'; }); } } : null);
      if (bio) setTimeout(function () { if (r.parentNode) L.bioCheck().then(function () { done(true); }, function () {}); }, 300);
    });
  };
  L._reply = function (id, ok) { var f = pending[id]; delete pending[id]; if (f) f(!!ok); };

  var baseLogout = AM.logout;
  AM.logout = function () { if (lockEl) { lockEl.remove(); lockEl = null; } if (setupEl) { setupEl.remove(); setupEl = null; } return baseLogout.apply(this, arguments); };

  /* ---------- when to lock ---------- */
  function signedIn() { return !!(AM.token && AM.token()); }
  L.afterSignIn = function () {
    if (!L.supported) { setTimeout(function () { try { if (AM.tips) AM.tips.maybe(); } catch (e) {} }, 800); return; }
    if (!signedIn()) return;
    var u = AM.user() || {};
    if (u.role && u.role !== 'employee' && u.role !== 'customer') return;
    lastActive = Date.now();
    var tips = function () { try { if (AM.tips) AM.tips.maybe(); } catch (e) {} };
    if (!L.hasPin()) setTimeout(function () { L.setup().then(tips, tips); }, 400); else setTimeout(tips, 600);
  };
  L.onBoot = function () {
    if (!L.supported || !signedIn()) return;
    if (L.hasPin()) { if (L.data().lock.on !== false) L.lockNow(); }
    else L.afterSignIn();
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (t) { window.addEventListener(t, function () { lastActive = Date.now(); }, { passive: true, capture: true }); });
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    var d = L.data();
    if (hiddenAt && d.lock.on !== false && Date.now() - hiddenAt >= (Number(d.lock.min) || 2) * 60000) L.lockNow();
  });
  setInterval(function () { var d = L.data(); if (signedIn() && L.hasPin() && d.lock.on !== false && !document.hidden && Date.now() - lastActive >= Math.max(5, (Number(d.lock.min) || 2)) * 60000) L.lockNow(); }, 15000);
})();

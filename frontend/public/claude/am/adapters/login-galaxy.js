/* Claude sign-in ("Employee Financial Galaxy") <-> Advance Money auth.
 * Existing accounts: POST /api/otp/send (login) -> POST /api/otp/verify-login -> session (same keys as the Expo app).
 * New numbers: POST /api/otp/send (signup) -> POST /api/otp/verify-signup -> register -> POST /api/signup.
 * Biometric return: OS check (WebAuthn) + the saved refresh token -> POST /api/refresh-session.
 * The gate opens only when the server returns a real session. */
(function () {
  var AM = window.AM;
  if (!AM || !AM.post) return;
  var mode = {}; // phone -> 'login' | 'signup'
  function err(e) {
    var s = e && e.status;
    if (s === 429) return { code: 'rate_limited', retryAfter: 30 };
    if (s === 503) return { code: 'unavailable' };
    if (s === 0) return { code: 'network' };
    return { code: 'server', http: s, message: AM.errText(e) };
  }
  function first(u) { return String((u && u.name) || '').trim().split(/\s+/)[0] || ''; }
  function remember(u, phone) {
    try { localStorage.setItem('arham.acct', JSON.stringify({ h: 'am-' + phone.slice(-3), last3: phone.slice(-3), first: first(u) })); } catch (e) {}
  }
  function open(r, phone) {
    remember(r.user, phone);
    return AM.persistSession(r.user, r.token, r.refresh_token).then(function () {
      var role = r.user && r.user.role;
      if (role === 'admin' || role === 'employer') { AM.post2host({ type: 'am:route', path: role === 'admin' ? '/admin-panel' : '/employer-panel' }); } // (staff sign in by email at /login)
      return { status: 'ok', first: first(r.user) };
    });
  }
  window.ARHAM_AUTH_ADAPTER = {
    demo: false,
    requestOtp: function (phone) {
      return AM.post('/api/otp/send', { mobile: phone, purpose: 'login' }, { noAuthRedirect: true }).then(function (r) {
        mode[phone] = 'login'; return { ok: true, resendIn: (r && r.resend_after) || 30 };
      }, function (e) {
        if (e && e.status === 404) {
          return AM.post('/api/otp/send', { mobile: phone, purpose: 'signup' }, { noAuthRedirect: true }).then(function (r) {
            mode[phone] = 'signup'; return { ok: true, resendIn: (r && r.resend_after) || 30 };
          }, function (e2) { return Promise.reject(err(e2)); });
        }
        return Promise.reject(err(e));
      });
    },
    verifyOtp: function (phone, code) {
      if (mode[phone] === 'signup') {
        return AM.post('/api/otp/verify-signup', { mobile: phone, otp: code, purpose: 'signup' }, { noAuthRedirect: true }).then(function (r) {
          return { status: 'new', regToken: r && r.mobile_token };
        }, function (e) { return e && e.status === 400 ? { status: 'bad', triesLeft: 2 } : e && e.status === 429 ? { status: 'locked', retryAfter: 300 } : Promise.reject(err(e)); });
      }
      return AM.post('/api/otp/verify-login', { mobile: phone, otp: code }, { noAuthRedirect: true }).then(function (r) {
        if (!r || !r.token) return Promise.reject({ code: 'server' });
        return open(r, phone);
      }, function (e) {
        if (e && (e.status === 400 || e.status === 401)) return { status: /expired/i.test(AM.errText(e)) ? 'expired' : 'bad', triesLeft: 2 };
        if (e && e.status === 429) return { status: 'locked', retryAfter: 300 };
        return Promise.reject(err(e));
      });
    },
    register: function (phone, p, token) {
      return AM.post('/api/signup', { name: p.name, email: p.email, mobile: phone, password: '', role: 'employee', mobile_token: token || null }, { noAuthRedirect: true }).then(function (r) {
        if (!r || !r.success || !r.token) return Promise.reject({ code: 'server' });
        try { localStorage.setItem('am_new_account', String((r.user && r.user.id) || '1')); } catch (e) {} // one-time welcome tour
        return open(r, phone).then(function (x) { return { status: p.mode === 'employee' && !(r.user && r.user.employer_id) ? 'pending_employer' : 'ok', first: x.first }; });
      }, function (e) { return Promise.reject(err(e)); });
    },
    bioLogin: function () {
      var rt = null; try { rt = localStorage.getItem('advance_pay_refresh_token'); } catch (e) {}
      if (!rt) return Promise.resolve({ status: 'denied' });
      return AM.post('/api/refresh-session', { refresh_token: rt }, { noAuthRedirect: true }).then(function (r) {
        if (!r || !r.token) return { status: 'denied' };
        return AM.persistSession(r.user, r.token, r.refresh_token).then(function () { return { status: 'ok', first: first(r.user) }; });
      }, function () { return { status: 'denied' }; });
    },
  };
  // admin / employer: email + OTP on the staff sign-in page
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'am-staff') { e.preventDefault(); AM.post2host({ type: 'am:route', path: '/login' }); }
  });
})();

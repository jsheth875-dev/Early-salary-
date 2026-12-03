/* Advance Money splash: the logo first, then the app (once per browser session; the phone app shows its own). */
(function () {
  // inside the Advance Money app (website or phone) the app shows the logo, then the universe intro
  try { if (window.ReactNativeWebView || window.parent !== window) return; } catch (e) { return; }
  try { if (sessionStorage.getItem('am_splash')) return; sessionStorage.setItem('am_splash', '1'); } catch (e) {}
  var st = document.createElement('style');
  st.textContent = '#amsp{position:fixed;inset:0;z-index:2147483600;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;' +
    'background:radial-gradient(120% 80% at 50% 30%,#0E2A20 0%,#080B0A 62%);transition:opacity .45s ease,visibility .45s}' +
    '#amsp.out{opacity:0;visibility:hidden}#amsp img{width:104px;height:104px;border-radius:28px;box-shadow:0 18px 60px rgba(0,214,143,.28);animation:amspIn .7s cubic-bezier(.2,.9,.3,1.2) both}' +
    '#amsp b{font:600 24px Sora,Inter,system-ui,sans-serif;color:#F5F7F6;letter-spacing:-.3px;animation:amspUp .6s .25s both}' +
    '#amsp small{font:500 12.5px Inter,system-ui,sans-serif;color:rgba(245,247,246,.6);animation:amspUp .6s .4s both}' +
    '@keyframes amspIn{from{transform:scale(.6);opacity:0}to{transform:none;opacity:1}}@keyframes amspUp{from{transform:translateY(10px);opacity:0}to{transform:none;opacity:1}}' +
    '@media (prefers-reduced-motion:reduce){#amsp *{animation:none!important}}';
  document.head.appendChild(st);
  var d = document.createElement('div'); d.id = 'amsp'; d.setAttribute('aria-label', 'Advance Money');
  d.innerHTML = '<img src="/claude/am/logo.png" alt=""><b>Advance Money</b><small>Your salary, before payday</small>';
  (document.body || document.documentElement).appendChild(d);
  var t0 = Date.now();
  function hide() { setTimeout(function () { d.classList.add('out'); setTimeout(function () { d.remove(); st.remove(); }, 500); }, Math.max(0, 1300 - (Date.now() - t0))); }
  if (document.readyState === 'complete') hide(); else window.addEventListener('load', hide);
  setTimeout(hide, 4000);
})();

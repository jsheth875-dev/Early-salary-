# Changes in this version

Base: the **live** code deployed on early-salary.vercel.app (Advance Pay redesign,
deployed from a laptop with the Vercel CLI and never pushed), merged with GitHub `main`.
Backend was identical to `main`; the frontend redesign (40+ screens, new My Card,
My Vehicle, animations) is now in Git for the first time.

## Critical fixes (money / security)
1. **Free money bug** - `POST /api/wallet/add-fund` credited any amount with no payment, and that
   balance could be withdrawn to a bank. Now blocked unless `ALLOW_UNPAID_WALLET_TOPUP=true`
   (demo only). Add Fund screen says the feature is coming once payments are connected.
2. **Fake payment success** - Pay Bills showed "success" with a random BBPS id even when the
   payment failed, and showed a random bill amount when the fetch failed. It now uses the real
   API flow (billers -> bill-fetch -> payment with reference + idempotency key) and shows an
   error on failure. (The backend BBPS provider is still the built-in mock until a real BBPS
   partner is integrated.)
3. **Anyone could reset anyone's password** - reset token was returned in the API response.
   Now an 8-character code is emailed (SMTP), only its hash is stored, response is identical
   whether or not the email exists. App has a Reset Code field.
4. **Weak passwords** - plain SHA-256 -> salted PBKDF2-SHA256 (260k rounds). Old hashes still
   work and are upgraded on next login.
5. **mPIN stored reversibly** - now salted, iterated SHA-256 (`frontend/lib/pin.ts`); old PINs
   upgrade automatically.
6. **CORS `*`** -> only `ALLOWED_ORIGINS` (default: early-salary.vercel.app + localhost).
7. **Login wildcard matching** - `%`, `_`, `*` in login input are now literal (`escape_like`).
8. **Fake 2FA** (accepted fixed code 123456, never enforced) -> shows "coming soon".

## App crash fix
9. `app.json` forced `"jsEngine": "jsc"`; React Native 0.86 has no built-in JSC, so the APK closed
   instantly. Removed -> Hermes (default). Old hand-edited `frontend/android/` (also Hermes-off)
   removed; EAS generates native code from app.json.

## Speed
10. Login no longer forces a 1.6 s minimum wait.
11. `frontend/lib/apiCache.ts`: GET responses cached 15 s per user, duplicate requests merged,
    cache cleared on every save and on logout -> revisited screens open instantly.
12. `frontend/lib/uiTiming.ts`: all decorative "journey" waits (2-3 s) now run at 35% of their
    length; one setting (`UI_DELAY_SCALE`) controls the whole app. Pay Bills starts its API call
    immediately instead of after the animation.
13. Backend: user check cached 15 s (was 2 DB queries per request); dashboard summary runs its
    6 sections in parallel; withdraw screen loads balance + bank details in parallel.

## Bugs
14. Signup, Submit Expense, Conveyance: screen could get stuck forever on the animation if the
    request was slower than the animation (stale `submitting` value). Fixed.
15. Real users saw "Start backend on port 8001" -> friendly message (developer text only in dev).
16. My Vehicle says its details are sample data (no real VAHAN lookup) instead of "Refreshed from VAHAN".
17. "(mock)" download messages replaced with honest "coming soon" text.

## Build / deploy
18. PyJWT added to root `requirements.txt` (Vercel crashed importing `jwt`).
19. Vercel + GitHub Action + deploy script use `npm install --legacy-peer-deps` (no lockfile was committed).
20. `frontend/.npmrc` (`legacy-peer-deps=true`) so EAS installs succeed.
21. `package-lock.json` is no longer git-ignored - commit it after `npm install`. Stray `yarn.lock` dropped.
22. `.env.example` templates for backend and frontend; `.gitignore` allows them.
23. App version 1.0.1 / versionCode 4 (ready for the next Play Store upload).

## Cleanup
24. Removed AI-tool leftovers (`.emergent/`, `test_reports/`, `test_result.md`, root `*_test.py`
    pointing at an old preview URL, `.gitconfig` with an AI author), build logs, HTML mockups and a
    backup copy of server.py. Docs moved to `docs/`. Backend tests now default to localhost.

## Still to do (needs business decisions or integrations)
- Pick ONE brand: "Advance Pay" (login), "Advance Money" (app name), "Early Salary" (emails/screens).
- Real payment gateway for Add Fund; real BBPS partner for Pay Bills; real VAHAN API for My Vehicle.
- Real 2FA (e.g. email/SMS OTP enforced at login).
- Split `backend/server.py` (7k lines) and the large panel screens into modules (see GUIDE.md).
- Move Supabase to the Mumbai region if it is not already there.

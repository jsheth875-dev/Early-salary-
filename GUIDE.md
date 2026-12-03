# Step-by-step guide (Windows)

Phases: A run on laptop -> B test APK on phone -> C push to GitHub -> D production -> E Play Store.
Run commands one line at a time in **cmd**.

---

## A. Run on your laptop

### A1. Install once
- VS Code, Git, Node.js 22 LTS, Python 3.11
- `npm install -g eas-cli vercel`

### A2. Put the code in place
Unzip `Early-salary-production.zip` to e.g. `C:\Users\sudha\OneDrive\Desktop\advance-money`.

### A3. Backend (Terminal 1)
```cmd
cd C:\Users\sudha\OneDrive\Desktop\advance-money\backend
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
code .env
```
Fill in `.env` (copy from your previous backend\.env): SUPABASE_URL, SUPABASE_KEY,
SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET, SMTP_HOST=smtp.gmail.com, SMTP_PORT=587,
SMTP_USERNAME/SMTP_FROM_EMAIL = the Gmail address, SMTP_PASSWORD = 16-letter app password,
ENV=development, PERF_LOGS=true. Save, then:
```cmd
uvicorn server:app --reload --host 0.0.0.0 --port 8001
```
Check http://localhost:8001/docs opens. Next time you only need: `cd ...\backend`,
`.venv\Scripts\activate`, `uvicorn server:app --reload --host 0.0.0.0 --port 8001`.
Do NOT run `copy .env.example .env` again (it wipes your keys).

### A4. App (Terminal 2)
```cmd
cd C:\Users\sudha\OneDrive\Desktop\advance-money\frontend
copy .env.example .env
npm install
npx expo start
```
- Press `w` -> opens in the laptop browser (talks to localhost:8001).
- Phone: install **Expo Go**, same Wi-Fi as laptop, scan the QR code. The app finds your
  laptop's backend automatically (constants.ts uses the Expo dev host).
- Dev mode builds each screen the first time you open it, so first visits are slow there.
  Judge speed on the APK / live site.

### A5. Test checklist
- Login with email, mobile and employee ID; wrong password shows an error.
- Forgot password -> email with 8-character code arrives (check Spam) -> reset works.
- Dashboard, Wallet, Withdraw, Profile open quickly; going back to a screen is instant.
- Signup / Submit expense / Conveyance finish their animation and move on.
- Pay Bills: success shows a receipt number; failures show an error (never fake success).
- Add Fund shows "not available yet" (correct for production).
- Backend terminal: `[PERF] API request: … ms` lines show slow endpoints.

---

## B. Test APK on your phone (stable link, no tunnel)

The APK's server address is baked in at build time, so give it a permanent test server:
your own Vercel test project.

### B1. Deploy a test server (from the project root)
```cmd
cd C:\Users\sudha\OneDrive\Desktop\advance-money
vercel login
vercel
```
Answers: Set up and deploy -> **Y**; scope -> **your own account**; link to existing project ->
**N**; name -> `advance-money-test`; directory -> `./` (accept defaults).

On vercel.com -> advance-money-test -> Settings -> Environment Variables, add everything from
`backend\.env` **except** `ENV`. Then:
```cmd
vercel --prod
```
Check `https://advance-money-test.vercel.app/api/` (no 500) and that the site opens.

### B2. Point the test APK at it
In `frontend\eas.json`, `preview` -> `EXPO_PUBLIC_BACKEND_URL` =
`https://advance-money-test.vercel.app`. (Leave `production` as is.)

### B3. Build
```cmd
cd frontend
eas login
set EAS_NO_VCS=1
eas build -p android --profile preview
```
- Building under the company project needs your Expo account in the org
  `finnup-global-services-private-limited`. Without it, temporarily remove `"owner"` and
  `"projectId"` from app.json and run `eas init` (test only; restore before committing).
- Uninstall any old version on the phone, install the new APK, run the A5 checklist again.
- Before committing, set the `preview` URL back to `https://early-salary.vercel.app`.

---

## C. Put the code on GitHub

### C1. Get the repo
```cmd
cd C:\Users\sudha\OneDrive\Desktop
git clone https://github.com/jsheth875-dev/Early-salary-.git
cd Early-salary-
git checkout -b release/advance-pay-1.0.1
```

### C2. Replace the code with this version
1. In File Explorer, delete everything in `Early-salary-` **except the hidden `.git` folder**.
2. Copy everything from `advance-money` into `Early-salary-` **except** `backend\.venv`,
   `backend\.env`, `frontend\node_modules`, `frontend\.env`.

### C3. Commit the lockfile and check nothing secret is included
```cmd
cd frontend
npm install
cd ..
git add -A
git status
```
In the list there must be NO `.env` files (only `.env.example`). `frontend/package-lock.json`
should be listed - that is good.

### C4. Commit and push
```cmd
git commit -m "Advance Money redesign + security, speed and build fixes (v1.0.1)"
git push -u origin release/advance-pay-1.0.1
```
On GitHub -> **Compare & pull request** -> review -> **Merge** into `main`.

---

## D. Production (early-salary.vercel.app)

### D1. Environment variables (once)
vercel.com -> project **early-salary** -> Settings -> Environment Variables (Production):
SUPABASE_URL, SUPABASE_KEY, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET (keep the existing value if
one is set - changing it logs everyone out), all SMTP_* values, CRON_SECRET.
Do NOT add ENV=development or ALLOW_UNPAID_WALLET_TOPUP.

### D2. Deploy
Merging into `main` runs the GitHub Action, which deploys automatically **if** the repo has a
`VERCEL_TOKEN` secret (GitHub repo -> Settings -> Secrets and variables -> Actions).
Otherwise deploy from your laptop:
```cmd
cd C:\Users\sudha\OneDrive\Desktop\Early-salary-
git checkout main
git pull
vercel link
vercel --prod
```
`vercel link`: choose the team that owns early-salary -> link to existing project -> `early-salary`.

### D3. Check
- https://early-salary.vercel.app shows the Advance Money login.
- Login, forgot-password email, dashboard work.
- Vercel -> Deployments -> latest -> Logs has no red errors.
If something breaks: Deployments -> previous deployment -> **Promote to Production** (instant rollback).

---

## E. Google Play Store

### E1. Build the release
```cmd
cd C:\Users\sudha\OneDrive\Desktop\Early-salary-\frontend
eas login
eas build -p android --profile production
```
Must be built from the company Expo project (same signing key as earlier uploads). If EAS asks
about a keystore, ask the owner first - generating a new one for an app that is already on Play
means Google will reject the upload. Download the `.aab` from the link.

### E2. Play Console
1. Organization developer account (company D-U-N-S) - exempt from the 12-testers/14-days rule.
2. Create app (or open the existing one) -> fill Store listing, Privacy policy URL, App access
   (give reviewers a test login), Content rating, Target audience 18+, Data safety,
   **Financial features declaration** (salary advance = lending: NBFC/bank partner, APR, terms).
3. Testing -> Internal testing -> upload `.aab` -> test on real phones.
4. Production -> Create release -> upload -> Send for review.

### E3. Every later update
Increase `version` and `android.versionCode` in `frontend/app.json` -> commit -> production
build -> upload to a new release.

---

## Next improvements (in order)
1. Decide one brand name and update app.json, login screen and emails.
2. Connect real payment gateway (Add Fund), BBPS partner (Pay Bills), VAHAN (My Vehicle), real 2FA.
3. Move Supabase to Mumbai (ap-south-1) if it is elsewhere - biggest speed win for Indian users.
4. Split `backend/server.py` into `routers/` (auth, employee, employer, admin, wallet, expenses,
   bbps, notifications) and split `employer-panel.tsx` / `admin-panel.tsx` by tab.
5. Store the mPIN with expo-secure-store; add TanStack Query for background refresh.

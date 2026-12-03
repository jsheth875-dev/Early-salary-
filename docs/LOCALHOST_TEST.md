# Advance Money: run locally, test, then push (Windows Command Prompt)

## 0. One time: apply the changes to your project

In your project folder (the one with `backend` and `frontend`):

```
git checkout main
git pull
git checkout -b feature/claude-ui-emerald
git apply C:\path\to\advance-money-claude-app.patch
git add -A
git commit -m "Advance Money: Claude app frontend connected to the backend"
```

## 1. Backend (terminal 1)

```
cd backend
pip install -r requirements.txt
uvicorn server:app --reload --port 8001
```

- Uses your existing `backend/.env` (Supabase etc.). Nothing in the database is reset.
- Login OTPs are printed in this terminal as `DEV OTP for <mobile>: <code>` (ENV=development).
- KYC and credit settings in `backend/.env` (server only, never in the app):
  `SUREPASS_TOKEN` + `SUREPASS_BASE_URL` (PAN and DigiLocker Aadhaar), `CRIF_API_TOKEN` (eligibility credit check),
  `FACE_SERVICE_URL` + `FACE_SERVICE_SECRET` (selfie match with the ONNX models in face-service; without them the
  backend uses the same ONNX models itself if `opencv-python-headless` is installed),
  `LENDER_NAME` / `LENDER_TYPE` (lending partner shown on Early Salary and the Key Facts Statement).
- Support tickets are emailed to `SUPPORT_TICKET_EMAIL` (default `jsheth875@gmail.com`) when SMTP_HOST,
  SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD and SMTP_FROM_EMAIL are set in `.env`.

## 2. Frontend (terminal 2)

```
cd frontend
npm install --legacy-peer-deps
set EXPO_PUBLIC_BACKEND_URL=http://localhost:8001
npx expo start -c
```

Press `w`. The app opens at http://localhost:8081/

If `npm install` fails with XMLStringifier: `rmdir /s /q node_modules`, `npm cache verify`, then install again.

## 3. Test checklist

- Sign in (Claude screen) with an existing employee mobile + the OTP from terminal 1. No re-registration.
  A new number creates a new account on the same screen (name, email), then you create your 6-digit app PIN.
- Admin / employer: "Admin or employer? Sign in with your email" (or http://localhost:8081/login): email + OTP only.
  A mobile number never opens an admin or employer account.
- Admin panel > Settings: the three fee slabs, GST on fees, ROI, processing fee, limits. Eligibility tab: credit check
  validity (30 days) and KYC validity. Employers / Employees / KYC tabs: details of every employer and employee.
- Splash: Advance Money logo, then the app. App PIN screen (first time: create; later: unlock, fingerprint if set).
- Home: the Early Salary card shows your next step (KYC incomplete, Check eligibility, Re-check due, Under review,
  Advance active, Eligible) and the button opens that step. Light/dark toggle, no scrolling banners.
- New account only: a 4-card welcome tour, once.
- Early Salary: verification (PAN, DigiLocker Aadhaar, selfie, eligibility, bank, consent) > amount > Key Facts >
  confirm > "Application under review".
- Profile > Early Salary history: filters, open a pending request > Cancel request.
- Profile > KYC: Re-verify KYC (PIN confirm; PAN stays linked, Aadhaar + selfie again, then eligibility).
- Profile > Support: raise a ticket (check the support inbox). Activity > receipt (Advance Money stamp).
- Locker: Goals (existing goal imported), Insurance (your policies), Documents (your files + KYC PAN/Aadhaar),
  Net worth (last snapshot imported). Home > Tax planner. Pay > Bills (shown clearly with an "Unavailable" label until a live BBPS provider).
- Pay > HDFC PIXEL: eligibility > consent > referral > track. Home > Expense Management: claims, Submit an expense.
- Profile > All services: My vehicles (vehicle portal), Vouchers, Group health, Conveyance, Approvals.

Phone (Expo Go, same Wi-Fi): `set EXPO_PUBLIC_BACKEND_URL=http://<PC-IP>:8001` and
`set EXPO_PUBLIC_WEB_URL=http://<PC-IP>:8081` before `npx expo start -c`, then scan the QR code.

## 4. Push the feature branch (after testing)

```
git push -u origin feature/claude-ui-emerald
```

Then open a pull request on GitHub from `feature/claude-ui-emerald` into `main`, review, and merge when ready.
Production (Vercel): the `frontend/public/claude` folder is deployed with the web build automatically; set
`EXPO_PUBLIC_BACKEND_URL` to your production API in the Vercel project settings.

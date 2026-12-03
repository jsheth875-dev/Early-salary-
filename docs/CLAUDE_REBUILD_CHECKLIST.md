# Advance Money: Claude frontend checklist

## Architecture (CTO decision)

The employee frontend **is the Claude reference app itself** (`frontend/public/claude`): the approved shell and its 13
modules are served unchanged, so every page, animation, light/dark theme and loading state is exactly the Claude design.
Only the data layer is replaced. All 13 modules are connected.

- `am/shell.js`: session (shared with the app), backend calls, demo detection (server: `GET /api/v2/me/mode`),
  logout, Advance Money stamped receipts, shell events.
- `am/bridge.js`: runs first in every module. Real accounts: the module's mock `API` object is replaced by its adapter
  the moment it is created, prototype controls (scenario switcher, MOCK tags) are hidden. Demo number 7977537126: the full
  prototype with scenarios and a DEMO label. Nothing bypasses OTP, KYC or permissions (server-enforced).
- `am/adapters/<module>.js`: maps each module's API to the existing endpoints.
- Expo: `/` hosts the app (`components/ClaudeHost.tsx`: iframe on web, WebView on Android/iOS). Admin/employer email
  sign-in is `/login`. Old routes redirect to the matching Claude screen.

## Modules

| Claude module | Screens | Backend | Status |
|---|---|---|---|
| Sign-in (galaxy) | splash, mobile, OTP, register, returning, biometric | `/api/otp/send`, `/otp/verify-login`, `/otp/verify-signup`, `/signup`, `/refresh-session` | Connected |
| Home | header, hero, payments, locker, intelligence, expense, PIXEL, nav | eligibility, notifications, goals, insurance, locker | Connected (no scrolling banners) |
| Early Salary | dash, amount, verify (PAN, DigiLocker Aadhaar, **selfie**, eligibility, bank, consent), review + KFS, processing, success + receipt, active, 12 state screens | eligibility, kyc, history, repayment-preview, request, cancel, verify-pan, digilocker, selfie, eligibility check, verify-bank | Connected |
| Profile | profile, personal, KYC, banks, security, privacy, prefs, refer, appearance, settings, services, activity, txn + receipt, notifications, support, FAQ, tickets, ticket, **Early Salary history + request (cancel)** | employee, kyc, v2 activity, notifications, v2 support tickets (emailed to support), early-salary history/cancel, verify-bank | Connected |
| Goals | dash, create, detail, contributions, reminders, archive | `/api/v2/docs/goals` (imports the existing goal) | Connected |
| Net Worth | dash, assets, liabilities, allocation, history, health, projection | `/api/v2/docs/networth` + `/api/wallet/networth` (kept in sync) + Early Salary liability | Connected |
| Calculators | EMI, SIP | on device | Connected |
| Bill payments | home, billers, fetch, pay, status, history, reminders, complaints | `/api/bbps/*`, v2 activity, support tickets, `/api/v2/docs/reminders` | Connected (categories show Unavailable until a live BBPS provider; demo number gets the full prototype) |
| Insurance Locker | dash, add, detail, documents, renew, claim help | `/api/insurance/policies*`, locker files, `/api/v2/docs/insurance_meta`, support tickets | Connected (OCR not connected: manual entry) |
| Document Locker | dash, categories, add, detail, viewer, consents | `/api/locker/*` (files), `/api/locker/kyc`, `/api/v2/docs/documents_meta` | Connected (secure share links not available yet) |
| Tax Planner | dash, regimes, deductions, salary structure, reports | on device + `/api/v2/docs/tax` | Connected (OCR and share links not connected) |
| HDFC PIXEL | landing, products, eligibility, consent, referral, track | `/api/v2/pixel/*` (server consent + dedupe + admin switch) | Connected (referral model) |
| Expense Management | dash, claims, submit, claim detail, benefits, analytics | `/api/expenses/*`, `/api/vouchers`; approvals screens open the app's approvals (`/api/v2/approvals/*`) | Connected (no corporate card API: shows No card) |

App screens kept (no Claude equivalent; Claude-styled, reachable from Profile > All services): My vehicles (existing
vehicle portal), Vouchers, Group health, Conveyance, Travel, Approvals, KYC full flow, Admin and Employer panels, App features.

## Removed from the user interface
Wallet screens (backend kept), scrolling banners (Claude Home has none), utilities, calculator character, car artwork,
old GitHub layouts (routes redirect).

## Endpoints
See `API_ENDPOINT_INVENTORY.md` (generated from the code: 227 endpoints with auth, body, tables, consumers and status).

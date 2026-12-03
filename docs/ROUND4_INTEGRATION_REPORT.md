# Round 4: Claude skeleton on the GitHub app (brief of 1 Dec 2026)

Branch `feature/claude-ui-emerald` · not pushed, not merged (brief section 12).

## 1. What this round did, against the brief

| Brief item | Status | What changed |
|---|---|---|
| 1 Claude fonts and styles everywhere | Done for type and colour; layouts per page see section 3 | Sora (headings, amounts) + Inter (body), bundled (`lib/fonts.ts`), loaded before the first screen; 1,303 text styles in 79 files given the matching family by codemod; web body font set |
| 2 Remove car, Utilities, calculator man | Done | Home: car banner, "Quick actions" utility grid, stat strip, Build-your-wealth tiles removed; `HeroMascot`, `RisingCoin`, `MiniCalculator` (the calculator character art) deleted from the code |
| 2 Remove Wallet from the customer UI | Done (UI only) | Wallet removed from home, Profile hub, All services. Wallet/withdraw screens, APIs, ledger and employer withdrawal approvals untouched; old deep links still open |
| 3 One scrolling banner, new motion | Done | `components/claude/ClaudeCarousel.tsx`: one card at a time, cross-fade + parallax, slow Ken Burns zoom, story-style progress pills, swipe, pause on touch, Reduce-motion safe. Uses the existing `promo/bn-*.jpg` banners and routes |
| 4 Early Salary History in Profile | Done | `app/my-advances.tsx` (Profile → Money → Early Salary History). Real APIs only; every server state mapped (section 2); Cancel only when the server status is `pending`, with confirm, single submit, server refresh; repayment schedule, receipt, disbursement advice PDF, eligibility banner |
| 5 Lending partner subtle | Done | `LendingPartner` now renders one readable disclosure line everywhere; the full block remains available (`full`) and is kept on the Privacy policy. Lender name is still the placeholder **"demolend Finance"**: set the real lender in `components/LendingPartner.tsx` before go-live |
| 6 Lock on leave + Claude unlock page | Done | Existing `SecurityGate` already locks the moment the app goes to the background (grace only when the app itself opened the camera, file picker or UPI app: existing policy). Lock screen restyled as the Claude returning-user page: obsidian + emerald glow, "Welcome back, name", "Unlock with Face ID or fingerprint", glass keypad, mPIN fallback, OTP route. Native `expo-local-authentication`; nothing simulated |
| 7 Vehicle as a first-class module | Done | Home "Vehicle Locker" card (Claude Document-Locker vehicle glyph in a 3D tile, float + headlight glow) shows saved vehicles and days to the next insurance/PUC renewal; opens the existing `my-vehicle.tsx` (VAHAN lookup via `/api/vehicle/lookup`). Locker tab lights up on it. Location history, travel and conveyance stay separate |
| 8 PIXEL UI | Done | Real PIXEL card fan in the hero; online referral **off** until the HDFC agreement (`/api/v2/me/mode` → `pixel_referral: false`): the flow checks eligibility, then opens HDFC Bank's official page; no consent capture, no false "applied" state |
| 9 Asset versions | Done | `docs/ASSET_INVENTORY.md`: 83 files, 31 unused, 1 duplicate set (icon/favicon/adaptive-icon), 10 banner groups with 4–5 versions each (left/mid/right/jpg/png). Claude art: 10 files in `assets/images/claude/` |
| 10 Demo account 7977537126 | Done | Server decides (`DEMO_MOBILES`, default 7977537126): `/api/v2/me/mode`. The BBPS provider is a mock, so `/api/bbps/bill-fetch` and `/api/bbps/payments` now return 503 "coming soon" for every other user; the Pay screen shows an honest Coming soon page. Demo account sees a DEMO badge. OTP/KYC/auth never bypassed |
| 11 Keep GitHub APIs and workflows | Done | No API path, contract, table or column changed; only the two BBPS endpoints gained the guard above |

## 2. Early Salary states (from the server fields)

| Server data | Shown as | Cancel |
|---|---|---|
| `status = pending` | Under review | Yes |
| `status = approved`, transfer not completed | Approved · sending to bank | No |
| `transfer_status = failed / reversed` | Transfer failed / reversed (+ Get help) | No |
| `transfer_status = refunded` | Refunded | No |
| disbursed / completed transfer, `repayment_status` none or pending | Active | No |
| `repayment_status = partial` | Repayment in progress | No |
| `repayment_status = overdue` | Repayment overdue (+ Get help) | No |
| `repaid = true` or `repayment_status = paid` | Fully repaid | No |
| `status = rejected` | Rejected | No |
| `status = cancelled` | Cancelled | No |
| anything else | the server's value, unmodified | No |

Eligibility banner (from `/api/early-salary/eligibility`): facility off for the company, account blocked,
KYC incomplete (+ Complete KYC), credit check needed (+ Check eligibility), not eligible (server reason),
monthly request limit used, limit below the minimum.

## 3. Page-by-page map (Claude reference → GitHub screen)

| Claude module (scenarios in prototype) | GitHub screen(s) | Look now | Claude layout rebuilt? |
|---|---|---|---|
| Login galaxy | `index.tsx`, `signup.tsx`, `kyc.tsx` (PAN, DigiLocker Aadhaar, selfie face match, bank) | Claude colours, fonts, splash | Splash + lock page yes; login/sign-up/KYC forms keep the GitHub layout (flow and APIs unchanged) |
| Home | `dashboard.tsx` | Claude | Yes |
| Early Salary (13) | `early-salary-request.tsx`, `eligibility.tsx`, `early-salary-history.tsx`, `my-advances.tsx` | Claude colours/fonts | Hero + history + states yes; amount/verify/review/processing/success pages still GitHub layout (next phase) |
| Bill Payments (9) | `pay.tsx`, `credit-card*.tsx` | Claude | Coming soon page for real users; full 15-page Claude journey waits for a live BBPS provider |
| Goal Tracker (4) | `goal-tracker.tsx` | Claude colours/fonts | Next phase (multi-goal needs the planned `goals` tables) |
| Insurance Locker (4) | `my-insurance.tsx` | Claude colours/fonts | Next phase (OCR needs a provider: Coming soon) |
| Document Locker (4) | `document-locker.tsx` | Claude colours/fonts | Next phase |
| Net Worth (7) | `networth-calculator.tsx` | Claude colours/fonts | Next phase |
| Tax (4) | `tax-calculator.tsx` | Claude colours/fonts | Next phase |
| PIXEL (9) | `pixel*.tsx`, `my-card.tsx` | Claude | Yes (referral gated) |
| Expense (3) | `submit-expense`, `expense-history`, `my-approvals`, `approval-detail`, `my-requests`, `expense-timeline` | Claude | Yes for approvals; claim form keeps GitHub layout |
| Profile (7) | `profile-hub`, `profile`, `my-advances`, `activity`, `receipt`, tickets, consents, preferences | Claude | Yes |

Prototype scenario counts (your screenshots are these switchers): Early Salary 13, Bill Payments 9,
PIXEL 9, Net Worth 7, Profile 7, Document Locker 4, Goals 4, Insurance 4, Tax 4, Expenses 3: **64**.
They are developer switches in the prototype; in the real app each one is a real server state or an
error/empty state, never a menu.

## 4. Protected workflows (unchanged)

Login (mobile + OTP, MPIN, biometrics), sign-up, KYC (PAN verify, DigiLocker Aadhaar, selfie face
match, bank penny-drop), CRIF eligibility, early salary request/approve/disburse/repay, expense
submit → supervisor → employer → wallet credit, vouchers, conveyance, travel, group health, vehicle
lookup, location history, corporate card preview, notifications and deep links, employer and admin panels,
wallet ledger and withdrawals (employer approvals).

## 5. Checks

- Backend: 12 new tests pass (adds demo number + BBPS gate); existing suite unchanged (live-server tests fail the same way before and after).
- `tsc --noEmit`: exactly the 20 errors that were already in `admin-panel`, `employer-panel`, `shareFile`; none new.
- `expo export --platform web`: builds. Headless Chromium with mocked API: home, My Advances (5 states), Pay coming soon, PIXEL, plus the earlier screens: no page errors.
- Not tested: real Android/iOS (background lock, biometrics), live Supabase, the real demo account on the server.

## 6. Integration steps

1. `git checkout -b feature/claude-ui-emerald` in your repo, then `git apply claude-ui-full.patch` (or unzip the full project).
2. `cd frontend && npm install --legacy-peer-deps` (adds `@expo-google-fonts/inter` and `@expo-google-fonts/sora`).
3. Backend env (Vercel): optional `DEMO_MOBILES=7977537126` (that is the default). No migration.
4. Set the real lender in `frontend/components/LendingPartner.tsx`.
5. Run `pytest backend/tests`, `npx tsc --noEmit`, `npx expo export --platform web`; then test on a phone: leave the app and return (lock), fingerprint, mPIN fallback, My Advances cancel on a pending request, Vehicle Locker add.
6. Log in as 7977537126 and confirm the DEMO badge and the mock bill flow; log in as any other user and confirm Bill payments shows Coming soon.
7. Merge only after review.

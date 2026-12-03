# How to integrate the Claude UI into the GitHub app

Everything is on branch `feature/claude-ui-emerald` (3 commits on top of `main` 4c92ec3).
The flow, APIs and data are the GitHub app's; the look is the Claude version's.

## What you received

| File | Use it for |
|---|---|
| `claude-ui-final.patch` | Apply all changes to your repo in one command (recommended) |
| `changed-files-complete.zip` | Every new or changed file, complete, at its repo path (copy over your repo) |
| `early-salary-full-project.zip` | The whole project with all changes (no node_modules) |
| `INTEGRATION_GUIDE.md`, `ROUND4_INTEGRATION_REPORT.md`, `ASSET_INVENTORY.md`, `CHANGES_V2_CLAUDE_UI.md` | Steps, what changed and why, states, assets |

## Option A: apply the patch (recommended)

On your computer, in your repo folder:

```bash
git checkout main && git pull
git checkout -b feature/claude-ui-emerald
git apply --check claude-ui-final.patch
git apply claude-ui-final.patch
git add -A
git commit -m "Claude UI on the GitHub app: design system, home, profile, approvals, PIXEL, vehicle, demo gating"
```

## Option B: copy the files

```bash
git checkout -b feature/claude-ui-emerald
unzip -o changed-files-complete.zip -d .
git add -A && git commit -m "Claude UI on the GitHub app"
```

## Install and check

```bash
cd frontend
npm install --legacy-peer-deps      # adds @expo-google-fonts/inter and @expo-google-fonts/sora
npx tsc --noEmit                    # expect only the 20 errors already in admin-panel, employer-panel, shareFile
npx expo export --platform web      # must finish without errors
cd ../backend
python -m pytest -q tests/test_extensions_v2.py tests/test_supervisor_flow.py tests/test_authorization_idor.py
```

Run the full suite against a local server too (`uvicorn server:app --port 8001`, then `pytest backend/tests`).

## Settings

| Where | Setting | Value |
|---|---|---|
| Backend (Vercel env) | `DEMO_MOBILES` | `7977537126` (default; comma-separate to add more) |
| Code | `frontend/components/LendingPartner.tsx` | Replace the placeholder lender "demolend Finance" with the real lender |
| Database | none | No migration; new data uses the existing fallback store |

## Test on a phone (Expo / EAS build)

1. Open the app: emerald "Your Financial Universe." splash, then sign in (OTP, MPIN, biometrics unchanged).
2. Leave the app and come back: the Claude "Welcome back" lock appears; unlock with fingerprint/face or mPIN.
3. Home: no car, no utilities grid, no calculator art; one carousel; Vehicle Locker card; bell and avatar work.
4. Profile → Money → Early Salary History: statuses; Cancel only on a pending request.
5. As 7977537126: DEMO badge; Bill payments works with mock data. As any other user: Bill payments shows Coming soon.
6. My Card → HDFC PIXEL: eligibility check, then HDFC Bank's site (no in-app referral yet).
7. Approvals (as a manager), tickets, receipts, EMI/SIP, consents, notification preferences.
8. Employer and admin panels: unchanged behaviour (colours only).

## Push and deploy (when you decide)

```bash
git push -u origin feature/claude-ui-emerald
```

Open a pull request into `main`, review it, merge, and let Vercel/EAS build as usual.

## Roll back

Revert the merge commit. The colour, font and style passes are value-only edits; the new screens and
`/api/v2` routes are additive, so nothing else depends on them.

## What is Claude-identical and what is styled

- **Rebuilt to the Claude layout:** splash, home, bottom nav, lock screen, profile hub, early salary history,
  activity, receipts, EMI/SIP, approvals inbox/detail/timeline/delegation/pre-spend, tickets, consents,
  notification preferences, all services, PIXEL, Vehicle Locker card, Coming soon pages.
- **GitHub layout with the Claude skin** (fonts, colours, borderless shadow cards, pill buttons, round
  header buttons, soft inputs, Claude tile icons instead of emojis): early salary request, eligibility, KYC,
  sign-in/sign-up, goals, insurance, documents, net worth, tax, wallet-related screens, expenses, vouchers,
  conveyance, travel, group health, my vehicle, my card, help, security. Their step-by-step flows are the
  GitHub flows by design; rebuilding each into the Claude page-by-page layout is the next phase.

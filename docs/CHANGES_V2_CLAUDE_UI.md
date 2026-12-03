# V2: Claude look (emerald) on the GitHub app, plus HDFC PIXEL in My Card

Branch: `feature/claude-ui-emerald` · 30 Nov 2026

The GitHub app stays the main app: every workflow, route, API, rule and data flow works exactly
as before. What changes is how it looks (Claude colours, icons, cards, nav, splash) and the
features added on top (V2 screens and the HDFC Bank PIXEL journey).


## 0. Round 3: Claude home page and Claude footer (latest)

The home page now follows the Claude home section by section. Your **banner ads (poster slider)**,
**Build-your-wealth tiles** and the car banner are kept as they were, now with Claude motion
(slow float + emerald shine). Every button opens an existing GitHub screen.

| Claude home section | Before (GitHub home) | Now |
|---|---|---|
| Header | "Welcome back" + name, plain avatar, settings | Claude header: avatar with gold-emerald ring (opens Profile hub), "Good morning/afternoon/evening", first name, company name in gold, appearance button, bell with glowing unread dot, settings for admin/employer |
| Hero card | White-to-green card with the person photo, big uppercase button | Claude hero: status chip (Eligible / KYC needed / Check eligibility / Add bank / Not available / Couldn’t load), "Your Salary. Before Payday.", Available amount, "Access Now" pill, Next salary, floating early-salary slab with gold coin, fee and lending-partner note. **Same steps and actions** (KYC → eligibility → bank → apply, retry, blocked) |
| Quick actions | Submit, Wallet, Credit card, Bill pay | Submit, Wallet, My Card, History as Claude 3D tiles (Credit card and bills moved to "Payments, simplified.") |
| Payments, simplified. | Missing | Claude metallic icons: Electricity, Mobile Recharge, Credit Card Payment, Broadband, Gas, View All |
| Locker bento | Missing | "Protection, organised." with your next 2 policy renewals from the insurance API + View Policies; "Dream it. Achieve it." + Create Goal; "Your documents. Always with you." (PAN, Aadhaar, Passport) + Open Locker |
| Financial Intelligence | Tax photo card only | EMI Calculator, SIP Calculator, "Know Your Worth" + Calculate (net worth), "Smarter Tax Planning" + Calculate Tax |
| Expense Management | Missing | Claude card with the green card + receipt art, "Open" goes to My requests (claims and pre-spend) |
| HDFC Bank PIXEL | Missing | Claude card fan (pink and yellow PIXEL cards, gently tilting) + Apply Now (to the PIXEL journey) |
| Page footer | Lending partner block | Lending partner block kept, then "Built for the way India moves." over the Mumbai skyline (Gateway of India) |
| Bottom nav | 5 tabs: Home, Wallet, Card (round centre button), History, Menu | **Claude nav**: floating glass bar, 4 tabs Home · Pay · Locker · Profile, Claude line icons, emerald active state with soft glow pill and a radiant bar above it. Wallet, My Card, PIXEL and payments light up Pay; Documents, Insurance, Goals, Net worth, Tax light up Locker; menu, KYC, support, settings light up Profile. Wallet, My Card and all history screens are also in Profile hub → Money |

Art: the 3D images are the Claude prototype's own renders, saved as images in
`frontend/assets/images/claude/` (hero-salary, locker-insurance, locker-goals, locker-documents,
intel-networth, intel-tax, expense-card, pixel-pink, pixel-yellow, skyline).

New in round 3: `components/claude/ClaudeHeroCard.tsx`, `components/claude/HomeSections.tsx`, the 10 images.
Changed in round 3: `app/dashboard.tsx` (header, hero, sections), `components/AppFooter.tsx` (Claude nav),
`components/OptionTile.tsx` (opt-in `claudeMotion`), `app/profile-hub.tsx` (Wallet, My Card, history rows),
`components/claude/icons.tsx` (exact nav icons). `components/EarlySalaryHeroCard.tsx` is kept unchanged (no longer used on the home page).

Checked: web build, 0 new TypeScript errors, 11 backend tests pass, home scrolled top to bottom and the
nav on Home and Pay screens in headless Chromium with no page errors.
Note: the PIXEL card images are HDFC Bank brand art from the Claude prototype; use them only with HDFC Bank's permission under the referral agreement.

## 1. Round 2 (colours, icons, PIXEL): what changed, and what it was before

| Area | Before (GitHub app) | Now |
|---|---|---|
| Colours | Deep teal + mint on most screens, pista green on the dashboard and nav, Tailwind blue/slate on admin and employer panels | Claude emerald everywhere: Royal Emerald `#046A4D`, Radiant `#00B97B`, Deep Forest `#003D2B` on Claude's pearl palette (bg `#F7F9F8`, ink `#101C17`, grey `#566A5F`); Claude gold, purple, cyan, sapphire, pink, copper accents; Claude error `#C62B3A` |
| Launch | Spinner | Claude "Your Financial Universe." galaxy splash in emerald (2.3 s, once per launch, tap to skip). Login unchanged; no invitation code |
| Home banners and photo | Hero photo, Build-your-wealth tiles, car banner, poster banners | **Unchanged** (same images, same order, same taps). Posters gain the Claude float + emerald shine |
| Home, around them | Gradient circles with Material icons | Claude 3D tile icons for quick actions; new "Payments, simplified." row with the **exact Claude metallic icons**; new HDFC PIXEL card; new "Money tools" row (EMI, SIP, Activity, Approvals) |
| Avatar / bell | Avatar not tappable, no bell | Avatar opens the Profile hub; bell with pulsing unread dot |
| Bottom nav | Pista pills, coloured Ionicons | Claude glass bar: line icons, grey when idle, soft-mint pill with emerald icon when active, emerald card button. Same 5 tabs and routes |
| Emoji icons | 🍔 ⛽ 💊 🛍️ 📱 ✈️ 🚕 📎 🍽️ 🤝 📦 🧾 💰 🕒 as icons | Claude 3D tiles with the same meaning (My Card perks, claim categories, claim journey strip, wallet actions) |
| My Card | Corporate perk card preview | Same card and spend flow, plus **HDFC Bank PIXEL**: compare, where you earn, eligibility, consent, continue to HDFC Bank, track |
| V2 screens (profile hub, activity, receipts, calculators, approvals, tickets, consents) | Pista styling | Claude emerald styling and Claude icons |

## 2. HDFC Bank PIXEL journey (referral model, as in the Claude prototype)

`My Card` or the home card → `/pixel` (cards, where you earn, compare) → `/pixel-card?id=play|go`
(fees, rewards, limits, exclusions, eligibility) → `/pixel-apply`:
1. Choose PIXEL Play or Go, RuPay or Visa
2. Indicative eligibility against HDFC Bank's **published** criteria (age 21–60; Play: net monthly income above Rs 25,000; Go: above Rs 12,000; self-employed ITR above Rs 6 lakh). Salary is pre-filled from the profile. Never shown as approval
3. Three consents (share listed details with HDFC Bank, contact, terms read), recorded with date and shown in Privacy and consent
4. Reference `ARH-PX-XXXXXXXX` created, then "Continue to HDFC Bank" opens the official page

`/pixel-track` shows the timeline. HDFC Bank sends no status to us, so the customer updates it from
the bank's SMS/email and it is labelled "self-reported". A second referral for the same card within
30 days is blocked unless the customer continues anyway.

Product facts live in `frontend/lib/pixel.ts`, copied from the Claude prototype (official HDFC Bank
page checked 28 Nov 2026). Four source conflicts are listed in that file; the stricter or official value is used.
**Before launch:** sign a referral agreement with HDFC Bank and re-check every fact.

## 3. Files

New (33)
- Backend: `backend/extensions_v2.py`, `backend/tests/test_extensions_v2.py`
- Design system: `frontend/lib/emerald.ts`, `frontend/components/claude/{icons.tsx, metalIcons.ts, ui.tsx, motion.tsx, Timeline.tsx, ClaudeSlider.tsx, PixelCardArt.tsx}`, `frontend/components/UniverseSplash.tsx`
- Logic: `frontend/lib/{calculators.ts, receipt.ts, pixel.ts}`
- Screens: `profile-hub, activity, receipt, emi-calculator, sip-calculator, all-services, support-tickets, support-ticket-new, support-ticket, notification-preferences, consents, refer, my-approvals, approval-detail, expense-timeline, prespend-request, my-requests, approval-delegation, pixel, pixel-card, pixel-apply, pixel-track`
- Docs: this file

Changed (63 existing files)
- **Colour values only** in 57 screens/components: each hex is swapped for its Claude role equivalent (table in section 4). No logic, layout or text changed in these.
- Small additions: `backend/server.py` (+4 lines, mounts `/api/v2`), `_layout.tsx` (splash), `dashboard.tsx` (bell, avatar link, icons, 3 new sections, animations), `AppFooter.tsx` (Claude icons and active style), `PromoBanner.tsx` (opt-in `claudeMotion`), `profile.tsx` ("More" menu group), `my-card.tsx` (PIXEL section, tiles instead of emojis), `submit-expense.tsx` and `wallet.tsx` (tiles instead of emojis), `theme.tsx` (palette values).
- Not touched: `lib/bankThemes.ts` (real bank card colours), the illustration's skin and clothing colours, all images.

## 4. Colour mapping (old → Claude)

| Role | Old | Claude |
|---|---|---|
| Primary | `#12554F` teal, `#2563EB` blue, `#4F7F30` / `#7DB24F` pista | `#046A4D` Royal Emerald |
| Deep | `#0B3B3A`, `#1D4ED8` | `#003D2B` Deep Forest |
| Bright | `#22B57E`, `#B2DA8B`, `#A8D47E` | `#00B97B` Radiant |
| Soft fill | `#DCF3E7`, `#DBEAFE`, `#F3F9EC` | `#E4F4EE` / `#F1F7F4` |
| Background | `#F3F7F5`, `#F8FAFC` | `#F7F9F8` |
| Text / grey | `#0E2321`, `#0F172A` / `#5E7370`, `#64748B` | `#101C17` / `#566A5F` |
| Lines | `#E7EEEB`, `#E5E7EB`, `#EDF3E6` | `#E5ECE8` |
| Error | `#DC2626`, `#D2463D` | `#C62B3A` |
| Gold | `#E7A93C`, `#FBEBCC` | `#B38B45`, `#FAF1DF` |
| Orange | `#F97316`, `#EA580C` | Copper `#B87333`, `#A5622A` |
| Purple | `#7C3AED`, `#9461D6` | `#9333EA` |

## 5. New API (`/api/v2`, login required; also re-checked by the existing auth middleware)

Everything from the first V2 round (activity, receipts, tickets, preferences, consents, approvals
inbox/decide/respond/timeline, pre-spend, delegation) plus:

| Method | Path | Notes |
|---|---|---|
| GET | `/pixel/applications` | Own applications only |
| POST | `/pixel/referral` | Needs all 3 consents; 30-day duplicate guard (`force` to override) |
| POST | `/pixel/applications/{id}/status` | Self-reported status, validated against the bank's status list; owner only |

## 6. Tests

| Check | Result |
|---|---|
| New backend tests (`test_extensions_v2.py`) | 11 passed: routes mounted, old routes intact, self-approval blocked, delegation window, duplicate detection, timeline states, receipt masking, PIXEL consents + duplicate guard + self-reported status, PIXEL privacy between users |
| Existing backend suite | Same result as before the change (73 tests need a live server on localhost:8001 and fail the same way with or without this branch) |
| TypeScript | Same 20 errors as before in `admin-panel.tsx`, `employer-panel.tsx`, `shareFile.ts`; 0 new |
| Web build + headless Chromium (390 × 844, mocked API) | 27 screens render, no page errors; avatar opens Profile hub; bell opens Notifications |
| Not tested | Real Android / iPhone, live Supabase, the HDFC Bank site handoff on a phone |

## 7. Known limits

1. **Dark mode:** Claude's default is the dark obsidian palette. This branch uses Claude's light pearl palette because every GitHub screen, banner and photo is built for light. The splash uses obsidian. Full dark mode is a follow-up (every screen needs a dark check).
2. **Text emojis:** emojis inside sentences (for example the mascot speech bubbles "What kind of claim today? 📝") are copy, not icons, and were left as written.
3. **Admin and employer panels:** recoloured to emerald only; their layouts are not Claude designs (Claude has no full admin panel).
4. **PIXEL:** referral only, no HDFC API; status is self-reported; facts need re-checking with HDFC Bank.
5. Everything listed in the first V2 round still applies (receipt images for approvers, multi-level rules, escalation, maker-checker, notification preference filtering, referral rewards).

## 8. Rollback

Revert the merge. Nothing else depends on it, and no database migration was made.
The colour change is a pure value swap (section 4), so it can also be reverted on its own by restoring those 57 files.

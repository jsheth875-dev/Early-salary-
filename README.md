# Advance Money / Advance Money

Earned-wage-access app for employees, employers and admins: salary advances,
wallet, expenses, conveyance and travel requests, bill payments, vouchers,
insurance and more.

| Part | Tech | Folder |
|---|---|---|
| Mobile + web app | Expo SDK 57, React Native 0.86, expo-router, TypeScript | `frontend/` |
| API | FastAPI (Python 3.11) on Vercel serverless | `backend/server.py`, entry `api/index.py` |
| Database / storage | Supabase (Postgres + RLS) | `backend/schema.sql`, `backend/migrations/` |
| Hosting | Vercel (web + API), EAS Build (Android/iOS) | `vercel.json`, `frontend/eas.json` |

## Folder structure

```
api/index.py              Vercel entry point -> backend/server.py
backend/
  server.py               FastAPI app (all routes)
  notification_engine.py  push / email notifications
  schema.sql, migrations/ database schema
  tests/                  API tests (default target http://localhost:8001)
  .env.example            backend settings template (copy to backend/.env)
frontend/
  app/                    screens (expo-router: file name = route)
  components/             shared UI
  lib/                    auth, session, API cache, PIN, timing helpers
  hooks/, services/       notifications
  .env.example            app settings template (copy to frontend/.env)
docs/                     product notes, security & notification docs
GUIDE.md                  run locally, build APK, deploy, Play Store
CHANGES.md                what was fixed in this version
```

Native `android/` and `ios/` folders are **not** committed: EAS generates them
from `frontend/app.json` on every build (Expo CNG).

## Quick start

See **[GUIDE.md](GUIDE.md)**. Short version:

```bash
# backend
cd backend && python -m venv .venv && .venv\Scripts\activate
pip install -r requirements.txt && copy .env.example .env   # fill in keys
uvicorn server:app --reload --port 8001

# app
cd frontend && copy .env.example .env && npm install
npx expo start
```

## Important settings

| Variable | Where | Purpose |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | backend | database |
| `JWT_SECRET` | backend | login tokens (never change after go-live) |
| `SMTP_*` | backend | password-reset emails |
| `ALLOWED_ORIGINS` | backend | websites allowed to call the API |
| `ALLOW_UNPAID_WALLET_TOPUP` | backend | demo only; keep unset in production |
| `EXPO_PUBLIC_BACKEND_URL` | frontend / `eas.json` | which API the app talks to |

Never commit `.env` files or keys.

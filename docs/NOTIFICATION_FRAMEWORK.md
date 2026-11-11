# Advance Money Notification Framework

## Folder Structure
- `backend/notification_engine.py` - FastAPI notification repository, FCM sender, logger, admin APIs, in-app APIs, scheduler.
- `backend/schema.sql` - notification database tables, indexes, RLS policies, and safe migration columns.
- `frontend/hooks/useNotifications.ts` - Android FCM token registration, refresh listener, foreground/background tap handling, unread count.
- `frontend/app/notifications.tsx` - in-app notification center with search, filters, pagination, read/delete, history.
- `frontend/lib/deepLinks.ts` - controlled deep-link routing map.
- `supabase/functions/*` - reusable Edge Functions for instant, bulk, scheduled, insurance, repayment, and cleanup jobs.

## Environment Variables
Backend/Vercel:
- `SUPABASE_URL`
- `SUPABASE_KEY`
- `JWT_SECRET`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_BASE64`

Supabase Edge Functions:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_BASE64`

Frontend:
- `EXPO_PUBLIC_BACKEND_URL`

Firebase credentials must never be stored in React Native, Expo config, Git, or public environment variables.

## Firebase Setup
1. Create or open the Firebase project for Advance Money.
2. Add Android app and download `google-services.json` for native builds.
3. Enable Firebase Cloud Messaging.
4. Create a service account key.
5. Store the service account JSON in Vercel/Supabase secrets as base64 or raw JSON.
6. Do not include the private key in the mobile bundle.

## Database Migration
Run `backend/schema.sql` in Supabase SQL editor or through your migration pipeline. The migration uses `CREATE TABLE IF NOT EXISTS` and `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` to avoid breaking existing production tables.

## API Summary
User APIs:
- `POST /api/notifications/register-token`
- `DELETE /api/notifications/token/{device_id}`
- `GET /api/notifications`
- `GET /api/notifications/unread-count`
- `PATCH /api/notifications/{log_id}/read`
- `PATCH /api/notifications/{log_id}/clicked`
- `POST /api/notifications/mark-all-read`
- `DELETE /api/notifications/{log_id}`

Admin APIs:
- `POST /api/admin/notifications`
- `GET /api/admin/notifications`
- `GET /api/admin/notifications/{notification_id}/reports`
- `POST /api/admin/notifications/{notification_id}/send`
- `POST /api/admin/notifications/{notification_id}/duplicate`
- `DELETE /api/admin/notifications/{notification_id}`
- `POST /api/admin/notifications/run-scheduler`

## Scheduler
Recommended cron:
- Daily insurance and repayment reminder job: call `POST /api/admin/notifications/run-scheduler` from a secured job runner.
- Supabase Edge Functions can also be scheduled:
  - `sendInsuranceReminder`
  - `sendRepaymentReminder`
  - `cleanupInvalidTokens`

Insurance reminder duplicate prevention uses a deterministic `dedupe_key` per policy, reminder type, and day.

## Testing Checklist
- Login on Android physical device and confirm token saved in `notification_tokens`.
- Logout and confirm that device token is deleted.
- Login on two devices and confirm both tokens remain active.
- Send Admin broadcast to all users and confirm in-app history appears.
- Send Admin broadcast to selected corporate and confirm other employers do not receive it.
- Send Admin broadcast to one employee ID and confirm only that user receives it.
- Open a foreground notification and confirm unread count increases.
- Tap a background/killed notification and confirm deep link opens the correct screen.
- Mark one notification read.
- Mark all notifications read.
- Delete one notification from history.
- Schedule a notification and run scheduler after the scheduled time.
- Add an insurance policy with renewal dates at 30, 15, 7, 1, 0, and overdue windows and run scheduler.
- Re-run insurance scheduler same day and confirm duplicate reminders are not created.
- Trigger repayment scheduler for a due installment.
- Upload a rich image notification and confirm image URL/base64 renders where the OS supports rich push.

## Security Review
- Firebase service account stays server-side only.
- Every notification user route requires JWT.
- Every admin broadcast/report/scheduler route requires Admin JWT.
- Users can only read, mark, click, or delete their own notification logs.
- Admin can broadcast; client-supplied `user_id` is not trusted for token registration.
- RLS is enabled on new notification tables for direct Supabase access.
- Deep links are restricted to a known route allow-list.
- Basic rate limiting protects token registration and admin notification creation.

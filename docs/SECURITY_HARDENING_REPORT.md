# Security Hardening Report

Date: 2026-07-21

## Scope

Reviewed frontend route access, backend API authentication, role authorization, ownership checks, local cache behavior, and Supabase RLS policy coverage for sensitive financial and employee data.

## Vulnerabilities Found And Fixed

1. Protected frontend routes could be opened directly.
   - Files: `frontend/app/_layout.tsx`, `frontend/lib/auth.ts`, `frontend/app/login.tsx`, `frontend/app/admin.tsx`, `frontend/app/employer.tsx`
   - Fix: Added a centralized root route guard. Unauthenticated users are redirected to `/login`. Authenticated users are redirected away from public auth pages to their role home. Role mismatches are redirected to the proper role dashboard before protected screens render.

2. Admin and employer aliases were not explicitly guarded.
   - Files: `frontend/lib/auth.ts`, `frontend/app/admin.tsx`, `frontend/app/employer.tsx`, `frontend/app/_layout.tsx`, `frontend/components/AppFooter.tsx`
   - Fix: Added `/admin` and `/employer` aliases and mapped them to admin/employer roles. Footer navigation is hidden for these protected panel routes.

3. Sensitive screens could render before auth resolution.
   - Files: `frontend/app/_layout.tsx`
   - Fix: Added an auth loading gate so the stack is not rendered until token and role checks complete.

4. Client-side role routing was scattered.
   - Files: `frontend/lib/auth.ts`, `frontend/app/_layout.tsx`
   - Fix: Centralized role-to-route and route-to-role mapping for Admin, Employer, Employee, and Customer.

5. Backend JWTs were decoded but not checked against the current user record.
   - Files: `backend/server.py`
   - Fix: Added `assert_jwt_user_is_current` and integrated it into `require_user` and API middleware. Protected requests now fail if the account was deleted, role changed, employee/employer ids changed, or account is blocked.

6. Some protected APIs relied only on path-prefix middleware.
   - Files: `backend/server.py`
   - Fix: Added explicit dependencies to admin CRUD/settings/group-health routes, employer settings/reports/download/bulk-upload routes, BBPS catalog endpoints, logout, disbursement, and repayment actions.

7. Employer bulk upload trusted client-provided `employer_id`.
   - Files: `backend/server.py`
   - Fix: Bulk upload now resolves the employer id from the authenticated employer token unless an admin is explicitly operating on a supplied employer id.

8. Employer report/settings endpoints trusted mutable query parameters.
   - Files: `backend/server.py`
   - Fix: Employer users are forced to their own `sub` as employer id. Admins may still query explicit employer ids.

9. High-risk financial actions needed explicit role guards.
   - Files: `backend/server.py`
   - Fix: Admin disbursement, admin repayment marking, employer repayment marking, and group-health document upload/update now have explicit role dependencies.

10. Supabase RLS was disabled on sensitive tables.
    - Files: `backend/schema.sql`
    - Fix: Enabled RLS on users, expenses, salary, wallet, vouchers, withdrawals, insurance, locker, credit card, BBPS, group-health, conveyance, location, settings, password reset, and notification tables.

11. Supabase policies were incomplete and notification policies depended on `auth.uid()` only.
    - Files: `backend/schema.sql`
    - Fix: Added JWT helper functions and scoped policies for admin, employer, employee, and customer access. Notification ownership now uses the app JWT subject.

12. Local credit-card cache could leak previous-user data on a shared device during offline fallback.
    - Files: `frontend/app/credit-card.tsx`, `frontend/app/credit-card-detail.tsx`, `frontend/app/dashboard.tsx`
    - Fix: Offline card/payment cache reads are now filtered by the authenticated employee id.

## Validation

- `python -m py_compile backend\server.py` passed.
- `npm.cmd run build` passed and exported protected routes including `/admin`, `/employer`, `/login`, `/dashboard`, `/wallet`, and `/employer-panel`.
- `python -m pytest backend\tests\test_authorization_idor.py` passed, 5/5.
- `python -m pytest backend\tests\test_auth_and_admin.py` could not run in this sandbox because it targets an external preview host and network access was blocked with `WinError 10013`.

## Remaining Operational Steps

1. Run the updated `backend/schema.sql` in Supabase SQL Editor to apply the RLS changes.
2. Deploy the frontend/backend commit to production.
3. Re-run the external auth/admin test suite from an environment with approved network access.

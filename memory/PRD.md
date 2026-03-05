# Employee Voucher & Early Salary App - PRD

## Original Problem Statement
Mobile employee voucher application using Expo, with a primary "Early Salary" feature. Includes:
- Employee-facing app with Early Salary, Dashboard, Wallet, Vouchers, Profile
- Role-Based Access: Employee, Employer, Admin panels
- Admin Panel with PDF reports, user management
- Forgot Password flow
- Push Notifications

## Tech Stack
- **Frontend**: React Native, Expo, Expo Router, TypeScript
- **Backend**: Python, FastAPI
- **Database**: MongoDB
- **Libraries**: expo-print, expo-sharing (for PDF reports)

## Architecture
```
/app
├── backend/
│   ├── server.py          # All API endpoints
│   ├── tests/             # pytest test files
│   └── .env               # MONGO_URL, DB_NAME
└── frontend/
    ├── app/
    │   ├── _layout.tsx        # Route definitions
    │   ├── index.tsx          # Login page
    │   ├── signup.tsx         # Employee signup (role hardcoded)
    │   ├── forgot-password.tsx # Password reset flow
    │   ├── dashboard.tsx      # Employee dashboard
    │   ├── admin-panel.tsx    # Admin management
    │   ├── employer-panel.tsx # Employer interface
    │   └── (other screens)
    └── .env               # EXPO_PUBLIC_BACKEND_URL
```

## Key API Endpoints
- POST /api/signup - Employee registration
- POST /api/login - Auth with role-based redirect
- POST /api/forgot-password - Generate reset token (MOCKED - returns token directly)
- POST /api/reset-password - Reset password with token
- GET /api/admin/users - All users (admin)
- GET /api/admin/analytics - Platform analytics (admin)
- PUT /api/admin/users/{id}/role - Update user role
- DELETE /api/admin/users/{id} - Delete user

## DB Schema
- **users**: id, name, email, mobile, password_hash, role, employee_id, created_at
- **employees**: id, name, email, monthly_salary, joining_date, bank details
- **early_salary_requests**: id, employee_id, amount, fee, status, dates
- **vouchers**: id, employee_id, name, balance, total, expiry, category
- **password_resets**: token, email, created_at, used

## What's Implemented
- [x] Username/password auth with signup and login
- [x] Role-based access (employee/employer/admin)
- [x] Employee Dashboard with Early Salary card
- [x] **Dashboard Horizontal Sliders** - Voucher History and Expense History displayed as horizontal swipeable card carousels (March 2026)
- [x] Admin Panel (Overview, Early Salary, Vouchers, Users, Reports tabs)
- [x] **Admin Panel Revamp (Employer-wise)** - Complete rewrite with:
  - Employer filter/search bar with picker modal
  - 6 tabs: Overview, Employers, Employees, Expenses, Early Salary, Vouchers
  - Add Employer (name, email, password, company)
  - Add Employee under specific employer
  - Employer-wise analytics (employees, pending expenses, disbursed, vouchers)
  - All data filtered by selected employer
- [x] User Management (view, change role, delete)
- [x] PDF Report generation (Analytics, Salary, Vouchers, Users)
- [x] Forgot Password flow (backend + frontend)
- [x] Web-compatible alerts (showAlert replaces Alert.alert)
- [x] Null-safe user rendering in Admin Panel
- [x] **Data consistency fix** - Admin and Employee views now show same voucher/salary data
- [x] Dedicated admin endpoints (/api/admin/early-salary, /api/admin/vouchers)
- [x] Consistent API response format ({success, data}) across all endpoints
- [x] **Complete Employer Panel** with 6 tabs: Dashboard, Employees, Expenses, Early Salary, Vouchers, Reports
  - Add/Delete Employees with full profile (name, email, designation, dept, salary, bank details, address)
  - Approve/Reject Expenses
  - Approve/Reject/Disburse Early Salary requests
  - Create & Issue UPI Vouchers
  - UPI Voucher History & Reports
  - Early Salary History & Reports with summaries
- [x] **Submit Expense** - Full form with categories, amount, description + real backend API + success screen
- [x] **Employee Expense History** - Dashboard shows "My Expenses" with status badges (approved/pending/rejected), dedicated expense-history page with filters and summaries
- [x] **Role-based auth redirect** - Admin→admin-panel, Employer→employer-panel, Employee→dashboard
- [x] **Proper logout** on Admin/Employer panels (was incorrectly going to employee dashboard)
- [x] Bottom tab navigation (Wallet, Voucher, Profile)
- [x] **Bulk Employee Upload** - Employer can download Excel template and upload employees in bulk
- [x] **Employee Edit** - Employer can edit employee details via edit button on employee cards
- [x] **Admin Platform Settings** - Admin can configure platform fees (Employee % and Employer %)
- [x] **Employer Delete** - Admin can delete employers (with all associated data)
- [x] **Voucher Creation Enhancement** - Search employee by name, filter by department
- [x] **Metro Bundler Cache Fix** - Resolved persistent caching issue affecting frontend updates
- [x] **PDF Monthly Reports - Employer Panel** - Monthly reports with filters (Month, Employee), includes:
  - Early Salary Report with Date, Employee Name, Amount, Fee, Status
  - Expense Report with Date, Employee Name, Category, Amount, Status
  - Voucher Report with Name, Employee, Category, Total, Balance
  - Download PDF buttons for each report
- [x] **PDF Employer Report - Admin Panel** - Employer-wise detailed PDF reports with:
  - Analytics summary (Employees, Disbursed, Expenses, Vouchers)
  - Early Salary requests table
  - Expenses table
  - Vouchers table

## Recent Fixes (March 2026)
- **Slab-wise Platform Fees Fix (March 5)** - Platform fees in Early Salary Request page now use dynamic fee slabs from admin settings instead of hardcoded values. Fees are calculated based on employer-specific or global settings.
- **Delete Confirmation Dialogs (March 5)** - Added `window.confirm` for web and `Alert.alert` for native to show confirmation before:
  - Deleting Employers (Admin Panel Overview & Employers tab) - Shows warning about cascade delete
  - Deleting Employees (Admin Panel & Employer Panel)
  - Delete buttons now visible on Overview tab employer cards
- **Early Salary Withdrawal Limit Fix (March 5)** - Fixed critical bug where employees were blocked after 1 request even when max allowed was 5. The eligibility check now correctly counts requests and compares against `max_withdrawals_per_month` setting. Also uses employer-specific settings when available.
- **Employer-Specific Settings (March 5)** - Settings are now employer-wise. Admin can select an employer and configure fee slabs, salary limits, etc. for that specific employer. Shows info banner indicating whether editing global or employer-specific settings.
- **Fee Slabs Display Fix (March 5)** - Fixed issue where existing slabs were disappearing when adding new slabs. Removed duplicate `get_platform_settings` function that was causing the old format settings to be returned.
- **P0 Native Crash Fix (March 5)** - Fixed critical crash on Expo Go/APK when clicking Employee or Reports tabs in Employer Panel. Root cause: `handleDownloadTemplate` function used web-only APIs (`window.URL.createObjectURL`, `document.createElement`) without Platform.OS check. Fix: Added platform check and native implementation using `expo-file-system/legacy` and `expo-sharing`.
- **Admin Panel Styles Fix (March 5)** - Added missing styles for fee slabs UI: `slabRow`, `slabInfo`, `slabRange`, `slabFee`, `slabDeleteBtn`, `addSlabSection`, `addSlabTitle`, `addSlabRow`, `addSlabBtn`, `addSlabBtnText`.
- **Dashboard Horizontal Sliders (March 5)** - Replaced vertical list display with horizontal swipeable card carousels for Voucher History and Expense History sections. Cards show all relevant details including balance, status, dates, with "Use Now" and "Details" buttons.
- Fixed Metro bundler caching issue that prevented UI changes from reflecting
- Added missing `handleEditEmployee` function in employer-panel.tsx
- Added `name` field to voucher form state
- Fixed voucher creation validation to use correct field name
- Added employer delete endpoint and UI (with cascade delete of all associated data)
- Added admin settings UI with platform fee configuration
- Fixed login redirect timing with setTimeout
- Added date picker input for Joining Date field in Add Employee form
- Verified N+1 query optimizations are in place for all employer endpoints
- Updated ROADMAP.md with comprehensive P0/P1/P2/P3 task list

## Test Accounts
- Employee: test_fix@example.com / newpass123
- **Admin: Admin / Admin123** (primary admin account)
- **Employer: Employer / Employer123** (primary employer account)
- Admin: mepriyankajain31@gmail.com (role=admin, use forgot-password to reset)
- Employer: rajeshjain143@gmail.com (role=employer)

## Known Limitations
- Forgot Password returns token in API response (MOCKED - no email sent)
- Placeholder pages have UI only, no backend logic
- expo-print PDF generation may not work in web preview
- Date picker calendars not yet implemented (using HTML date input for web)
- Push notifications installed but not implemented

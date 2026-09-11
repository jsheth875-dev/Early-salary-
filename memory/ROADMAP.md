# Prioritized Backlog

## P0 - Completed ✅
- [x] Fix Signup Flow (was broken due to undefined `roles` variable)
- [x] Fix Admin Panel "Users" Tab (crash on null user fields)
- [x] Remove Admin/Employer from Signup (employee only)
- [x] Implement Forgot Password (backend + frontend)
- [x] Fix Alert.alert for web platform (replaced with web-compatible showAlert)
- [x] Fix Metro Bundler Caching Issue (clearing .expo, .metro-cache, node_modules/.cache)
- [x] Bulk Employee Upload (Template download + Excel upload)
- [x] Employee Edit functionality (edit button on employee cards)
- [x] Admin Platform Settings (Employee/Employer fee configuration)
- [x] Employer Delete with cascade (delete all associated data)
- [x] Voucher Creation Enhancement (name field, employee search/filter)
- [x] N+1 Query Optimization (bulk data fetching in employer endpoints)
- [x] Date Picker for Joining Date and Voucher Expiry (HTML date input for web)

## P1 - In Progress / Next Up
- [ ] Push Notifications (expo-notifications installed, needs integration)
- [ ] PDF Reports testing/refinement in admin panel
- [ ] Refactor server.py (2000+ lines - break into APIRouter modules)

## P2 - Upcoming
- [ ] Complete "Pay via UPI" flow (currently placeholder)
- [ ] QR Code Scanning feature (Scan tab)
- [ ] Flesh out Profile screens:
  - [ ] Bank Details (view/edit bank info)
  - [ ] Security & Privacy settings
  - [ ] Help & Support page
  - [ ] Notifications settings
- [ ] Employee Early Salary History page enhancements
- [ ] Employer reports PDF export

## P3 - Future/Backlog
- [ ] Real email integration for password reset (currently mocked)
- [ ] Refactor admin-panel.tsx into smaller components
- [ ] Refactor employer-panel.tsx into smaller components
- [ ] Move API logic from components to service files
- [ ] Add proper JWT-based auth tokens with refresh
- [ ] Implement actual push notification system with backend token storage
- [ ] Mobile-native date pickers (react-native-calendars for iOS/Android)
- [ ] Employee onboarding wizard
- [ ] Employer analytics dashboard with charts
- [ ] Expense receipt image upload
- [ ] Voucher QR code generation
- [ ] Multi-language support (i18n)
- [ ] Dark mode theme

## Technical Debt
- [ ] Fix deprecated shadow* style props (use boxShadow)
- [ ] Fix duplicate React key warnings for repeated employee IDs
- [ ] Add proper TypeScript types for API responses
- [ ] Add unit tests for backend endpoints
- [ ] Add E2E tests for critical flows

## Last Updated
March 4, 2026

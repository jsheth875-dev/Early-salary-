# Changelog

## March 5, 2026

### P0 Native Crash Fix
- **Fixed** `handleDownloadTemplate` in `employer-panel.tsx` using web-only APIs without Platform.OS check
  - Root cause: `window.URL.createObjectURL`, `document.createElement`, `document.body.appendChild` crash on native
  - Solution: Added Platform.OS check, native implementation uses `expo-file-system/legacy` + `expo-sharing`
- **Added** missing styles in `admin-panel.tsx` for fee slabs UI:
  - `slabRow`, `slabInfo`, `slabRange`, `slabFee`, `slabDeleteBtn`
  - `addSlabSection`, `addSlabTitle`, `addSlabRow`, `addSlabBtn`, `addSlabBtnText`

### Dependencies
- Added `expo-file-system@~19.0.21`

### Testing
- Web functionality verified 100% pass rate
- Native crash fix requires user verification on Expo Go/APK

## March 4-5, 2026 (Previous Session)

### Features
- Dashboard horizontal sliders for Voucher/Expense history
- Wallet withdrawal feature (request → approval flow)
- Admin platform settings (fee slabs, salary limits)
- Date picker integration with react-native-calendars
- Bulk employee upload via Excel

### Bug Fixes
- Fixed salary advance limit calculation
- Fixed mandatory Joining Date field
- Fixed early salary approval flow (pending status)
- Fixed wallet balance calculation from approved expenses
- Fixed N+1 query issues in backend

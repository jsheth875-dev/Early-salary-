# API endpoint inventory (generated from the code)

Generated from `backend/server.py` and `backend/extensions_v2.py`. "Used by" lists every frontend file that calls the
endpoint: **Claude …** = the Claude app adapters in `frontend/public/claude/am/`, `app/…` = app screens (admin, employer and
modules still served by the app). Status: Connected (Claude) · Connected (app screen) · Preserved (admin/employer) · Preserved
(server/integration: webhooks, cron, internal or legacy contracts kept for compatibility).

| Total | Connected (Claude) | Connected (app screen) | Preserved (admin/employer) | Preserved (server) |
|---|---|---|---|---|
| 227 | 51 | 140 | 23 | 13 |

| Method | Path | Auth | Body | Tables | Purpose | Used by | Status |
|---|---|---|---|---|---|---|---|
| GET | `/api/` | public | - | - | root | lib/auth, lib/warmup | Connected (app screen) |
| GET | `/api/admin/analytics` | admin | - | early_salary_requests, users | get analytics | - | Preserved (admin/employer) |
| POST | `/api/admin/credit-check` | admin | AdminCreditCheckRequest | - | Admin pulls a fresh credit score for anyone, as often as needed. Saved in the admin's own log | components/EligibilityRulesPanel | Connected (app screen) |
| GET | `/api/admin/credit-checks` | admin | - | - | admin credit checks | components/EligibilityRulesPanel | Connected (app screen) |
| GET | `/api/admin/early-salary` | admin | - | early_salary_requests | admin get all salary requests | app/admin-panel | Connected (app screen) |
| PUT | `/api/admin/early-salary/{request_id}/disburse` | admin | - | early_salary_requests | admin disburse salary | app/admin-panel | Connected (app screen) |
| PUT | `/api/admin/early-salary/{request_id}/modify` | admin | AdminEarlySalaryModifyRequest | early_salary_repayment_schedule, early_salary_requests | admin modify salary request | app/admin-panel | Connected (app screen) |
| GET | `/api/admin/eligibility-results` | admin | - | users | admin eligibility results | components/EligibilityRulesPanel | Connected (app screen) |
| GET | `/api/admin/eligibility-rules` | admin | - | - | admin get eligibility rules | components/EligibilityRulesPanel | Connected (app screen) |
| PUT | `/api/admin/eligibility-rules` | admin | EligibilityRulesUpdate | - | admin update eligibility rules | components/EligibilityRulesPanel | Connected (app screen) |
| PUT | `/api/admin/employee-limit/{employee_id}` | admin | EmployeeLimitRequest | - | admin set employee limit | components/KycReviewPanel | Connected (app screen) |
| POST | `/api/admin/employees/create` | admin | AdminAddEmployeeRequest | users | admin create employee | app/admin-panel | Connected (app screen) |
| GET | `/api/admin/employer-settings/{employer_id}` | admin | - | - | get employer settings api | - | Preserved (admin/employer) |
| GET | `/api/admin/employer/{employer_id}/data` | admin | - | early_salary_requests, expenses, users, vouchers, withdrawals | admin get employer data | app/admin-panel | Connected (app screen) |
| GET | `/api/admin/employers` | admin | - | users | get all employers | app/admin-panel | Connected (app screen) |
| POST | `/api/admin/employers/create` | admin | CreateEmployerRequest | users | admin create employer | app/admin-panel | Connected (app screen) |
| DELETE | `/api/admin/employers/delete/{employer_id}` | admin | - | early_salary_requests, expenses, users, vouchers | delete employer | app/admin-panel | Connected (app screen) |
| GET | `/api/admin/group-health` | admin | - | - | admin list group health | app/admin-panel | Connected (app screen) |
| PATCH | `/api/admin/group-health/quotes/{quote_id}` | admin | GroupHealthQuoteStatusRequest | - | admin update group health quote | app/admin-panel | Connected (app screen) |
| POST | `/api/admin/group-health/{employer_id}/cards/bulk` | admin | GroupHealthBulkCardsRequest | - | admin bulk upload group health cards | app/admin-panel | Connected (app screen) |
| POST | `/api/admin/group-health/{employer_id}/enable` | admin | - | - | admin enable group health | app/admin-panel | Connected (app screen) |
| POST | `/api/admin/group-health/{employer_id}/policy` | admin | GroupHealthPolicyRequest | - | admin upload group health policy | app/admin-panel | Connected (app screen) |
| POST | `/api/admin/group-health/{employer_id}/quotes` | admin | GroupHealthQuoteRequest | - | admin upload group health quote | app/admin-panel | Connected (app screen) |
| POST | `/api/admin/init-demo-jobs` | admin | - | - | init demo jobs | - | Preserved (admin/employer) |
| GET | `/api/admin/integrations-status` | admin | - | - | Which verification services are switched on for this server (never shows any key). | components/EligibilityRulesPanel | Connected (app screen) |
| GET | `/api/admin/jobs` | admin | - | - | admin get all jobs | - | Preserved (admin/employer) |
| GET | `/api/admin/kyc` | admin | - | users | admin kyc list | components/KycReviewPanel | Connected (app screen) |
| DELETE | `/api/admin/kyc/{employee_id}` | admin | - | - | admin erase kyc | components/KycReviewPanel | Connected (app screen) |
| PUT | `/api/admin/kyc/{employee_id}` | admin | - | - | Admin can correct any KYC / eligibility detail. Every change is logged in the record. | components/KycReviewPanel | Connected (app screen) |
| GET | `/api/admin/kyc/{employee_id}/photos` | admin | - | - | Selfies, Aadhaar photo (only until the selfie is decided) and passbook photo. Admin only. | components/KycReviewPanel | Connected (app screen) |
| GET | `/api/admin/platform-settings` | admin | - | - | get platform settings api | app/admin-panel, components/EligibilityRulesPanel | Connected (app screen) |
| PUT | `/api/admin/platform-settings` | admin | PlatformSettingsUpdate | platform_settings | update platform settings api | app/admin-panel, components/EligibilityRulesPanel | Connected (app screen) |
| POST | `/api/admin/platform-settings/add-slab` | admin | - | platform_settings | add fee slab | app/admin-panel | Connected (app screen) |
| DELETE | `/api/admin/platform-settings/remove-slab/{index}` | admin | - | platform_settings | remove fee slab | app/admin-panel | Connected (app screen) |
| POST | `/api/admin/platform-settings/reset` | admin | - | expenses, platform_settings, users, wallet_topups, withdrawals | reset platform settings | - | Preserved (admin/employer) |
| PUT | `/api/admin/repayments/bulk-mark-paid` | admin | RepaymentBulkMarkPaidRequest | early_salary_repayment_schedule | admin bulk mark repayments paid | app/admin-panel | Connected (app screen) |
| PUT | `/api/admin/repayments/{installment_id}/mark-paid` | admin | RepaymentMarkPaidRequest | early_salary_repayment_schedule, early_salary_requests, users | admin mark repayment paid | app/admin-panel | Connected (app screen) |
| GET | `/api/admin/reports/early-salary-repayments` | admin | - | early_salary_repayment_schedule, early_salary_requests, users | admin repayment report | app/admin-panel | Connected (app screen) |
| GET | `/api/admin/settings` | admin | - | - | get admin settings deprecated | - | Preserved (admin/employer) |
| GET | `/api/admin/unmapped-signups` | admin | - | users | Employees who signed up on their own (no employer) in the last 7 days. Admin only. | app/admin-panel | Connected (app screen) |
| GET | `/api/admin/users` | admin | - | users | get all users | app/admin-panel, components/KycReviewPanel | Connected (app screen) |
| DELETE | `/api/admin/users/{user_id}` | admin | - | users | delete user | app/admin-panel, components/KycReviewPanel | Connected (app screen) |
| GET | `/api/admin/users/{user_id}` | admin | - | users | get user | app/admin-panel, components/KycReviewPanel | Connected (app screen) |
| PUT | `/api/admin/users/{user_id}` | admin | - | users | admin update user | app/admin-panel, components/KycReviewPanel | Connected (app screen) |
| POST | `/api/admin/users/{user_id}/reset-password` | admin | - | users | admin reset password | - | Preserved (admin/employer) |
| PUT | `/api/admin/users/{user_id}/role` | admin | - | users | update user role | - | Preserved (admin/employer) |
| GET | `/api/admin/vouchers` | admin | - | vouchers | admin get all vouchers | - | Preserved (admin/employer) |
| POST | `/api/bbps/bill-fetch` | signed-in user | BbpsBillFetchRequest | - | create bbps bill fetch | Claude Bills, app/pay | Connected (Claude) |
| GET | `/api/bbps/bill-fetch/{fetch_id}` | signed-in user | - | - | get bbps bill fetch | - | Preserved (server/integration) |
| GET | `/api/bbps/billers` | signed-in user | - | - | get bbps billers | Claude Bills, app/pay | Connected (Claude) |
| GET | `/api/bbps/categories` | signed-in user | - | - | get bbps categories | - | Preserved (server/integration) |
| POST | `/api/bbps/payments` | signed-in user | BbpsPaymentRequest | bbps_payments | create bbps payment | Claude Bills, app/pay | Connected (Claude) |
| GET | `/api/bbps/payments/{payment_id}` | signed-in user | - | - | get bbps payment | Claude Bills | Connected (Claude) |
| POST | `/api/bbps/webhook/{provider}` | admin | BbpsWebhookRequest | bbps_payments | bbps webhook | - | Preserved (admin/employer) |
| POST | `/api/change-initial-password` | signed-in user | ChangeInitialPasswordRequest | users | change initial password | app/login, app/security-privacy, lib/auth | Connected (app screen) |
| GET | `/api/conveyance/all` | admin | - | conveyance_requests | get all conveyances | - | Preserved (admin/employer) |
| GET | `/api/conveyance/employer/{employer_id}` | employer/admin | - | conveyance_requests | get employer conveyances | - | Preserved (admin/employer) |
| GET | `/api/conveyance/my/{employee_id}` | signed-in user | - | conveyance_requests | get my conveyances | app/conveyance-history, lib/warmup | Connected (app screen) |
| GET | `/api/conveyance/pending/hr` | admin | - | conveyance_requests | get hr pending | - | Preserved (admin/employer) |
| GET | `/api/conveyance/pending/l2` | admin | - | conveyance_requests | get l2 pending | - | Preserved (admin/employer) |
| POST | `/api/conveyance/submit` | signed-in user | ConveyanceSubmitRequest | conveyance_requests, location_history | submit conveyance | app/conveyance-request | Connected (app screen) |
| PUT | `/api/conveyance/{request_id}/review` | employer/admin | ConveyanceReviewRequest | conveyance_requests | review conveyance | - | Preserved (admin/employer) |
| POST | `/api/credit-card-payments` | signed-in user | CreditCardPaymentRequest | credit_card_payments, credit_cards, users | create credit card payment | app/credit-card, app/credit-card-detail, lib/apiCache, lib/warmup | Connected (app screen) |
| GET | `/api/credit-card-payments/{employee_id}` | public | - | credit_card_payments | list credit card payments | app/credit-card, app/credit-card-detail, lib/warmup | Connected (app screen) |
| POST | `/api/credit-cards` | signed-in user | CreditCardRequest | credit_cards | create credit card | app/credit-card, app/credit-card-detail, lib/apiCache, lib/warmup | Connected (app screen) |
| GET | `/api/credit-cards/{employee_id}` | public | - | credit_cards | list credit cards | app/credit-card, app/credit-card-detail, lib/warmup | Connected (app screen) |
| GET | `/api/documents/source/{source_type}/{source_id}` | signed-in user | - | - | get documents for source | - | Preserved (server/integration) |
| GET | `/api/documents/{document_id}/download` | signed-in user | - | - | download generated document | lib/documents | Connected (app screen) |
| POST | `/api/documents/{document_id}/email` | signed-in user | - | - | email generated document | lib/documents | Connected (app screen) |
| GET | `/api/documents/{document_id}/view` | signed-in user | - | - | view generated document | lib/documents | Connected (app screen) |
| GET | `/api/downloads/employee-upload-template.xlsx` | public | - | - | download public employee template | app/employer-panel | Connected (app screen) |
| GET | `/api/early-salary/eligibility/{employee_id}` | signed-in user | - | early_salary_requests | Adds the dashboard card's steps (eligibility -> KYC -> apply) and the fee range to every answer. | Claude Early Salary, app/eligibility, lib/warmup | Connected (Claude) |
| GET | `/api/early-salary/history/{employee_id}` | public | - | early_salary_requests | get early salary history | Claude Early Salary, Claude Net Worth, Claude Profile, app/security-privacy, lib/warmup | Connected (Claude) |
| POST | `/api/early-salary/initiate-transfer/{request_id}` | employer/admin | - | early_salary_requests | initiate transfer | - | Preserved (admin/employer) |
| POST | `/api/early-salary/repayment-preview` | signed-in user | EarlySalaryRepaymentPreviewRequest | - | preview early salary repayment | Claude Early Salary | Connected (Claude) |
| POST | `/api/early-salary/request` | signed-in user | EarlySalaryRequestCreate | - | request early salary | Claude Early Salary | Connected (Claude) |
| POST | `/api/early-salary/{request_id}/cancel` | signed-in user | - | early_salary_repayment_schedule, early_salary_requests | The employee cancels their own request. Allowed only while it is still waiting for approval. | Claude Early Salary, Claude Profile | Connected (Claude) |
| GET | `/api/early-salary/{request_id}/repayment-schedule` | signed-in user | - | - | get early salary repayment schedule | components/RepaymentScheduleModal | Connected (app screen) |
| GET | `/api/eligibility/{employee_id}` | signed-in user | - | - | eligibility get | Claude Early Salary, app/eligibility | Connected (Claude) |
| POST | `/api/eligibility/{employee_id}/check` | signed-in user | EligibilityCheckRequest | - | eligibility check | Claude Early Salary, app/eligibility | Connected (Claude) |
| GET | `/api/employee/{employee_id}` | signed-in user | - | users | get employee | Claude Profile, app/security-privacy, app/submit-expense, lib/warmup | Connected (Claude) |
| PUT | `/api/employer/branding` | employer/admin | EmployerBrandingUpdate | users | update employer branding route | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/bulk-upload` | public | - | users | bulk upload employees | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/department-teams` | employer/admin | DepartmentTeamRequest | - | employer create department team | app/employer-panel | Connected (app screen) |
| DELETE | `/api/employer/department-teams/{team_id}` | employer/admin | - | - | employer delete department team | app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/department-teams/{team_id}` | employer/admin | DepartmentTeamRequest | - | employer update department team | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/departments` | employer/admin | - | - | employer get departments | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/departments` | employer/admin | DepartmentRequest | - | employer create department | app/employer-panel | Connected (app screen) |
| DELETE | `/api/employer/departments/{department_id}` | employer/admin | - | - | employer delete department | app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/departments/{department_id}` | employer/admin | DepartmentRequest | - | employer update department | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/download-template` | employer/admin | - | - | download employee template | - | Preserved (admin/employer) |
| GET | `/api/employer/early-salary` | employer/admin | - | early_salary_requests | employer get salary requests | app/admin-panel, app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/early-salary/{request_id}/approve` | employer/admin | - | early_salary_requests | employer approve salary | app/admin-panel, app/employer-panel | Connected (app screen) |
| POST | `/api/employer/employee-salary/{employee_id}/confirm` | employer/admin | - | - | Employer (own employees) or admin accepts the salary the employee entered. Optional for the employer. | components/KycReviewPanel | Connected (app screen) |
| GET | `/api/employer/employees` | employer/admin | - | users | employer get employees | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/employees` | employer/admin | AddEmployeeRequest | users | employer add employee | app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/employees/{employee_id}` | employer/admin | - | users | update employee | app/employer-panel | Connected (app screen) |
| DELETE | `/api/employer/employees/{user_id}` | employer/admin | - | users | employer delete employee | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/employees/{user_id}` | employer/admin | - | users | employer get employee | app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/employees/{user_id}/block` | employer/admin | - | users | employer block employee | - | Preserved (admin/employer) |
| PUT | `/api/employer/employees/{user_id}/unblock` | employer/admin | - | users | employer unblock employee | - | Preserved (admin/employer) |
| GET | `/api/employer/expenses` | employer/admin | - | expenses | employer get expenses | app/admin-panel, app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/expenses/{expense_id}/approve` | employer/admin | - | expenses | employer approve expense | app/admin-panel, app/employer-panel | Connected (app screen) |
| GET | `/api/employer/kyc` | employer/admin | - | - | employer kyc list | - | Preserved (admin/employer) |
| GET | `/api/employer/overview` | employer/admin | - | early_salary_requests, expenses, users, vouchers | employer get overview | app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/repayments/{installment_id}/mark-paid` | employer/admin | RepaymentMarkPaidRequest | - | employer mark repayment paid | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/reports/early-salary` | employer/admin | - | early_salary_repayment_schedule, early_salary_requests | employer salary report | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/reports/early-salary-repayments` | employer/admin | - | early_salary_repayment_schedule, early_salary_requests | employer repayment report | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/reports/vouchers` | employer/admin | - | vouchers | employer voucher report | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/settings` | employer/admin | - | users | get employer settings route | app/employer-panel | Connected (app screen) |
| PUT | `/api/employer/settings` | employer/admin | PlatformSettingsUpdate | - | update employer settings route | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/settings/add-slab` | employer/admin | - | - | employer add fee slab | app/employer-panel | Connected (app screen) |
| DELETE | `/api/employer/settings/remove-slab/{index}` | employer/admin | - | - | employer remove fee slab | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/vouchers` | employer/admin | - | vouchers | employer get vouchers | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/vouchers/create` | employer/admin | CreateVoucherRequest | users, vouchers | employer create voucher | app/employer-panel | Connected (app screen) |
| GET | `/api/employer/withdrawals` | employer/admin | - | withdrawals | get employer withdrawals | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/withdrawals/{withdrawal_id}/approve` | employer/admin | - | withdrawals | approve withdrawal | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/withdrawals/{withdrawal_id}/complete` | employer/admin | - | withdrawals | complete withdrawal | app/employer-panel | Connected (app screen) |
| POST | `/api/employer/withdrawals/{withdrawal_id}/process` | employer/admin | - | withdrawals | process withdrawal | - | Preserved (admin/employer) |
| POST | `/api/employer/withdrawals/{withdrawal_id}/reject` | employer/admin | - | withdrawals | reject withdrawal | app/employer-panel | Connected (app screen) |
| POST | `/api/expenses/submit` | signed-in user | ExpenseRequest | expenses | submit expense | Claude Expenses, app/submit-expense, app/travel-request | Connected (Claude) |
| GET | `/api/expenses/{employee_id}` | public | - | expenses | get expenses | Claude Expenses, app/expense-history, app/my-requests, app/security-privacy, app/submit-expense, app/travel-request, lib/warmup | Connected (Claude) |
| POST | `/api/forgot-password` | public | ForgotPasswordRequest | password_resets, users | forgot password | app/forgot-password, lib/auth | Connected (app screen) |
| GET | `/api/group-health/cards/{card_id}/download` | signed-in user | - | - | download group health card | app/group-health | Connected (app screen) |
| GET | `/api/group-health/employee/{employee_id}` | signed-in user | - | - | employee get group health | app/group-health, app/my-insurance, lib/warmup | Connected (app screen) |
| POST | `/api/group-health/employer/request-interest` | employer/admin | - | - | employer request group health interest | app/employer-panel | Connected (app screen) |
| GET | `/api/group-health/employer/{employer_id}` | employer/admin | - | - | employer get group health | app/employer-panel | Connected (app screen) |
| PUT | `/api/group-health/employer/{employer_id}/coverage` | employer/admin | GroupHealthCoverageRequest | - | employer select group health coverage | app/employer-panel | Connected (app screen) |
| POST | `/api/group-health/employer/{employer_id}/quotes/{quote_id}/approve` | employer/admin | - | - | employer approve group health quote | app/employer-panel | Connected (app screen) |
| POST | `/api/group-health/employer/{employer_id}/quotes/{quote_id}/reject` | employer/admin | - | - | employer reject group health quote | app/employer-panel | Connected (app screen) |
| POST | `/api/group-health/family-members` | signed-in user | GroupHealthFamilyMemberRequest | - | employee add group health family member | app/group-health | Connected (app screen) |
| DELETE | `/api/group-health/family-members/{member_id}` | signed-in user | - | - | employee delete group health family member | app/group-health | Connected (app screen) |
| PUT | `/api/group-health/family-members/{member_id}` | signed-in user | GroupHealthFamilyMemberRequest | - | employee update group health family member | app/group-health | Connected (app screen) |
| GET | `/api/group-health/policy/{policy_id}/download` | employer/admin | - | - | download group health policy | app/employer-panel | Connected (app screen) |
| GET | `/api/group-health/quotes/{quote_id}/download` | employer/admin | - | - | download group health quote | app/admin-panel, app/employer-panel | Connected (app screen) |
| GET | `/api/group-health/{employer_id}/census/download` | employer/admin | - | - | download group health census | app/admin-panel, app/employer-panel | Connected (app screen) |
| POST | `/api/init-demo-data` | admin | - | - | init demo data | - | Preserved (admin/employer) |
| POST | `/api/insurance/policies` | signed-in user | InsurancePolicyRequest | insurance_policies | save insurance policy | Claude Home, Claude Insurance, app/my-insurance, components/HomeSections, lib/apiCache, lib/warmup | Connected (Claude) |
| GET | `/api/insurance/policies/{employee_id}` | public | - | insurance_policies | get insurance policies | Claude Insurance, app/my-insurance, components/HomeSections, lib/warmup | Connected (Claude) |
| GET | `/api/insurance/policies/{policy_id}/download` | signed-in user | - | insurance_policies | download insurance policy | Claude Insurance, app/my-insurance | Connected (Claude) |
| GET | `/api/insurance/recommendations/{employee_id}` | signed-in user | - | - | get insurance recommendations | app/my-insurance, lib/warmup | Connected (app screen) |
| DELETE | `/api/kyc/{employee_id}` | signed-in user | - | - | Employee: delete my KYC (photos, Aadhaar, bank, eligibility) and start again. | Claude Early Salary, Claude Profile, app/document-locker, app/eligibility, app/kyc, components/BankDetailsCard, components/KycReviewPanel, lib/warmup | Connected (Claude) |
| GET | `/api/kyc/{employee_id}` | signed-in user | - | - | kyc get | Claude Early Salary, Claude Profile, app/document-locker, app/eligibility, app/kyc, components/BankDetailsCard, components/KycReviewPanel, lib/warmup | Connected (Claude) |
| POST | `/api/kyc/{employee_id}` | signed-in user | KycDetailsRequest | - | kyc save details | Claude Early Salary, Claude Profile, app/document-locker, app/eligibility, app/kyc, components/BankDetailsCard, components/KycReviewPanel, lib/warmup | Connected (Claude) |
| DELETE | `/api/kyc/{employee_id}/bank` | signed-in user | - | - | Removes the saved bank account and passbook photo. A new one is asked when applying. | - | Preserved (server/integration) |
| POST | `/api/kyc/{employee_id}/digilocker/complete` | signed-in user | - | - | Called when the employee comes back from DigiLocker. Keeps only the name and the last 4 Aadhaar digits. | Claude Early Salary, app/kyc | Connected (Claude) |
| POST | `/api/kyc/{employee_id}/digilocker/start` | signed-in user | - | - | Starts Aadhaar verification. The app opens the returned link; the employee signs in to DigiLocker. | Claude Early Salary, app/kyc | Connected (Claude) |
| POST | `/api/kyc/{employee_id}/document` | signed-in user | KycDocumentRequest | - | kyc upload document | app/document-locker, components/BankDetailsCard, components/KycReviewPanel | Connected (app screen) |
| GET | `/api/kyc/{employee_id}/document/{doc_type}` | signed-in user | - | - | kyc get document | app/document-locker, components/KycReviewPanel | Connected (app screen) |
| DELETE | `/api/kyc/{employee_id}/photo/{doc_type}` | signed-in user | - | - | doc_type: selfie (both selfies) or bank (passbook / cheque photo). | components/KycReviewPanel | Connected (app screen) |
| POST | `/api/kyc/{employee_id}/selfie` | signed-in user | KycSelfieRequest | - | Step 3: two live selfies (straight + head turned) must be the same face as the Aadhaar photo. | Claude Early Salary, app/kyc | Connected (Claude) |
| POST | `/api/kyc/{employee_id}/verify-bank` | signed-in user | KycBankVerifyRequest | - | Asks the bank (Surepass bank verification) whose account this is; the name must match the PAN. | Claude Early Salary, Claude Profile, components/BankDetailsCard | Connected (Claude) |
| POST | `/api/kyc/{employee_id}/verify-pan` | signed-in user | KycPanRequest | - | kyc verify pan | Claude Early Salary, app/kyc | Connected (Claude) |
| GET | `/api/location/employee/{employee_id}` | signed-in user | - | location_history | get employee location history | app/location-history | Connected (app screen) |
| GET | `/api/location/history/{conveyance_request_id}` | signed-in user | - | conveyance_requests, location_history | get location history | app/location-history | Connected (app screen) |
| POST | `/api/locker/documents` | signed-in user | LockerDocumentRequest | locker_documents | save locker document | Claude Documents, Claude Home, Claude Insurance, app/document-locker | Connected (Claude) |
| DELETE | `/api/locker/documents/{document_id}` | signed-in user | - | locker_documents | delete locker document | Claude Documents, Claude Insurance, app/document-locker | Connected (Claude) |
| PATCH | `/api/locker/documents/{document_id}` | signed-in user | LockerDocumentUpdateRequest | locker_documents | update locker document | Claude Documents, Claude Insurance, app/document-locker | Connected (Claude) |
| GET | `/api/locker/documents/{document_id}/download` | signed-in user | - | locker_documents | download locker document | Claude Documents, Claude Insurance, app/document-locker | Connected (Claude) |
| GET | `/api/locker/documents/{employee_id}` | public | - | locker_documents | get locker documents | Claude Documents, Claude Insurance, app/document-locker | Connected (Claude) |
| GET | `/api/locker/kyc/{employee_id}` | signed-in user | - | - | KYC details shown in the matching Document Locker fields: PAN, Aadhaar, bank passbook. | Claude Documents, app/document-locker | Connected (Claude) |
| POST | `/api/login` | public | LoginRequest | users | login | app/login, app/security-privacy, lib/auth | Connected (app screen) |
| POST | `/api/logout` | signed-in user | - | - | logout | Claude shell | Connected (Claude) |
| DELETE | `/api/me/account` | signed-in user | - | early_salary_requests, users | Employee: delete my account (Menu > Delete account). Not allowed while an early salary is | - | Preserved (server/integration) |
| GET | `/api/me/feature-tips` | signed-in user | - | - | Which first-time tips this user has already seen, so they never show again on any device. | lib/featureTips | Connected (app screen) |
| PUT | `/api/me/feature-tips` | signed-in user | - | - | put feature tips | lib/featureTips | Connected (app screen) |
| GET | `/api/mobile/dashboard-summary` | signed-in user | - | credit_cards, expenses, vouchers | get mobile dashboard summary | app/dashboard, lib/apiCache, lib/warmup | Connected (app screen) |
| POST | `/api/otp/send` | public | OtpSendRequest | - | otp send | Claude Sign-in, app/login, app/signup | Connected (Claude) |
| GET | `/api/otp/status` | public | - | users | otp status | - | Preserved (server/integration) |
| POST | `/api/otp/verify-login` | public | OtpVerifyRequest | - | otp verify login | Claude Sign-in, app/login | Connected (Claude) |
| POST | `/api/otp/verify-signup` | public | OtpVerifyRequest | - | otp verify signup | Claude Sign-in, app/signup | Connected (Claude) |
| POST | `/api/refresh-session` | public | RefreshSessionRequest | users | Swap the phone's refresh token for a fresh session (after mPIN / fingerprint unlock). | Claude Sign-in, lib/auth | Connected (Claude) |
| POST | `/api/reset-password` | public | ResetPasswordRequest | password_resets, users | reset password | app/forgot-password, lib/auth | Connected (app screen) |
| POST | `/api/signup` | public | SignupRequest | users | signup | Claude Sign-in, app/signup, lib/auth | Connected (Claude) |
| GET | `/api/supervisor/expenses` | public | - | expenses, users | supervisor get expenses | app/dashboard | Connected (app screen) |
| PUT | `/api/supervisor/expenses/{expense_id}/approve` | signed-in user | - | early_salary_repayment_schedule, expenses, users | supervisor approve expense | app/dashboard | Connected (app screen) |
| GET | `/api/transactions/{employee_id}` | public | - | transactions | get transactions | app/voucher-detail | Connected (app screen) |
| GET | `/api/v2/activity/{employee_id}` | public | - | T_TICKETS | activity | Claude Bills, Claude Profile | Connected (Claude) |
| GET | `/api/v2/admin/banners` | admin | - | T_BANNERS | admin banners | app/admin-features | Connected (app screen) |
| POST | `/api/v2/admin/banners` | admin | BannerBody | T_BANNERS | admin create banner | app/admin-features | Connected (app screen) |
| PUT | `/api/v2/admin/banners/{banner_id}` | admin | BannerBody | T_BANNERS | admin update banner | app/admin-features | Connected (app screen) |
| GET | `/api/v2/admin/features` | admin | - | T_BANNERS, T_FEATURES | admin features | app/admin-features | Connected (app screen) |
| PUT | `/api/v2/admin/features/{key}` | admin | FeatureUpdate | T_BANNERS, T_FEATURES | admin update feature | app/admin-features | Connected (app screen) |
| GET | `/api/v2/admin/support/tickets` | admin | - | T_APP_CONSENTS, T_NOTIF_PREFS, T_PIXEL, T_TICKETS | admin tickets | - | Preserved (admin/employer) |
| GET | `/api/v2/approvals/colleagues` | signed-in user | - | T_DELEGATIONS, T_PIXEL | colleagues | app/approval-delegation | Connected (app screen) |
| GET | `/api/v2/approvals/delegations` | signed-in user | - | T_DELEGATIONS, T_PIXEL | list delegations | app/approval-delegation | Connected (app screen) |
| POST | `/api/v2/approvals/delegations` | signed-in user | DelegationCreate | T_DELEGATIONS, T_PIXEL | create delegation | app/approval-delegation | Connected (app screen) |
| DELETE | `/api/v2/approvals/delegations/{delegation_id}` | signed-in user | - | T_DELEGATIONS, T_PIXEL | revoke delegation | app/approval-delegation | Connected (app screen) |
| POST | `/api/v2/approvals/expense/{expense_id}/decide` | signed-in user | DecideRequest | - | decide expense | app/approval-detail | Connected (app screen) |
| GET | `/api/v2/approvals/inbox` | signed-in user | - | T_PRESPEND | inbox | app/my-approvals | Connected (app screen) |
| GET | `/api/v2/banners` | signed-in user | - | T_BANNERS | banners | app/dashboard, components/ClaudeCarousel | Connected (app screen) |
| GET | `/api/v2/consents` | signed-in user | - | T_APP_CONSENTS, T_DELEGATIONS, T_PIXEL | consents | app/consents | Connected (app screen) |
| PUT | `/api/v2/consents` | signed-in user | ConsentUpdate | T_APPROVAL_LOG, T_APP_CONSENTS, T_DELEGATIONS | update consent | app/consents | Connected (app screen) |
| GET | `/api/v2/docs/{module}` | signed-in user | - | T_USERDOCS | list docs | Claude Bills, Claude Documents, Claude Goals, Claude Home, Claude Insurance, Claude Net Worth, Claude Tax | Connected (Claude) |
| DELETE | `/api/v2/docs/{module}/{key}` | signed-in user | - | T_USERDOCS | delete doc | Claude Bills, Claude Documents, Claude Goals, Claude Insurance, Claude Net Worth, Claude Tax | Connected (Claude) |
| PUT | `/api/v2/docs/{module}/{key}` | signed-in user | UserDocBody | T_USERDOCS | put doc | Claude Bills, Claude Documents, Claude Goals, Claude Insurance, Claude Net Worth, Claude Tax | Connected (Claude) |
| POST | `/api/v2/expenses/{expense_id}/respond` | signed-in user | RespondRequest | T_PRESPEND | respond | app/expense-timeline | Connected (app screen) |
| GET | `/api/v2/expenses/{expense_id}/timeline` | signed-in user | - | T_PRESPEND | timeline | app/approval-detail, app/expense-timeline | Connected (app screen) |
| GET | `/api/v2/me/features` | signed-in user | - | T_BANNERS, T_FEATURES | my features | - | Preserved (server/integration) |
| GET | `/api/v2/me/mode` | signed-in user | - | T_TICKETS | me mode | Claude shell, lib/appMode | Connected (Claude) |
| GET | `/api/v2/notification-preferences` | signed-in user | - | T_APP_CONSENTS, T_NOTIF_PREFS, T_PIXEL | get prefs | app/notification-preferences | Connected (app screen) |
| PUT | `/api/v2/notification-preferences` | signed-in user | PrefsUpdate | T_APP_CONSENTS, T_DELEGATIONS, T_NOTIF_PREFS, T_PIXEL | put prefs | app/notification-preferences | Connected (app screen) |
| GET | `/api/v2/pixel/applications` | signed-in user | - | T_PIXEL, T_USERDOCS | pixel list | Claude PIXEL, app/pixel, app/pixel-track | Connected (Claude) |
| POST | `/api/v2/pixel/applications/{app_id}/status` | signed-in user | - | T_PIXEL, T_USERDOCS | pixel status | Claude PIXEL, app/pixel-track | Connected (Claude) |
| POST | `/api/v2/pixel/referral` | signed-in user | - | T_PIXEL, T_USERDOCS | pixel referral | Claude PIXEL, app/pixel-apply | Connected (Claude) |
| POST | `/api/v2/prespend` | signed-in user | PrespendCreate | T_PRESPEND | create prespend | app/my-approvals, app/my-requests, app/prespend-request | Connected (app screen) |
| GET | `/api/v2/prespend/mine` | signed-in user | - | T_DELEGATIONS, T_PRESPEND | my prespend | app/my-requests | Connected (app screen) |
| POST | `/api/v2/prespend/{request_id}/decide` | signed-in user | DecideRequest | T_DELEGATIONS, T_PRESPEND | decide prespend | app/my-approvals | Connected (app screen) |
| GET | `/api/v2/receipt/{kind}/{record_id}` | signed-in user | - | T_TICKETS | receipt | lib/receipt | Connected (app screen) |
| GET | `/api/v2/support/tickets` | signed-in user | - | T_NOTIF_PREFS, T_TICKETS | my tickets | Claude Bills, Claude Insurance, Claude Profile | Connected (Claude) |
| POST | `/api/v2/support/tickets` | signed-in user | TicketCreate | T_NOTIF_PREFS, T_TICKETS | create ticket | Claude Bills, Claude Insurance, Claude Profile | Connected (Claude) |
| GET | `/api/v2/support/tickets/{ticket_id}` | signed-in user | - | T_NOTIF_PREFS, T_TICKETS | get ticket | - | Preserved (server/integration) |
| POST | `/api/v2/support/tickets/{ticket_id}/messages` | signed-in user | TicketMessage | T_NOTIF_PREFS, T_PIXEL, T_TICKETS | add ticket message | - | Preserved (server/integration) |
| POST | `/api/v2/support/tickets/{ticket_id}/status` | public | - | T_APP_CONSENTS, T_NOTIF_PREFS, T_PIXEL, T_TICKETS | set ticket status | - | Preserved (server/integration) |
| POST | `/api/vehicle/lookup` | signed-in user | VehicleLookupRequest | - | vehicle lookup | app/my-vehicle | Connected (app screen) |
| GET | `/api/voucher/{voucher_id}` | signed-in user | - | vouchers | get voucher | app/voucher-detail | Connected (app screen) |
| GET | `/api/vouchers/{employee_id}` | public | - | vouchers | get vouchers | Claude Expenses, app/security-privacy, app/vouchers, lib/warmup | Connected (Claude) |
| POST | `/api/wallet/add-fund` | signed-in user | WalletTopupRequest | users | add wallet fund | - | Preserved (server/integration) |
| GET | `/api/wallet/balance/{employee_id}` | signed-in user | - | - | get wallet balance | app/security-privacy, lib/warmup | Connected (app screen) |
| POST | `/api/wallet/goal` | signed-in user | WalletGoalRequest | wallet_goals | save wallet goal | Claude Goals, Claude Home, app/goal-tracker, lib/apiCache, lib/warmup | Connected (Claude) |
| POST | `/api/wallet/goal/contribute` | signed-in user | WalletGoalContributionRequest | wallet_goals | contribute wallet goal | app/goal-tracker | Connected (app screen) |
| GET | `/api/wallet/goal/{employee_id}` | signed-in user | - | wallet_goals | get wallet goal | app/goal-tracker, lib/warmup | Connected (app screen) |
| POST | `/api/wallet/networth` | signed-in user | NetWorthRequest | networth_snapshots | save networth snapshot | Claude Net Worth, app/networth-calculator, lib/apiCache, lib/warmup | Connected (Claude) |
| GET | `/api/wallet/networth/{employee_id}` | signed-in user | - | networth_snapshots | get networth snapshot | Claude Net Worth, app/networth-calculator, lib/warmup | Connected (Claude) |
| GET | `/api/wallet/topups/{employee_id}` | public | - | wallet_topups | get wallet topups | - | Preserved (server/integration) |
| POST | `/api/wallet/withdraw` | signed-in user | WithdrawalRequestCreate | users, withdrawals | request withdrawal | - | Preserved (server/integration) |
| GET | `/api/wallet/withdrawals/{employee_id}` | public | - | withdrawals | get withdrawal history | lib/warmup | Connected (app screen) |

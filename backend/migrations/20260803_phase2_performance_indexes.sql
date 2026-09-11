-- Phase 2 performance indexes for employee/employer dashboard and history reads.
-- Run outside an explicit transaction because CREATE INDEX CONCURRENTLY cannot run in one.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_employee_id_role
  ON users(employee_id, role);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_employer_id_role
  ON users(employer_id, role);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_supervisor_id_role
  ON users(supervisor_id, role);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_employee_submitted_at
  ON expenses(employee_id, submitted_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_employee_status_submitted_at
  ON expenses(employee_id, status, submitted_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_status_submitted_at
  ON expenses(status, submitted_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_details_gin
  ON expenses USING GIN (details);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_early_salary_employee_request_date
  ON early_salary_requests(employee_id, request_date DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_early_salary_employee_status_request_date
  ON early_salary_requests(employee_id, status, request_date DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_repayment_schedule_request_installment
  ON early_salary_repayment_schedule(request_id, installment_number);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_repayment_schedule_employer_due_date
  ON early_salary_repayment_schedule(employer_id, due_date);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_vouchers_employee_issued_at
  ON vouchers(employee_id, issued_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_withdrawals_employee_request_date
  ON withdrawals(employee_id, request_date DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_withdrawals_employee_status_request_date
  ON withdrawals(employee_id, status, request_date DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_wallet_topups_employee_status
  ON wallet_topups(employee_id, status);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_wallet_topups_employee_created_at
  ON wallet_topups(employee_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_credit_cards_employee_created_at
  ON credit_cards(employee_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_credit_card_payments_employee_created_at
  ON credit_card_payments(employee_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_generated_documents_source_lookup
  ON generated_documents(source_type, source_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_insurance_policies_employee_created_at
  ON insurance_policies(employee_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_locker_documents_employee_created_at
  ON locker_documents(employee_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_health_programs_employer
  ON group_health_programs(employer_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_health_family_employer_employee
  ON group_health_family_members(employer_id, employee_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_health_quotes_employer_updated_at
  ON group_health_quotes(employer_id, updated_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_health_policies_employer
  ON group_health_policy_documents(employer_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_health_cards_employee_updated_at
  ON group_health_cards(employee_id, updated_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_group_health_cards_employer_employee
  ON group_health_cards(employer_id, employee_id);

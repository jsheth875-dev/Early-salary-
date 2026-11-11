-- READ ONLY: this file contains SELECT statements only.
-- Run this first in Supabase SQL Editor and send back every result set.

-- Expected application tables. This reads only PostgreSQL metadata, so absent
-- tables are returned as MISSING_TABLE rather than ever being queried.
WITH expected_tables(table_name) AS (
  VALUES
    ('users'),('departments'),('department_teams'),('expenses'),('early_salary_requests'),
    ('early_salary_repayment_schedule'),('generated_documents'),('vouchers'),('withdrawals'),
    ('wallet_topups'),('wallet_goals'),('networth_snapshots'),('credit_cards'),('credit_card_payments'),
    ('insurance_policies'),('locker_documents'),('group_health_programs'),('group_health_family_members'),
    ('group_health_quotes'),('group_health_policy_documents'),('group_health_cards'),('platform_settings'),
    ('employer_settings'),('password_resets'),('transactions'),('bbps_bill_fetches'),('bbps_payments'),
    ('notification_tokens'),('notifications'),('notification_logs'),('conveyance_requests'),('location_history')
)
SELECT e.table_name,
       CASE WHEN t.table_name IS NULL THEN 'MISSING_TABLE' ELSE 'PRESENT_TABLE' END AS status
FROM expected_tables e
LEFT JOIN information_schema.tables t
  ON t.table_schema = 'public' AND t.table_name = e.table_name AND t.table_type = 'BASE TABLE'
ORDER BY status DESC, e.table_name;

-- All columns currently present for every application table. Metadata only.
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'users','departments','department_teams','expenses','early_salary_requests',
    'early_salary_repayment_schedule','generated_documents','vouchers','withdrawals',
    'wallet_topups','wallet_goals','networth_snapshots','credit_cards','credit_card_payments',
    'insurance_policies','locker_documents','group_health_programs','group_health_family_members',
    'group_health_quotes','group_health_policy_documents','group_health_cards','platform_settings',
    'employer_settings','password_resets','transactions','bbps_bill_fetches','bbps_payments',
    'notification_tokens','notifications','notification_logs','conveyance_requests','location_history'
  )
ORDER BY table_name, ordinal_position;

-- Columns used by the repository's explicit additive upgrade section.
-- Status distinguishes an absent table from an absent column. This statement
-- reads metadata only and never queries any application table.
WITH expected(table_name, column_name) AS (
  VALUES
    ('users','is_blocked'),('users','blocked_at'),('users','blocked_by'),('users','block_reason'),
    ('users','company_document_name'),('users','company_document_type'),('users','company_document_base64'),
    ('users','company_logo_name'),('users','company_logo_type'),('users','company_logo_base64'),
    ('users','cibil_score'),('users','department_id'),('users','team_id'),
    ('expenses','claim_number'),('expenses','details'),('expenses','receipt'),('expenses','expense_date'),
    ('expenses','approver_remarks'),('expenses','payout_status'),('expenses','credited_to_wallet_at'),
    ('conveyance_requests','receipt'),
    ('early_salary_requests','repayment_months'),('early_salary_requests','fee_type'),
    ('early_salary_requests','platform_fee_percentage'),('early_salary_requests','processing_fee'),
    ('early_salary_requests','processing_fee_type'),('early_salary_requests','processing_fee_amount'),
    ('early_salary_requests','processing_fee_percentage'),('early_salary_requests','annual_roi_percentage'),
    ('early_salary_requests','interest_amount'),('early_salary_requests','total_repayment_amount'),
    ('early_salary_requests','repayment_total_amount'),('early_salary_requests','installment_amount'),
    ('early_salary_requests','repayment_status'),('early_salary_requests','repayment_start_date'),
    ('early_salary_requests','repayment_end_date'),
    ('generated_documents','document_type'),('generated_documents','source_type'),('generated_documents','source_id'),
    ('generated_documents','employer_id'),('generated_documents','employee_id'),('generated_documents','document_number'),
    ('generated_documents','document_name'),('generated_documents','document_base64'),('generated_documents','mime_type'),('generated_documents','email_sent_at'),
    ('early_salary_repayment_schedule','principal_amount'),('early_salary_repayment_schedule','interest_amount'),
    ('early_salary_repayment_schedule','opening_balance'),('early_salary_repayment_schedule','closing_balance'),
    ('early_salary_repayment_schedule','paid_amount'),('early_salary_repayment_schedule','status'),
    ('early_salary_repayment_schedule','paid_date'),('early_salary_repayment_schedule','marked_by'),('early_salary_repayment_schedule','remarks'),
    ('notification_tokens','device_name'),('notification_tokens','device_type'),('notification_tokens','app_version'),('notification_tokens','last_seen'),
    ('notifications','target_type'),('notifications','target_user_ids'),('notifications','target_employer_id'),('notifications','target_employee_id'),('notifications','topic'),('notifications','data'),('notifications','dedupe_key'),
    ('notification_logs','created_at'),('credit_cards','bank_name'),
    ('platform_settings','platform_fee_type'),('platform_settings','platform_fee_percentage'),
    ('platform_settings','annual_roi_percentage'),('platform_settings','processing_fee_type'),
    ('platform_settings','processing_fee_amount'),('platform_settings','processing_fee_percentage'),
    ('platform_settings','salary_date'),('platform_settings','allowed_repayment_months'),
    ('platform_settings','reimbursement_receipt_required_amount'),('platform_settings','enabled_expense_categories'),
    ('platform_settings','reimbursement_enabled'),('platform_settings','early_salary_enabled'),
    ('platform_settings','credit_card_enabled'),('platform_settings','group_health_enabled'),
    ('employer_settings','platform_fee_type'),('employer_settings','platform_fee_percentage'),
    ('employer_settings','annual_roi_percentage'),('employer_settings','processing_fee_type'),
    ('employer_settings','processing_fee_amount'),('employer_settings','processing_fee_percentage'),
    ('employer_settings','salary_date'),('employer_settings','allowed_repayment_months'),
    ('employer_settings','reimbursement_receipt_required_amount'),('employer_settings','enabled_expense_categories'),
    ('employer_settings','reimbursement_enabled'),('employer_settings','early_salary_enabled'),
    ('employer_settings','credit_card_enabled'),('employer_settings','group_health_enabled'),
    ('insurance_policies','payment_frequency'),('insurance_policies','premium_paying_term'),('insurance_policies','renewal_date'),('insurance_policies','maturity_date'),
    ('bbps_bill_fetches','fetch_api_type'),
    ('group_health_programs','employer_id'),('group_health_programs','status'),('group_health_programs','selected_coverage_tier'),('group_health_programs','department_sum_assured'),('group_health_programs','enrollment_locked'),('group_health_programs','approved_quote_id'),('group_health_programs','approval_status'),
    ('group_health_family_members','employer_id'),('group_health_family_members','employee_id'),('group_health_family_members','name'),('group_health_family_members','dob'),('group_health_family_members','relation'),
    ('group_health_quotes','employer_id'),('group_health_quotes','insurer_name'),('group_health_quotes','premium_amount'),('group_health_quotes','sum_insured'),('group_health_quotes','benefits'),('group_health_quotes','notes'),('group_health_quotes','status'),('group_health_quotes','document_name'),('group_health_quotes','document_type'),('group_health_quotes','document_base64'),
    ('group_health_policy_documents','employer_id'),('group_health_policy_documents','approved_quote_id'),('group_health_policy_documents','document_name'),('group_health_policy_documents','document_type'),('group_health_policy_documents','document_base64'),
    ('group_health_cards','employer_id'),('group_health_cards','employee_id'),('group_health_cards','document_name'),('group_health_cards','document_type'),('group_health_cards','document_base64')
)
SELECT e.table_name, e.column_name,
       CASE
         WHEN t.table_name IS NULL THEN 'MISSING_TABLE'
         WHEN c.column_name IS NULL THEN 'MISSING_COLUMN'
         ELSE 'PRESENT_COLUMN'
       END AS status,
       c.data_type, c.is_nullable, c.column_default
FROM expected e
LEFT JOIN information_schema.tables t
  ON t.table_schema = 'public' AND t.table_name = e.table_name AND t.table_type = 'BASE TABLE'
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = e.table_name
 AND c.column_name = e.column_name
ORDER BY status DESC, e.table_name, e.column_name;

-- Existing primary/foreign/unique constraints and indexes. Read only.
SELECT tc.table_name, tc.constraint_name, tc.constraint_type,
       kcu.column_name, ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name
FROM information_schema.table_constraints tc
LEFT JOIN information_schema.key_column_usage kcu
  ON tc.constraint_schema = kcu.constraint_schema AND tc.constraint_name = kcu.constraint_name
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_schema = ccu.constraint_schema AND tc.constraint_name = ccu.constraint_name
WHERE tc.table_schema = 'public'
ORDER BY tc.table_name, tc.constraint_name, kcu.ordinal_position;

SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- The one RPC called by backend/server.py.
SELECT routine_schema, routine_name, data_type
FROM information_schema.routines
WHERE routine_schema = 'public' AND routine_name = 'get_wallet_summary';

-- FINAL RESULT SET: production schema-drift summary.
-- Supabase SQL Editor commonly shows this final result by default.
-- Metadata only; it never queries application tables.
WITH expected_tables(table_name) AS (
  VALUES
    ('users'),('departments'),('department_teams'),('expenses'),('early_salary_requests'),
    ('early_salary_repayment_schedule'),('generated_documents'),('vouchers'),('withdrawals'),
    ('wallet_topups'),('wallet_goals'),('networth_snapshots'),('credit_cards'),('credit_card_payments'),
    ('insurance_policies'),('locker_documents'),('group_health_programs'),('group_health_family_members'),
    ('group_health_quotes'),('group_health_policy_documents'),('group_health_cards'),('platform_settings'),
    ('employer_settings'),('password_resets'),('transactions'),('bbps_bill_fetches'),('bbps_payments'),
    ('notification_tokens'),('notifications'),('notification_logs'),('conveyance_requests'),('location_history')
), critical_columns(table_name, column_name) AS (
  VALUES
    ('users','id'),('users','email'),('users','role'),('users','employee_id'),('users','employer_id'),('users','is_blocked'),
    ('expenses','id'),('expenses','employee_id'),('expenses','claim_number'),('expenses','details'),('expenses','receipt'),('expenses','expense_date'),('expenses','status'),('expenses','submitted_at'),
    ('early_salary_requests','id'),('early_salary_requests','employee_id'),('early_salary_requests','advance_amount'),('early_salary_requests','status'),('early_salary_requests','request_date'),('early_salary_requests','repayment_months'),
    ('early_salary_repayment_schedule','id'),('early_salary_repayment_schedule','request_id'),('early_salary_repayment_schedule','employee_id'),('early_salary_repayment_schedule','installment_number'),
    ('wallet_topups','id'),('wallet_topups','employee_id'),('wallet_topups','amount'),('wallet_topups','status'),
    ('withdrawals','id'),('withdrawals','employee_id'),('withdrawals','amount'),('withdrawals','status'),
    ('vouchers','id'),('vouchers','employee_id'),('vouchers','status'),
    ('credit_cards','id'),('credit_cards','employee_id'),('credit_cards','bank_name'),
    ('notification_tokens','id'),('notification_tokens','user_id'),('notifications','id'),('notification_logs','id'),('notification_logs','notification_id'),
    ('group_health_programs','id'),('group_health_programs','employer_id'),('group_health_family_members','id'),('group_health_family_members','employee_id'),
    ('conveyance_requests','id'),('conveyance_requests','employee_id'),('conveyance_requests','employer_id'),('conveyance_requests','receipt'),
    ('location_history','id'),('location_history','conveyance_request_id'),('location_history','employee_id')
), table_results AS (
  SELECT 'TABLE'::text AS item_type, e.table_name, NULL::text AS column_name,
         CASE WHEN t.table_name IS NULL THEN 'MISSING_TABLE' ELSE 'PRESENT_TABLE' END AS status
  FROM expected_tables e
  LEFT JOIN information_schema.tables t
    ON t.table_schema = 'public' AND t.table_name = e.table_name AND t.table_type = 'BASE TABLE'
), column_results AS (
  SELECT 'COLUMN'::text AS item_type, e.table_name, e.column_name,
         CASE
           WHEN t.table_name IS NULL THEN 'MISSING_TABLE'
           WHEN c.column_name IS NULL THEN 'MISSING_COLUMN'
           ELSE 'PRESENT_COLUMN'
         END AS status
  FROM critical_columns e
  LEFT JOIN information_schema.tables t
    ON t.table_schema = 'public' AND t.table_name = e.table_name AND t.table_type = 'BASE TABLE'
  LEFT JOIN information_schema.columns c
    ON c.table_schema = 'public' AND c.table_name = e.table_name AND c.column_name = e.column_name
)
SELECT item_type, table_name, column_name, status
FROM (
  SELECT * FROM table_results
  UNION ALL
  SELECT * FROM column_results
) audit
ORDER BY
  CASE status WHEN 'MISSING_TABLE' THEN 1 WHEN 'MISSING_COLUMN' THEN 2 ELSE 3 END,
  table_name,
  column_name NULLS FIRST;

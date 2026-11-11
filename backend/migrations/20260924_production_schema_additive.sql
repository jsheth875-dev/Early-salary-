-- DRAFT ONLY: do not run until the read-only audit output has been reviewed.
-- Source of truth: backend/schema.sql lines 786-922.
-- This file is additive and idempotent: it adds no tables, removes no data,
-- changes no existing column definition, and deliberately adds no indexes.

ALTER TABLE users ADD COLUMN IF NOT EXISTS company_document_name TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_document_type TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_document_base64 TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_logo_name TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_logo_type TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS company_logo_base64 TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_at TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_by TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS block_reason TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS cibil_score FLOAT DEFAULT 650;
ALTER TABLE users ADD COLUMN IF NOT EXISTS department_id TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS team_id TEXT DEFAULT '';

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS claim_number TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS details JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS expense_date TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approver_remarks TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payout_status TEXT DEFAULT 'not_credited';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS credited_to_wallet_at TEXT DEFAULT '';
ALTER TABLE conveyance_requests ADD COLUMN IF NOT EXISTS receipt JSONB DEFAULT '{}'::jsonb;

ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS repayment_months INT DEFAULT 1;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS fee_type TEXT DEFAULT 'amount';
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS platform_fee_percentage FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee_type TEXT DEFAULT 'amount';
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee_percentage FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS annual_roi_percentage FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS interest_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS total_repayment_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS repayment_total_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS installment_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS repayment_status TEXT DEFAULT 'pending';
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS repayment_start_date TEXT DEFAULT '';
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS repayment_end_date TEXT DEFAULT '';

ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS document_type TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS source_id TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS employer_id TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS employee_id TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS document_number TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS document_name TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS document_base64 TEXT DEFAULT '';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS mime_type TEXT DEFAULT 'application/pdf';
ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS email_sent_at TEXT DEFAULT '';

ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS principal_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS interest_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS opening_balance FLOAT DEFAULT 0;
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS closing_balance FLOAT DEFAULT 0;
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS paid_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS paid_date TEXT DEFAULT '';
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS marked_by TEXT DEFAULT '';
ALTER TABLE early_salary_repayment_schedule ADD COLUMN IF NOT EXISTS remarks TEXT DEFAULT '';

ALTER TABLE notification_tokens ADD COLUMN IF NOT EXISTS device_name TEXT DEFAULT '';
ALTER TABLE notification_tokens ADD COLUMN IF NOT EXISTS device_type TEXT DEFAULT 'android';
ALTER TABLE notification_tokens ADD COLUMN IF NOT EXISTS app_version TEXT DEFAULT '';
ALTER TABLE notification_tokens ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_type TEXT DEFAULT 'users';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_user_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_employer_id TEXT DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_employee_id TEXT DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS topic TEXT DEFAULT '';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS data JSONB DEFAULT '{}'::jsonb;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT DEFAULT '';
ALTER TABLE notification_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS platform_fee_type TEXT DEFAULT 'amount';
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS platform_fee_percentage FLOAT DEFAULT 2.0;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS annual_roi_percentage FLOAT DEFAULT 18.0;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS processing_fee_type TEXT DEFAULT 'amount';
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS processing_fee_amount FLOAT DEFAULT 499.0;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS processing_fee_percentage FLOAT DEFAULT 1.0;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS salary_date INT DEFAULT 1;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS allowed_repayment_months JSONB DEFAULT '[1,2,3,6]'::jsonb;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS reimbursement_receipt_required_amount FLOAT DEFAULT 1000;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS enabled_expense_categories JSONB DEFAULT '["office","food","client","other"]'::jsonb;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS reimbursement_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS early_salary_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS credit_card_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS group_health_enabled BOOLEAN DEFAULT TRUE;

ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS platform_fee_type TEXT DEFAULT 'amount';
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS platform_fee_percentage FLOAT DEFAULT 2.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS annual_roi_percentage FLOAT DEFAULT 18.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS processing_fee_type TEXT DEFAULT 'amount';
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS processing_fee_amount FLOAT DEFAULT 499.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS processing_fee_percentage FLOAT DEFAULT 1.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS salary_date INT DEFAULT 1;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS allowed_repayment_months JSONB DEFAULT '[1,2,3,6]'::jsonb;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS reimbursement_receipt_required_amount FLOAT DEFAULT 1000;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS enabled_expense_categories JSONB DEFAULT '["office","food","client","other"]'::jsonb;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS reimbursement_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS early_salary_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS credit_card_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS group_health_enabled BOOLEAN DEFAULT TRUE;

ALTER TABLE credit_cards ADD COLUMN IF NOT EXISTS bank_name TEXT DEFAULT '';
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS payment_frequency TEXT DEFAULT 'annually';
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS premium_paying_term TEXT DEFAULT '';
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS renewal_date TEXT DEFAULT '';
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS maturity_date TEXT DEFAULT '';
ALTER TABLE bbps_bill_fetches ADD COLUMN IF NOT EXISTS fetch_api_type TEXT DEFAULT 'BILL_FETCH';

ALTER TABLE group_health_programs ADD COLUMN IF NOT EXISTS employer_id TEXT DEFAULT '';
ALTER TABLE group_health_programs ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'not_started';
ALTER TABLE group_health_programs ADD COLUMN IF NOT EXISTS selected_coverage_tier TEXT DEFAULT '';
ALTER TABLE group_health_programs ADD COLUMN IF NOT EXISTS department_sum_assured JSONB DEFAULT '{}'::jsonb;
ALTER TABLE group_health_programs ADD COLUMN IF NOT EXISTS enrollment_locked BOOLEAN DEFAULT FALSE;
ALTER TABLE group_health_programs ADD COLUMN IF NOT EXISTS approved_quote_id TEXT DEFAULT '';
ALTER TABLE group_health_programs ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT '';
ALTER TABLE group_health_family_members ADD COLUMN IF NOT EXISTS employer_id TEXT DEFAULT '';
ALTER TABLE group_health_family_members ADD COLUMN IF NOT EXISTS employee_id TEXT DEFAULT '';
ALTER TABLE group_health_family_members ADD COLUMN IF NOT EXISTS name TEXT DEFAULT '';
ALTER TABLE group_health_family_members ADD COLUMN IF NOT EXISTS dob TEXT DEFAULT '';
ALTER TABLE group_health_family_members ADD COLUMN IF NOT EXISTS relation TEXT DEFAULT '';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS employer_id TEXT DEFAULT '';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS insurer_name TEXT DEFAULT '';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS premium_amount FLOAT DEFAULT 0;
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS sum_insured FLOAT DEFAULT 0;
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS benefits TEXT DEFAULT '';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT '';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'sent';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS document_name TEXT DEFAULT '';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS document_type TEXT DEFAULT 'application/pdf';
ALTER TABLE group_health_quotes ADD COLUMN IF NOT EXISTS document_base64 TEXT DEFAULT '';
ALTER TABLE group_health_policy_documents ADD COLUMN IF NOT EXISTS employer_id TEXT DEFAULT '';
ALTER TABLE group_health_policy_documents ADD COLUMN IF NOT EXISTS approved_quote_id TEXT DEFAULT '';
ALTER TABLE group_health_policy_documents ADD COLUMN IF NOT EXISTS document_name TEXT DEFAULT '';
ALTER TABLE group_health_policy_documents ADD COLUMN IF NOT EXISTS document_type TEXT DEFAULT 'application/pdf';
ALTER TABLE group_health_policy_documents ADD COLUMN IF NOT EXISTS document_base64 TEXT DEFAULT '';
ALTER TABLE group_health_cards ADD COLUMN IF NOT EXISTS employer_id TEXT DEFAULT '';
ALTER TABLE group_health_cards ADD COLUMN IF NOT EXISTS employee_id TEXT DEFAULT '';
ALTER TABLE group_health_cards ADD COLUMN IF NOT EXISTS document_name TEXT DEFAULT '';
ALTER TABLE group_health_cards ADD COLUMN IF NOT EXISTS document_type TEXT DEFAULT 'application/pdf';
ALTER TABLE group_health_cards ADD COLUMN IF NOT EXISTS document_base64 TEXT DEFAULT '';

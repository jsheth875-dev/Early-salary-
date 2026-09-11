-- Run this entire file in Supabase SQL Editor

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  mobile TEXT DEFAULT '',
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'employee',
  employee_id TEXT DEFAULT '',
  employer_id TEXT DEFAULT '',
  employer_name TEXT DEFAULT '',
  monthly_salary FLOAT DEFAULT 0,
  designation TEXT DEFAULT '',
  department TEXT DEFAULT '',
  department_id TEXT DEFAULT '',
  team_id TEXT DEFAULT '',
  branch_location TEXT DEFAULT '',
  supervisor_id TEXT DEFAULT '',
  supervisor_name TEXT DEFAULT '',
  joining_date TEXT DEFAULT '',
  bank_account TEXT DEFAULT '',
  bank_name TEXT DEFAULT '',
  ifsc_code TEXT DEFAULT '',
  address TEXT DEFAULT '',
  company_name TEXT DEFAULT '',
  company_document_name TEXT DEFAULT '',
  company_document_type TEXT DEFAULT '',
  company_document_base64 TEXT DEFAULT '',
  company_logo_name TEXT DEFAULT '',
  company_logo_type TEXT DEFAULT '',
  company_logo_base64 TEXT DEFAULT '',
  upi_id TEXT DEFAULT '',
  is_blocked BOOLEAN DEFAULT FALSE,
  blocked_at TEXT DEFAULT '',
  blocked_by TEXT DEFAULT '',
  block_reason TEXT DEFAULT '',
  cibil_score FLOAT DEFAULT 650,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  name TEXT NOT NULL,
  head_employee_id TEXT NOT NULL,
  head_name TEXT DEFAULT '',
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS department_teams (
  id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  department_id TEXT NOT NULL,
  name TEXT NOT NULL,
  leader_employee_id TEXT NOT NULL,
  leader_name TEXT DEFAULT '',
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  claim_number TEXT DEFAULT '',
  category TEXT DEFAULT '',
  amount FLOAT DEFAULT 0,
  description TEXT DEFAULT '',
  details JSONB DEFAULT '{}'::jsonb,
  receipt JSONB DEFAULT '{}'::jsonb,
  expense_date TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at TEXT DEFAULT '',
  approver_remarks TEXT DEFAULT '',
  payout_status TEXT DEFAULT 'not_credited',
  credited_to_wallet_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS early_salary_requests (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  advance_amount FLOAT DEFAULT 0,
  platform_fee FLOAT DEFAULT 0,
  fee_type TEXT DEFAULT 'amount',
  platform_fee_percentage FLOAT DEFAULT 0,
  processing_fee FLOAT DEFAULT 0,
  processing_fee_type TEXT DEFAULT 'amount',
  processing_fee_amount FLOAT DEFAULT 0,
  processing_fee_percentage FLOAT DEFAULT 0,
  annual_roi_percentage FLOAT DEFAULT 0,
  monthly_roi_percentage FLOAT DEFAULT 0,
  interest_amount FLOAT DEFAULT 0,
  total_repayment_amount FLOAT DEFAULT 0,
  disbursed_amount FLOAT DEFAULT 0,
  repayment_months INT DEFAULT 1,
  repayment_total_amount FLOAT DEFAULT 0,
  installment_amount FLOAT DEFAULT 0,
  repayment_status TEXT DEFAULT 'pending',
  repayment_start_date TEXT DEFAULT '',
  repayment_end_date TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  transfer_status TEXT DEFAULT 'pending',
  request_date TIMESTAMPTZ DEFAULT NOW(),
  repayment_date TEXT DEFAULT '',
  repaid BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS early_salary_repayment_schedule (
  id TEXT PRIMARY KEY,
  request_id TEXT DEFAULT '',
  employee_id TEXT DEFAULT '',
  employer_id TEXT DEFAULT '',
  installment_number INT DEFAULT 1,
  due_date TEXT DEFAULT '',
  due_amount FLOAT DEFAULT 0,
  principal_amount FLOAT DEFAULT 0,
  interest_amount FLOAT DEFAULT 0,
  opening_balance FLOAT DEFAULT 0,
  closing_balance FLOAT DEFAULT 0,
  paid_amount FLOAT DEFAULT 0,
  status TEXT DEFAULT 'pending',
  paid_date TEXT DEFAULT '',
  marked_by TEXT DEFAULT '',
  remarks TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS generated_documents (
  id TEXT PRIMARY KEY,
  document_type TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  employer_id TEXT DEFAULT '',
  employee_id TEXT DEFAULT '',
  document_number TEXT DEFAULT '',
  document_name TEXT DEFAULT '',
  document_base64 TEXT DEFAULT '',
  mime_type TEXT DEFAULT 'application/pdf',
  email_sent_at TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(document_type, source_type, source_id)
);

CREATE TABLE IF NOT EXISTS vouchers (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  employee_name TEXT DEFAULT '',
  name TEXT DEFAULT '',
  category TEXT DEFAULT 'food',
  icon TEXT DEFAULT 'gift',
  balance FLOAT DEFAULT 0,
  total FLOAT DEFAULT 0,
  expiry TEXT DEFAULT '',
  color TEXT DEFAULT '#3b82f6',
  transactions INT DEFAULT 0,
  upi_id TEXT DEFAULT '',
  status TEXT DEFAULT 'active',
  issued_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  employee_name TEXT DEFAULT '',
  amount FLOAT DEFAULT 0,
  bank_account TEXT DEFAULT '',
  bank_name TEXT DEFAULT '',
  ifsc_code TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  request_date TIMESTAMPTZ DEFAULT NOW(),
  processed_date TIMESTAMPTZ,
  remarks TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS wallet_topups (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  employee_name TEXT DEFAULT '',
  amount FLOAT DEFAULT 0,
  payment_method TEXT DEFAULT 'UPI',
  status TEXT DEFAULT 'completed',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_goals (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  title TEXT DEFAULT '',
  target_amount FLOAT DEFAULT 0,
  saved_amount FLOAT DEFAULT 0,
  target_date TEXT DEFAULT '',
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS networth_snapshots (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  cash FLOAT DEFAULT 0,
  bank_balance FLOAT DEFAULT 0,
  investments FLOAT DEFAULT 0,
  property_value FLOAT DEFAULT 0,
  other_assets FLOAT DEFAULT 0,
  credit_card_debt FLOAT DEFAULT 0,
  loans FLOAT DEFAULT 0,
  other_liabilities FLOAT DEFAULT 0,
  total_assets FLOAT DEFAULT 0,
  total_liabilities FLOAT DEFAULT 0,
  net_worth FLOAT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS credit_cards (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  cardholder_name TEXT DEFAULT '',
  bank_name TEXT DEFAULT '',
  brand TEXT DEFAULT '',
  last4 TEXT DEFAULT '',
  expiry TEXT DEFAULT '',
  due_date TEXT DEFAULT '',
  nickname TEXT DEFAULT '',
  reminder_enabled BOOLEAN DEFAULT TRUE,
  reminder_days_before INT DEFAULT 3,
  amount_due FLOAT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credit_card_payments (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  card_id TEXT DEFAULT '',
  amount FLOAT DEFAULT 0,
  paid_at TEXT DEFAULT NOW(),
  status TEXT DEFAULT 'success',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS insurance_policies (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  category TEXT DEFAULT '',
  provider_name TEXT DEFAULT '',
  policy_number TEXT DEFAULT '',
  coverage_amount FLOAT DEFAULT 0,
  premium_amount FLOAT DEFAULT 0,
  payment_frequency TEXT DEFAULT 'annually',
  premium_paying_term TEXT DEFAULT '',
  renewal_date TEXT DEFAULT '',
  expiry_date TEXT DEFAULT '',
  maturity_date TEXT DEFAULT '',
  document_name TEXT DEFAULT '',
  document_type TEXT DEFAULT 'application/pdf',
  document_base64 TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS locker_documents (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  category TEXT DEFAULT '',
  title TEXT DEFAULT '',
  document_number TEXT DEFAULT '',
  expiry_date TEXT DEFAULT '',
  document_name TEXT DEFAULT '',
  document_type TEXT DEFAULT 'application/pdf',
  document_base64 TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS group_health_programs (
  id TEXT PRIMARY KEY,
  employer_id TEXT DEFAULT '',
  status TEXT DEFAULT 'not_started',
  selected_coverage_tier TEXT DEFAULT '',
  department_sum_assured JSONB DEFAULT '{}'::jsonb,
  enrollment_locked BOOLEAN DEFAULT FALSE,
  approved_quote_id TEXT DEFAULT '',
  approval_status TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS group_health_family_members (
  id TEXT PRIMARY KEY,
  employer_id TEXT DEFAULT '',
  employee_id TEXT DEFAULT '',
  name TEXT DEFAULT '',
  dob TEXT DEFAULT '',
  relation TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS group_health_quotes (
  id TEXT PRIMARY KEY,
  employer_id TEXT DEFAULT '',
  insurer_name TEXT DEFAULT '',
  premium_amount FLOAT DEFAULT 0,
  sum_insured FLOAT DEFAULT 0,
  benefits TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'sent',
  document_name TEXT DEFAULT '',
  document_type TEXT DEFAULT 'application/pdf',
  document_base64 TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS group_health_policy_documents (
  id TEXT PRIMARY KEY,
  employer_id TEXT DEFAULT '',
  approved_quote_id TEXT DEFAULT '',
  document_name TEXT DEFAULT '',
  document_type TEXT DEFAULT 'application/pdf',
  document_base64 TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS group_health_cards (
  id TEXT PRIMARY KEY,
  employer_id TEXT DEFAULT '',
  employee_id TEXT DEFAULT '',
  document_name TEXT DEFAULT '',
  document_type TEXT DEFAULT 'application/pdf',
  document_base64 TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY,
  fee_slabs JSONB DEFAULT '[{"min_amount":0,"max_amount":25000,"fee":499},{"min_amount":25001,"max_amount":50000,"fee":699},{"min_amount":50001,"max_amount":100000,"fee":999}]'::jsonb,
  platform_fee_type TEXT DEFAULT 'amount',
  platform_fee_percentage FLOAT DEFAULT 2.0,
  annual_roi_percentage FLOAT DEFAULT 18.0,
  processing_fee_type TEXT DEFAULT 'amount',
  processing_fee_amount FLOAT DEFAULT 499.0,
  processing_fee_percentage FLOAT DEFAULT 1.0,
  max_salary_percentage FLOAT DEFAULT 50.0,
  max_withdrawals_per_month INT DEFAULT 2,
  min_early_salary_amount FLOAT DEFAULT 1000,
  max_early_salary_amount FLOAT DEFAULT 100000,
  salary_date INT DEFAULT 1,
  allowed_repayment_months JSONB DEFAULT '[1,2,3,6]'::jsonb,
  reimbursement_receipt_required_amount FLOAT DEFAULT 1000,
  enabled_expense_categories JSONB DEFAULT '["office","food","client","other"]'::jsonb,
  reimbursement_enabled BOOLEAN DEFAULT TRUE,
  early_salary_enabled BOOLEAN DEFAULT TRUE,
  credit_card_enabled BOOLEAN DEFAULT TRUE,
  group_health_enabled BOOLEAN DEFAULT TRUE
);

INSERT INTO platform_settings (id) VALUES ('platform_settings') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS employer_settings (
  id TEXT PRIMARY KEY,
  employer_id TEXT UNIQUE,
  fee_slabs JSONB DEFAULT '[{"min_amount":0,"max_amount":25000,"fee":499},{"min_amount":25001,"max_amount":50000,"fee":699},{"min_amount":50001,"max_amount":100000,"fee":999}]'::jsonb,
  platform_fee_type TEXT DEFAULT 'amount',
  platform_fee_percentage FLOAT DEFAULT 2.0,
  annual_roi_percentage FLOAT DEFAULT 18.0,
  processing_fee_type TEXT DEFAULT 'amount',
  processing_fee_amount FLOAT DEFAULT 499.0,
  processing_fee_percentage FLOAT DEFAULT 1.0,
  max_salary_percentage FLOAT DEFAULT 50.0,
  max_withdrawals_per_month INT DEFAULT 2,
  min_early_salary_amount FLOAT DEFAULT 1000,
  max_early_salary_amount FLOAT DEFAULT 100000,
  salary_date INT DEFAULT 1,
  allowed_repayment_months JSONB DEFAULT '[1,2,3,6]'::jsonb,
  reimbursement_enabled BOOLEAN DEFAULT TRUE,
  early_salary_enabled BOOLEAN DEFAULT TRUE,
  credit_card_enabled BOOLEAN DEFAULT TRUE,
  group_health_enabled BOOLEAN DEFAULT TRUE,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE,
  email TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  used BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  merchant TEXT DEFAULT '',
  amount FLOAT DEFAULT 0,
  date TEXT DEFAULT '',
  type TEXT DEFAULT '',
  icon TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS bbps_bill_fetches (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  provider TEXT DEFAULT 'mock',
  provider_ref_id TEXT DEFAULT '',
  category TEXT DEFAULT '',
  biller_id TEXT DEFAULT '',
  biller_name TEXT DEFAULT '',
  customer_params JSONB DEFAULT '{}'::jsonb,
  status TEXT DEFAULT 'pending',
  amount FLOAT DEFAULT 0,
  convenience_fee FLOAT DEFAULT 0,
  customer_name TEXT DEFAULT '',
  due_date TEXT DEFAULT '',
  bill_number TEXT DEFAULT '',
  failure_reason TEXT DEFAULT '',
  fetch_api_type TEXT DEFAULT 'BILL_FETCH',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS bbps_payments (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  bill_fetch_id TEXT DEFAULT '',
  provider TEXT DEFAULT 'mock',
  provider_ref_id TEXT DEFAULT '',
  idempotency_key TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  amount FLOAT DEFAULT 0,
  convenience_fee FLOAT DEFAULT 0,
  payment_mode TEXT DEFAULT 'UPI',
  account_info TEXT DEFAULT '',
  receipt_number TEXT DEFAULT '',
  failure_reason TEXT DEFAULT '',
  refund_status TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS notification_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_name TEXT DEFAULT '',
  device_type TEXT DEFAULT 'android',
  fcm_token TEXT NOT NULL,
  app_version TEXT DEFAULT '',
  last_seen TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, device_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL,
  image TEXT DEFAULT '',
  icon TEXT DEFAULT '',
  deep_link TEXT DEFAULT '',
  priority TEXT DEFAULT 'normal',
  status TEXT DEFAULT 'draft',
  scheduled_time TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  target_type TEXT DEFAULT 'users',
  target_user_ids JSONB DEFAULT '[]'::jsonb,
  target_employer_id TEXT DEFAULT '',
  target_employee_id TEXT DEFAULT '',
  topic TEXT DEFAULT '',
  data JSONB DEFAULT '{}'::jsonb,
  dedupe_key TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS notification_logs (
  id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  provider_response JSONB DEFAULT '{}'::jsonb,
  error TEXT DEFAULT '',
  sent_at TEXT DEFAULT '',
  opened_at TEXT DEFAULT '',
  clicked_at TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_tokens_user_id ON notification_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_status_schedule ON notifications(status, scheduled_time);
CREATE INDEX IF NOT EXISTS idx_notifications_dedupe_key ON notifications(dedupe_key);
CREATE INDEX IF NOT EXISTS idx_notification_logs_user_id ON notification_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_notification_logs_notification_id ON notification_logs(notification_id);

CREATE INDEX IF NOT EXISTS idx_users_employee_id_role ON users(employee_id, role);
CREATE INDEX IF NOT EXISTS idx_users_employer_id_role ON users(employer_id, role);
CREATE INDEX IF NOT EXISTS idx_users_supervisor_id_role ON users(supervisor_id, role);
CREATE INDEX IF NOT EXISTS idx_expenses_employee_submitted_at ON expenses(employee_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_employee_status_submitted_at ON expenses(employee_id, status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_status_submitted_at ON expenses(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_details_gin ON expenses USING GIN (details);
CREATE INDEX IF NOT EXISTS idx_early_salary_employee_request_date ON early_salary_requests(employee_id, request_date DESC);
CREATE INDEX IF NOT EXISTS idx_early_salary_employee_status_request_date ON early_salary_requests(employee_id, status, request_date DESC);
CREATE INDEX IF NOT EXISTS idx_repayment_schedule_request_installment ON early_salary_repayment_schedule(request_id, installment_number);
CREATE INDEX IF NOT EXISTS idx_repayment_schedule_employer_due_date ON early_salary_repayment_schedule(employer_id, due_date);
CREATE INDEX IF NOT EXISTS idx_vouchers_employee_issued_at ON vouchers(employee_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_employee_request_date ON withdrawals(employee_id, request_date DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_employee_status_request_date ON withdrawals(employee_id, status, request_date DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_topups_employee_status ON wallet_topups(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_wallet_topups_employee_created_at ON wallet_topups(employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_credit_cards_employee_created_at ON credit_cards(employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_credit_card_payments_employee_created_at ON credit_card_payments(employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generated_documents_source_lookup ON generated_documents(source_type, source_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_insurance_policies_employee_created_at ON insurance_policies(employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_locker_documents_employee_created_at ON locker_documents(employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_health_programs_employer ON group_health_programs(employer_id);
CREATE INDEX IF NOT EXISTS idx_group_health_family_employer_employee ON group_health_family_members(employer_id, employee_id);
CREATE INDEX IF NOT EXISTS idx_group_health_quotes_employer_updated_at ON group_health_quotes(employer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_health_policies_employer ON group_health_policy_documents(employer_id);
CREATE INDEX IF NOT EXISTS idx_group_health_cards_employee_updated_at ON group_health_cards(employee_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_health_cards_employer_employee ON group_health_cards(employer_id, employee_id);

CREATE TABLE IF NOT EXISTS conveyance_requests (
  id TEXT PRIMARY KEY,
  employee_id TEXT DEFAULT '',
  employee_name TEXT DEFAULT '',
  employer_id TEXT DEFAULT '',
  from_location TEXT DEFAULT '',
  to_location TEXT DEFAULT '',
  travel_date TEXT DEFAULT '',
  mode_of_transport TEXT DEFAULT '',
  distance_km FLOAT DEFAULT 0,
  amount_claimed FLOAT DEFAULT 0,
  purpose TEXT DEFAULT '',
  return_trip BOOLEAN DEFAULT FALSE,
  status TEXT DEFAULT 'pending_l1',
  gps_verification TEXT DEFAULT 'unavailable',
  actual_lat FLOAT,
  actual_lon FLOAT,
  gps_distance_from_origin_m INT,
  receipt JSONB DEFAULT '{}'::jsonb,
  l1_status TEXT DEFAULT 'pending',
  l1_comment TEXT DEFAULT '',
  l1_reviewed_at TEXT DEFAULT '',
  l1_reviewer_name TEXT DEFAULT '',
  l2_status TEXT DEFAULT 'pending',
  l2_comment TEXT DEFAULT '',
  l2_reviewed_at TEXT DEFAULT '',
  l2_reviewer_name TEXT DEFAULT '',
  hr_status TEXT DEFAULT 'pending',
  hr_comment TEXT DEFAULT '',
  hr_reviewed_at TEXT DEFAULT '',
  hr_reviewer_name TEXT DEFAULT '',
  submitted_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS location_history (
  id TEXT PRIMARY KEY,
  conveyance_request_id TEXT DEFAULT '',
  employee_id TEXT DEFAULT '',
  latitude FLOAT,
  longitude FLOAT,
  address TEXT DEFAULT '',
  captured_at TEXT DEFAULT ''
);

CREATE OR REPLACE FUNCTION app_jwt_role() RETURNS TEXT
LANGUAGE sql STABLE AS $$ SELECT COALESCE(auth.jwt() ->> 'role', '') $$;

CREATE OR REPLACE FUNCTION app_jwt_sub() RETURNS TEXT
LANGUAGE sql STABLE AS $$ SELECT COALESCE(auth.jwt() ->> 'sub', auth.uid()::text, '') $$;

CREATE OR REPLACE FUNCTION app_jwt_employee_id() RETURNS TEXT
LANGUAGE sql STABLE AS $$ SELECT COALESCE(auth.jwt() ->> 'employee_id', '') $$;

CREATE OR REPLACE FUNCTION app_is_admin() RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$ SELECT app_jwt_role() = 'admin' $$;

CREATE OR REPLACE FUNCTION app_employee_scope(row_employee_id TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT
    app_is_admin()
    OR (app_jwt_role() IN ('employee', 'customer') AND app_jwt_employee_id() = row_employee_id)
    OR (
      app_jwt_role() = 'employer'
      AND EXISTS (
        SELECT 1 FROM users u
        WHERE u.role = 'employee'
          AND u.employee_id = row_employee_id
          AND u.employer_id = app_jwt_sub()
      )
    )
$$;

CREATE OR REPLACE FUNCTION app_employer_scope(row_employer_id TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT app_is_admin() OR (app_jwt_role() = 'employer' AND app_jwt_sub() = row_employer_id)
$$;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE department_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE early_salary_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE early_salary_repayment_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE generated_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_topups ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE networth_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_card_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE insurance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE locker_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_health_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_health_family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_health_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_health_policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_health_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE employer_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bbps_bill_fetches ENABLE ROW LEVEL SECURITY;
ALTER TABLE bbps_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE conveyance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE location_history ENABLE ROW LEVEL SECURITY;

ALTER TABLE notification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification_tokens' AND policyname = 'notification_tokens_owner_select') THEN
    CREATE POLICY notification_tokens_owner_select ON notification_tokens FOR SELECT USING (auth.uid()::text = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification_tokens' AND policyname = 'notification_tokens_owner_write') THEN
    CREATE POLICY notification_tokens_owner_write ON notification_tokens FOR ALL USING (auth.uid()::text = user_id) WITH CHECK (auth.uid()::text = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification_logs' AND policyname = 'notification_logs_owner_select') THEN
    CREATE POLICY notification_logs_owner_select ON notification_logs FOR SELECT USING (auth.uid()::text = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification_logs' AND policyname = 'notification_logs_owner_update') THEN
    CREATE POLICY notification_logs_owner_update ON notification_logs FOR UPDATE USING (auth.uid()::text = user_id) WITH CHECK (auth.uid()::text = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notifications' AND policyname = 'notifications_authenticated_select') THEN
    CREATE POLICY notifications_authenticated_select ON notifications FOR SELECT USING (auth.role() = 'authenticated');
  END IF;
END $$;

DO $$
DECLARE
  employee_table TEXT;
  employer_table TEXT;
BEGIN
  DROP POLICY IF EXISTS users_scope_select ON users;
  DROP POLICY IF EXISTS users_admin_write ON users;
  CREATE POLICY users_scope_select ON users FOR SELECT USING (
    app_is_admin()
    OR id = app_jwt_sub()
    OR (role = 'employee' AND app_jwt_role() IN ('employee', 'customer') AND employee_id = app_jwt_employee_id())
    OR (role = 'employee' AND app_jwt_role() = 'employer' AND employer_id = app_jwt_sub())
    OR (role = 'employer' AND app_jwt_role() = 'employer' AND id = app_jwt_sub())
  );
  CREATE POLICY users_admin_write ON users FOR ALL USING (app_is_admin()) WITH CHECK (app_is_admin());

  DROP POLICY IF EXISTS departments_scope_select ON departments;
  DROP POLICY IF EXISTS departments_scope_write ON departments;
  CREATE POLICY departments_scope_select ON departments FOR SELECT USING (app_employer_scope(employer_id));
  CREATE POLICY departments_scope_write ON departments FOR ALL USING (app_employer_scope(employer_id)) WITH CHECK (app_employer_scope(employer_id));

  DROP POLICY IF EXISTS department_teams_scope_select ON department_teams;
  DROP POLICY IF EXISTS department_teams_scope_write ON department_teams;
  CREATE POLICY department_teams_scope_select ON department_teams FOR SELECT USING (app_employer_scope(employer_id));
  CREATE POLICY department_teams_scope_write ON department_teams FOR ALL USING (app_employer_scope(employer_id)) WITH CHECK (app_employer_scope(employer_id));

  DROP POLICY IF EXISTS notification_tokens_owner_select ON notification_tokens;
  DROP POLICY IF EXISTS notification_tokens_owner_write ON notification_tokens;
  DROP POLICY IF EXISTS notification_logs_owner_select ON notification_logs;
  DROP POLICY IF EXISTS notification_logs_owner_update ON notification_logs;
  DROP POLICY IF EXISTS notifications_authenticated_select ON notifications;
  CREATE POLICY notification_tokens_owner_select ON notification_tokens FOR SELECT USING (app_jwt_sub() = user_id);
  CREATE POLICY notification_tokens_owner_write ON notification_tokens FOR ALL USING (app_jwt_sub() = user_id) WITH CHECK (app_jwt_sub() = user_id);
  CREATE POLICY notification_logs_owner_select ON notification_logs FOR SELECT USING (app_jwt_sub() = user_id);
  CREATE POLICY notification_logs_owner_update ON notification_logs FOR UPDATE USING (app_jwt_sub() = user_id) WITH CHECK (app_jwt_sub() = user_id);
  CREATE POLICY notifications_authenticated_select ON notifications FOR SELECT USING (auth.role() = 'authenticated');

  FOREACH employee_table IN ARRAY ARRAY[
    'expenses',
    'early_salary_requests',
    'vouchers',
    'withdrawals',
    'wallet_topups',
    'wallet_goals',
    'networth_snapshots',
    'credit_cards',
    'credit_card_payments',
    'insurance_policies',
    'locker_documents',
    'transactions',
    'bbps_bill_fetches',
    'bbps_payments',
    'location_history'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', employee_table || '_scope_select', employee_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', employee_table || '_scope_write', employee_table);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_employee_scope(employee_id))', employee_table || '_scope_select', employee_table);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (app_employee_scope(employee_id)) WITH CHECK (app_employee_scope(employee_id))', employee_table || '_scope_write', employee_table);
  END LOOP;

  DROP POLICY IF EXISTS early_salary_repayment_schedule_scope_select ON early_salary_repayment_schedule;
  DROP POLICY IF EXISTS early_salary_repayment_schedule_scope_write ON early_salary_repayment_schedule;
  CREATE POLICY early_salary_repayment_schedule_scope_select ON early_salary_repayment_schedule
    FOR SELECT USING (app_employee_scope(employee_id) OR app_employer_scope(employer_id));
  CREATE POLICY early_salary_repayment_schedule_scope_write ON early_salary_repayment_schedule
    FOR ALL USING (app_is_admin() OR app_employer_scope(employer_id))
    WITH CHECK (app_is_admin() OR app_employer_scope(employer_id));

  DROP POLICY IF EXISTS generated_documents_scope_select ON generated_documents;
  DROP POLICY IF EXISTS generated_documents_scope_write ON generated_documents;
  CREATE POLICY generated_documents_scope_select ON generated_documents
    FOR SELECT USING (app_employee_scope(employee_id) OR app_employer_scope(employer_id));
  CREATE POLICY generated_documents_scope_write ON generated_documents
    FOR ALL USING (app_is_admin() OR app_employer_scope(employer_id))
    WITH CHECK (app_is_admin() OR app_employer_scope(employer_id));

  FOREACH employer_table IN ARRAY ARRAY[
    'group_health_programs',
    'group_health_quotes',
    'group_health_policy_documents',
    'employer_settings'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', employer_table || '_scope_select', employer_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', employer_table || '_scope_write', employer_table);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_employer_scope(employer_id))', employer_table || '_scope_select', employer_table);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (app_employer_scope(employer_id)) WITH CHECK (app_employer_scope(employer_id))', employer_table || '_scope_write', employer_table);
  END LOOP;

  DROP POLICY IF EXISTS group_health_family_members_scope_select ON group_health_family_members;
  DROP POLICY IF EXISTS group_health_family_members_scope_write ON group_health_family_members;
  CREATE POLICY group_health_family_members_scope_select ON group_health_family_members
    FOR SELECT USING (app_employee_scope(employee_id) OR app_employer_scope(employer_id));
  CREATE POLICY group_health_family_members_scope_write ON group_health_family_members
    FOR ALL USING (app_employee_scope(employee_id) OR app_employer_scope(employer_id))
    WITH CHECK (app_employee_scope(employee_id) OR app_employer_scope(employer_id));

  DROP POLICY IF EXISTS group_health_cards_scope_select ON group_health_cards;
  DROP POLICY IF EXISTS group_health_cards_scope_write ON group_health_cards;
  CREATE POLICY group_health_cards_scope_select ON group_health_cards
    FOR SELECT USING (app_employee_scope(employee_id) OR app_employer_scope(employer_id));
  CREATE POLICY group_health_cards_scope_write ON group_health_cards
    FOR ALL USING (app_is_admin() OR app_employer_scope(employer_id))
    WITH CHECK (app_is_admin() OR app_employer_scope(employer_id));

  DROP POLICY IF EXISTS conveyance_requests_scope_select ON conveyance_requests;
  DROP POLICY IF EXISTS conveyance_requests_scope_write ON conveyance_requests;
  CREATE POLICY conveyance_requests_scope_select ON conveyance_requests
    FOR SELECT USING (app_employee_scope(employee_id) OR app_employer_scope(employer_id));
  CREATE POLICY conveyance_requests_scope_write ON conveyance_requests
    FOR ALL USING (app_employee_scope(employee_id) OR app_employer_scope(employer_id))
    WITH CHECK (app_employee_scope(employee_id) OR app_employer_scope(employer_id));

  DROP POLICY IF EXISTS platform_settings_authenticated_select ON platform_settings;
  DROP POLICY IF EXISTS platform_settings_admin_write ON platform_settings;
  CREATE POLICY platform_settings_authenticated_select ON platform_settings FOR SELECT USING (auth.role() = 'authenticated');
  CREATE POLICY platform_settings_admin_write ON platform_settings FOR ALL USING (app_is_admin()) WITH CHECK (app_is_admin());

  DROP POLICY IF EXISTS password_resets_no_direct_access ON password_resets;
  CREATE POLICY password_resets_no_direct_access ON password_resets FOR ALL USING (false) WITH CHECK (false);
END $$;

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS claim_number TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS details JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS expense_date TEXT DEFAULT '';
ALTER TABLE conveyance_requests ADD COLUMN IF NOT EXISTS receipt JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approver_remarks TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payout_status TEXT DEFAULT 'not_credited';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS credited_to_wallet_at TEXT DEFAULT '';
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
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS repayment_months INT DEFAULT 1;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS fee_type TEXT DEFAULT 'amount';
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS platform_fee_percentage FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee_type TEXT DEFAULT 'amount';
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee_amount FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS processing_fee_percentage FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS annual_roi_percentage FLOAT DEFAULT 0;
ALTER TABLE early_salary_requests ADD COLUMN IF NOT EXISTS monthly_roi_percentage FLOAT DEFAULT 0;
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
CREATE UNIQUE INDEX IF NOT EXISTS generated_documents_source_unique
  ON generated_documents(document_type, source_type, source_id);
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
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS platform_fee_type TEXT DEFAULT 'amount';
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS platform_fee_percentage FLOAT DEFAULT 2.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS annual_roi_percentage FLOAT DEFAULT 18.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS processing_fee_type TEXT DEFAULT 'amount';
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS processing_fee_amount FLOAT DEFAULT 499.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS processing_fee_percentage FLOAT DEFAULT 1.0;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS salary_date INT DEFAULT 1;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS allowed_repayment_months JSONB DEFAULT '[1,2,3,6]'::jsonb;
ALTER TABLE credit_cards ADD COLUMN IF NOT EXISTS bank_name TEXT DEFAULT '';
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS reimbursement_receipt_required_amount FLOAT DEFAULT 1000;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS enabled_expense_categories JSONB DEFAULT '["office","food","client","other"]'::jsonb;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS reimbursement_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS early_salary_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS credit_card_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS group_health_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS reimbursement_receipt_required_amount FLOAT DEFAULT 1000;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS enabled_expense_categories JSONB DEFAULT '["office","food","client","other"]'::jsonb;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS reimbursement_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS early_salary_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS credit_card_enabled BOOLEAN DEFAULT TRUE;
ALTER TABLE employer_settings ADD COLUMN IF NOT EXISTS group_health_enabled BOOLEAN DEFAULT TRUE;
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

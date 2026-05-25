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
  joining_date TEXT DEFAULT '',
  bank_account TEXT DEFAULT '',
  bank_name TEXT DEFAULT '',
  ifsc_code TEXT DEFAULT '',
  address TEXT DEFAULT '',
  company_name TEXT DEFAULT '',
  upi_id TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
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
  disbursed_amount FLOAT DEFAULT 0,
  status TEXT DEFAULT 'pending',
  transfer_status TEXT DEFAULT 'pending',
  request_date TIMESTAMPTZ DEFAULT NOW(),
  repayment_date TEXT DEFAULT '',
  repaid BOOLEAN DEFAULT FALSE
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

CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY,
  fee_slabs JSONB DEFAULT '[{"min_amount":0,"max_amount":25000,"fee":499},{"min_amount":25001,"max_amount":50000,"fee":699},{"min_amount":50001,"max_amount":100000,"fee":999}]'::jsonb,
  max_salary_percentage FLOAT DEFAULT 50.0,
  max_withdrawals_per_month INT DEFAULT 2,
  min_early_salary_amount FLOAT DEFAULT 1000,
  max_early_salary_amount FLOAT DEFAULT 100000,
  reimbursement_receipt_required_amount FLOAT DEFAULT 1000,
  enabled_expense_categories JSONB DEFAULT '["office","food","client","other"]'::jsonb
);

INSERT INTO platform_settings (id) VALUES ('platform_settings') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS employer_settings (
  id TEXT PRIMARY KEY,
  employer_id TEXT UNIQUE,
  fee_slabs JSONB DEFAULT '[{"min_amount":0,"max_amount":25000,"fee":499},{"min_amount":25001,"max_amount":50000,"fee":699},{"min_amount":50001,"max_amount":100000,"fee":999}]'::jsonb,
  max_salary_percentage FLOAT DEFAULT 50.0,
  max_withdrawals_per_month INT DEFAULT 2,
  min_early_salary_amount FLOAT DEFAULT 1000,
  max_early_salary_amount FLOAT DEFAULT 100000,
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

ALTER TABLE users DISABLE ROW LEVEL SECURITY;
ALTER TABLE expenses DISABLE ROW LEVEL SECURITY;
ALTER TABLE early_salary_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE vouchers DISABLE ROW LEVEL SECURITY;
ALTER TABLE withdrawals DISABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE employer_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets DISABLE ROW LEVEL SECURITY;
ALTER TABLE transactions DISABLE ROW LEVEL SECURITY;
ALTER TABLE bbps_bill_fetches DISABLE ROW LEVEL SECURITY;
ALTER TABLE bbps_payments DISABLE ROW LEVEL SECURITY;
ALTER TABLE conveyance_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE location_history DISABLE ROW LEVEL SECURITY;

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS claim_number TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS details JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS expense_date TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS approver_remarks TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payout_status TEXT DEFAULT 'not_credited';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS credited_to_wallet_at TEXT DEFAULT '';
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS reimbursement_receipt_required_amount FLOAT DEFAULT 1000;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS enabled_expense_categories JSONB DEFAULT '["office","food","client","other"]'::jsonb;
ALTER TABLE bbps_bill_fetches ADD COLUMN IF NOT EXISTS fetch_api_type TEXT DEFAULT 'BILL_FETCH';

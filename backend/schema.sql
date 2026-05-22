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
  category TEXT DEFAULT '',
  amount FLOAT DEFAULT 0,
  description TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at TEXT DEFAULT ''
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
  max_early_salary_amount FLOAT DEFAULT 100000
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

ALTER TABLE users DISABLE ROW LEVEL SECURITY;
ALTER TABLE expenses DISABLE ROW LEVEL SECURITY;
ALTER TABLE early_salary_requests DISABLE ROW LEVEL SECURITY;
ALTER TABLE vouchers DISABLE ROW LEVEL SECURITY;
ALTER TABLE withdrawals DISABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE employer_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE password_resets DISABLE ROW LEVEL SECURITY;
ALTER TABLE transactions DISABLE ROW LEVEL SECURITY;

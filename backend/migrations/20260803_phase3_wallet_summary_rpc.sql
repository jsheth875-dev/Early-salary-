-- Phase 3 wallet summary RPC.
-- Source of truth remains expenses, wallet_topups, and withdrawals.
-- Do not run inside a production change without first validating old vs new calculations.

CREATE OR REPLACE FUNCTION public.get_wallet_summary(p_employee_id TEXT)
RETURNS TABLE (
  total_approved NUMERIC,
  total_added NUMERIC,
  total_withdrawn NUMERIC,
  available_balance NUMERIC,
  approved_expenses_count BIGINT,
  topups_count BIGINT,
  withdrawals_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH approved_expenses AS (
    SELECT
      COALESCE(SUM(COALESCE(amount, 0)::numeric), 0::numeric) AS total_amount,
      COUNT(*) AS row_count
    FROM expenses
    WHERE employee_id = p_employee_id
      AND status = 'approved'
  ),
  completed_topups AS (
    SELECT
      COALESCE(SUM(COALESCE(amount, 0)::numeric), 0::numeric) AS total_amount,
      COUNT(*) AS row_count
    FROM wallet_topups
    WHERE employee_id = p_employee_id
      AND status = 'completed'
  ),
  debited_withdrawals AS (
    SELECT
      COALESCE(SUM(COALESCE(amount, 0)::numeric), 0::numeric) AS total_amount,
      COUNT(*) AS row_count
    FROM withdrawals
    WHERE employee_id = p_employee_id
      AND status IN ('pending', 'approved', 'processing', 'completed')
  )
  SELECT
    approved_expenses.total_amount AS total_approved,
    completed_topups.total_amount AS total_added,
    debited_withdrawals.total_amount AS total_withdrawn,
    GREATEST(
      0::numeric,
      approved_expenses.total_amount + completed_topups.total_amount - debited_withdrawals.total_amount
    ) AS available_balance,
    approved_expenses.row_count AS approved_expenses_count,
    completed_topups.row_count AS topups_count,
    debited_withdrawals.row_count AS withdrawals_count
  FROM approved_expenses, completed_topups, debited_withdrawals;
$$;

REVOKE ALL ON FUNCTION public.get_wallet_summary(TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.get_wallet_summary(TEXT) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.get_wallet_summary(TEXT) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_wallet_summary(TEXT) TO service_role';
  END IF;
END $$;

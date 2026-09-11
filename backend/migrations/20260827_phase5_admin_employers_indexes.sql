-- Phase 5 admin employer list optimization.
-- Supports /api/admin/employers initial employer scan by role without duplicating
-- existing employee/employer_id composite indexes from Phase 2.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_role
  ON users(role);

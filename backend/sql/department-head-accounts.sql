-- Department-head accounts: additive, rerunnable. Local PostgreSQL only.
-- Prerequisite: sql/rbac-migration.sql (users.is_active, user_department_assignments, password_reset_tokens).

-- 1. One-time setup/reset tokens: record what the token is for and who issued it.
--    Only the SHA-256 hash of a token is ever stored (token_hash); the raw token is returned once.
ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS purpose VARCHAR(20) NOT NULL DEFAULT 'reset';
ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_user_department_assignments_department ON user_department_assignments (department_id);

-- 2. Audit trail for account administration (create, disable, reactivate, reset, role/department change).
CREATE TABLE IF NOT EXISTS account_audit_log (
  id SERIAL PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(40) NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_account_audit_log_target ON account_audit_log (target_user_id, created_at DESC);

-- 3. A department head must never own a student profile (enforced in the database as a backstop).
CREATE OR REPLACE FUNCTION trg_students_no_department_head() RETURNS trigger AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM users WHERE id = NEW.user_id AND role = 'department_head'
  ) THEN
    RAISE EXCEPTION 'A department head account cannot have a student profile' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS students_no_department_head ON students;
CREATE TRIGGER students_no_department_head
  BEFORE INSERT OR UPDATE OF user_id ON students
  FOR EACH ROW EXECUTE FUNCTION trg_students_no_department_head();

CREATE OR REPLACE FUNCTION trg_users_head_has_no_student() RETURNS trigger AS $$
BEGIN
  IF NEW.role = 'department_head' AND EXISTS (SELECT 1 FROM students WHERE user_id = NEW.id) THEN
    RAISE EXCEPTION 'A user with a student profile cannot become a department head' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_head_has_no_student ON users;
CREATE TRIGGER users_head_has_no_student
  BEFORE INSERT OR UPDATE OF role ON users
  FOR EACH ROW EXECUTE FUNCTION trg_users_head_has_no_student();

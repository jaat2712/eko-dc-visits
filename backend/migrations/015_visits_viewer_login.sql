-- 015_visits_viewer_login.sql
-- Username/password login for web-only accounts that don't have a phone to
-- send an OTP to (e.g. VISITS_VIEWER: read-only, restricted to /dashboard/visits).
-- Phone-login (DC/CIRCLE_HEAD/NATIONAL_HEAD/...) accounts leave these columns null.

ALTER TABLE users ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_uidx ON users (username) WHERE username IS NOT NULL;

ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('DC','CIRCLE_HEAD','NATIONAL_HEAD','HR_ADMIN','CORPORATE_ADMIN','BANK_OFFICIAL','VISITS_VIEWER'));

-- Safe to run again: creates only what is missing.
CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb NOT NULL);

CREATE TABLE IF NOT EXISTS employees (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code ~ '^[0-9]+$'), -- ID on the scanners
  name text NOT NULL,
  department text NOT NULL DEFAULT '',
  start_date date,
  end_date date
);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS staff_code text; -- ID the university sign-in sends
CREATE UNIQUE INDEX IF NOT EXISTS employees_staff_code ON employees (staff_code);
-- For ThaID. Only a keyed hash (lib/citizenId.ts) and the last four digits, never the citizen ID itself.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS citizen_hash text;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS citizen_last4 text CHECK ((citizen_hash IS NULL) = (citizen_last4 IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS employees_citizen_hash ON employees (citizen_hash);

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'employee')),
  employee_id integer UNIQUE REFERENCES employees(id),
  must_change boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  failed_logins integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  CHECK (role = 'admin' OR employee_id IS NOT NULL)
);
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL; -- empty for people who only use the university sign-in

-- Periods in which a person is turned off: from_date is the first day that does not count, to_date the day they count again.
CREATE TABLE IF NOT EXISTS employee_closures (
  employee_id integer NOT NULL REFERENCES employees(id),
  from_date date NOT NULL,
  to_date date CHECK (to_date > from_date),
  PRIMARY KEY (employee_id, from_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS employee_closures_open ON employee_closures (employee_id) WHERE to_date IS NULL;
-- Accounts turned off before this table existed.
INSERT INTO employee_closures (employee_id, from_date)
  SELECT employee_id, (now() AT TIME ZONE 'Asia/Bangkok')::date FROM users WHERE NOT active AND employee_id IS NOT NULL
  ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id serial PRIMARY KEY,
  name text NOT NULL,
  host text NOT NULL,
  port integer NOT NULL DEFAULT 5005,
  device_no integer NOT NULL DEFAULT 1, -- device ID set on the scanner
  enabled boolean NOT NULL DEFAULT true,
  sync_requested boolean NOT NULL DEFAULT false,
  last_count integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  last_ok_at timestamptz,
  last_full_at timestamptz,
  last_error text,
  UNIQUE (host, port)
);

-- Raw scans, never edited. scanned_at is the scanner's own Thai wall-clock time.
CREATE TABLE IF NOT EXISTS scans (
  device_id integer NOT NULL REFERENCES devices(id),
  employee_code text NOT NULL,
  scanned_at timestamp NOT NULL,
  raw text NOT NULL,
  PRIMARY KEY (device_id, employee_code, scanned_at)
);
CREATE INDEX IF NOT EXISTS scans_time ON scans (scanned_at);
CREATE INDEX IF NOT EXISTS scans_employee ON scans (employee_code, scanned_at);

CREATE TABLE IF NOT EXISTS holidays (date date PRIMARY KEY, name text NOT NULL);

-- Times can no longer be edited. Reports still read this, so any older entries keep counting.
CREATE TABLE IF NOT EXISTS adjustments (
  employee_id integer NOT NULL REFERENCES employees(id),
  work_date date NOT NULL,
  time_in time,
  time_out time,
  note text NOT NULL,
  updated_by integer NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, work_date)
);

CREATE TABLE IF NOT EXISTS audit (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  user_id integer REFERENCES users(id),
  action text NOT NULL,
  detail jsonb NOT NULL
);

-- One row per browser that turned notices on.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- What has already been announced, so nothing is sent twice.
CREATE TABLE IF NOT EXISTS notices (
  employee_id integer NOT NULL REFERENCES employees(id),
  kind text NOT NULL CHECK (kind IN ('scan', 'check', 'start', 'end')),
  key text NOT NULL, -- 'YYYY-MM-DD HH:mm' of a visit, the date that needs checking, or the date of a reminder
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, kind, key)
);
-- Databases made before the reminders existed allow only the first two kinds.
ALTER TABLE notices DROP CONSTRAINT IF EXISTS notices_kind_check;
ALTER TABLE notices ADD CONSTRAINT notices_kind_check CHECK (kind IN ('scan', 'check', 'start', 'end'));

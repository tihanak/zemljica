-- Jednostavna objava: račun samo s brojem mobitela (kod iz SMS-a), oglas odmah vidljiv,
-- a vlasništvo provjeravamo naknadno. Oznaku "provjereni vlasnik" daje listing.verified_at.

ALTER TABLE app_user ALTER COLUMN email DROP NOT NULL;
ALTER TABLE app_user ALTER COLUMN password_hash DROP NOT NULL;
-- potvrđen broj u obliku +385911234567; nikad se ne prikazuje u oglasu
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS phone text;
CREATE UNIQUE INDEX IF NOT EXISTS app_user_phone_idx ON app_user (phone);
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_login_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_login_check CHECK (phone IS NOT NULL OR (email IS NOT NULL AND password_hash IS NOT NULL));

-- Poslani kodovi. Čuva se samo sažetak; po ovoj se tablici broji i ograničenje slanja.
CREATE TABLE IF NOT EXISTS phone_code (
  id         bigserial PRIMARY KEY,
  phone      text NOT NULL,
  code_hash  text NOT NULL,
  ip         text NOT NULL,
  attempts   integer NOT NULL DEFAULT 0,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS phone_code_phone_idx ON phone_code (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS phone_code_created_idx ON phone_code (created_at);

-- ime kako piše u zemljišnoj knjizi: vide ga samo vlasnik i administrator
ALTER TABLE listing ADD COLUMN IF NOT EXISTS owner_full_name text;
-- mi smo usporedili ime s javnom zemljišnom knjigom i poklapa se (to još nije dokaz identiteta)
ALTER TABLE listing ADD COLUMN IF NOT EXISTS name_match_at timestamptz;
-- vlasnik je poslao osobnu, a oglas za to vrijeme ostaje vidljiv
ALTER TABLE listing ADD COLUMN IF NOT EXISTS id_sent_at timestamptz;

-- Prijava oglasa ("ovo je moja zemlja", lažan oglas). Može i bez računa.
CREATE TABLE IF NOT EXISTS listing_report (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  uuid NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  reporter_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
  reason      text NOT NULL CHECK (reason IN ('vlasnik', 'lazno', 'netocno')),
  note        text NOT NULL DEFAULT '',
  contact     text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  closed_at   timestamptz
);
CREATE INDEX IF NOT EXISTS listing_report_open_idx ON listing_report (listing_id) WHERE closed_at IS NULL;

-- pogled live_listing (l.*) treba ponovno stvoriti da uključi nove stupce
DROP VIEW IF EXISTS live_listing;
CREATE VIEW live_listing AS
SELECT l.*
FROM listing l
WHERE l.status = 'approved'
  AND l.confirmed_at > now() - make_interval(days => coalesce((SELECT value FROM app_setting WHERE key = 'confirm_days'), '30')::int)
  AND (
    coalesce((SELECT value FROM app_setting WHERE key = 'require_subscription'), 'false') <> 'true'
    OR EXISTS (
      SELECT 1 FROM subscription s
      WHERE s.listing_id = l.id AND s.status = 'active' AND s.current_period_end > now()
    )
  );

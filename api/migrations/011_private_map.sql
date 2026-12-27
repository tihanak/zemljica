-- Faza 5 Ivanove Zemljice: privatna karta kupca (oglasi s drugih stranica) i jednokratna poveznica za prodavatelja.
-- Prodavatelj bez računa vidi samo mjesto i približnu površinu, i jednom odgovara česticom i ulazom.
-- Ništa od toga nije javno: nema oznaka, podudaranja ni traženja vlasnika.
CREATE TABLE IF NOT EXISTS lead (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  url         text,
  title       text NOT NULL,
  place       text,
  pos         geometry(Point, 4326),
  area_m2     numeric(12,2),
  price_eur   numeric(12,2),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  token_hash  text UNIQUE,                  -- samo SHA-256 poveznice
  linked_at   timestamptz,
  expires_at  timestamptz,
  revoked_at  timestamptz,
  parcel_id   bigint REFERENCES parcel(id) ON DELETE SET NULL,
  entrance    geometry(Point, 4326),
  answered_at timestamptz,
  seen        boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS lead_user_idx ON lead (user_id, created_at DESC);

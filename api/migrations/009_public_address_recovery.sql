-- Faza 3 Ivanove Zemljice: javna imovina, adrese, kod za oporavak, sinkronizacija spremljenih.

-- Čestice koje Središnji registar državne imovine (SRDI) navodi, ili ih je operater ručno isključio.
-- Zapis ne dokazuje vlasništvo; nepostojanje zapisa ne dokazuje privatno vlasništvo.
CREATE TABLE IF NOT EXISTS public_parcel (
  parcel_id  bigint PRIMARY KEY REFERENCES parcel(id) ON DELETE CASCADE,
  source     text NOT NULL CHECK (source IN ('srdi', 'operator')),
  partial    boolean NOT NULL DEFAULT false,   -- SRDI navodi "DIO" čestice
  note       text,
  added_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public_asset_snapshot (
  id          serial PRIMARY KEY,
  as_of       date NOT NULL,
  queries     integer NOT NULL,
  matched     integer NOT NULL,
  unmatched   integer NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

-- Kućni brojevi iz DGU INSPIRE adresa (Registar prostornih jedinica).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE IF NOT EXISTS address (
  id      bigint PRIMARY KEY,                  -- INSPIRE Address id
  label   text NOT NULL,                       -- npr. "Ulica Pavleka Miškine 12, Varaždin"
  search  text NOT NULL,                       -- mala slova bez dijakritika
  town    text,
  geom    geometry(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS address_search_trgm ON address USING gin (search gin_trgm_ops);
CREATE INDEX IF NOT EXISTS address_geom_idx ON address USING gist (geom);

-- Jednokratni kod za oporavak (čuva se samo sažetak; promjena lozinke ga poništava).
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS recovery_hash text;
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS recovery_issued_at timestamptz;
-- Odjava sa svih uređaja nakon promjene lozinke ili oporavka.
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;

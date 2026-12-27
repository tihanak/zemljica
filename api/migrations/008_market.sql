-- Tržište prema Ivanovoj Zemljici: moje zemljište (javno, privatno ili samo potražnja),
-- razgovori i bez oglasa, ponude i protuponude, zahtjevi kupaca, privatni upiti,
-- blokiranje i prijave.

-- Moje zemljište: vlasnik sam označi česticu (bez dokaza vlasništva).
--   curious = samo gledam potražnju, private = primam privatne ponude, public = javno otvoren za prodaju
CREATE TABLE IF NOT EXISTS owner_land (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  parcel_id     bigint NOT NULL REFERENCES parcel(id) ON DELETE CASCADE,
  mode          text NOT NULL DEFAULT 'curious' CHECK (mode IN ('curious', 'private', 'public')),
  min_price_eur integer CHECK (min_price_eur IS NULL OR min_price_eur > 0), -- privatno, nikad se ne prikazuje
  exchange      boolean NOT NULL DEFAULT false,                             -- zanima me i zamjena
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, parcel_id)
);
CREATE INDEX IF NOT EXISTS owner_land_parcel_idx ON owner_land (parcel_id);

-- Razgovor može biti i o čestici bez oglasa (javna oznaka vlasnika ili prihvaćen privatni upit).
ALTER TABLE conversation ALTER COLUMN listing_id DROP NOT NULL;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS parcel_id bigint REFERENCES parcel(id) ON DELETE CASCADE;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES app_user(id) ON DELETE CASCADE;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS private boolean NOT NULL DEFAULT false;
ALTER TABLE conversation ADD COLUMN IF NOT EXISTS ended_at timestamptz;
ALTER TABLE conversation ADD CONSTRAINT conversation_subject CHECK (listing_id IS NOT NULL OR (parcel_id IS NOT NULL AND owner_id IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS conversation_parcel_uq ON conversation (parcel_id, owner_id, buyer_id) WHERE listing_id IS NULL;

-- Razgovor s razriješenim vlasnikom, naslovom i česticom (s oglasom ili bez njega).
CREATE OR REPLACE VIEW conversation_v AS
SELECT c.id, c.listing_id, c.buyer_id, c.created_at, c.private, c.ended_at,
       coalesce(l.owner_id, c.owner_id) AS owner_id,
       coalesce(l.title, 'k.č. ' || p.broj || ', K.O. ' || initcap(k.name)) AS title,
       l.price_eur, coalesce(l.land_type, 'livada') AS land_type,
       coalesce(c.parcel_id, (SELECT lp.parcel_id FROM listing_parcel lp JOIN parcel p2 ON p2.id = lp.parcel_id WHERE lp.listing_id = l.id ORDER BY p2.broj LIMIT 1)) AS parcel_id,
       coalesce(p.broj, (SELECT p2.broj FROM listing_parcel lp JOIN parcel p2 ON p2.id = lp.parcel_id WHERE lp.listing_id = l.id ORDER BY p2.broj LIMIT 1)) AS parcel_broj
FROM conversation c
LEFT JOIN listing l ON l.id = c.listing_id
LEFT JOIN parcel p ON p.id = c.parcel_id
LEFT JOIN cadastral_municipality k ON k.id = p.ko_id;

-- Neobvezujuće ponude u razgovoru. Nova ponuda bilo koje strane zamjenjuje otvorenu.
CREATE TABLE IF NOT EXISTS offer (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  sender_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  price_eur       integer NOT NULL CHECK (price_eur > 0),
  conditions      text NOT NULL DEFAULT '' CHECK (length(conditions) <= 1000),
  expires_at      timestamptz,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined', 'withdrawn', 'replaced', 'expired')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  responded_at    timestamptz
);
CREATE INDEX IF NOT EXISTS offer_conv_idx ON offer (conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS offer_one_open ON offer (conversation_id) WHERE status = 'open';

-- Zahtjev kupca: područje (nacrtano ili k.o.), veličina, budžet, vrsta. Bez automatskog isteka.
CREATE TABLE IF NOT EXISTS buyer_request (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  name             text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  area             geometry(Polygon, 4326),
  ko_id            integer REFERENCES cadastral_municipality(id) ON DELETE SET NULL,
  min_area_m2      integer,
  max_area_m2      integer,
  budget_eur       integer CHECK (budget_eur IS NULL OR budget_eur > 0),
  land_type        text,
  note             text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  include_private  boolean NOT NULL DEFAULT true,  -- traži i privatne prilike (vlasnici bez javnog oglasa)
  share_demand     boolean NOT NULL DEFAULT true,  -- pribroji me anonimnoj potražnji
  paused           boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (area IS NOT NULL OR ko_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS buyer_request_area_idx ON buyer_request USING gist (area);

-- Privatni upit kupca vlasniku koji prima privatne ponude. Vlasnik ga prihvaća ili odbija.
CREATE TABLE IF NOT EXISTS private_inquiry (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id      uuid NOT NULL REFERENCES buyer_request(id) ON DELETE CASCADE,
  owner_land_id   uuid NOT NULL REFERENCES owner_land(id) ON DELETE CASCADE,
  note            text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  budget_from     integer,
  budget_to       integer,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  conversation_id uuid REFERENCES conversation(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, owner_land_id)
);

-- Blokiranje i prijave moderatorima.
CREATE TABLE IF NOT EXISTS user_block (
  user_id    uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS report (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  reported_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversation(id) ON DELETE SET NULL,
  reason          text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  evidence        jsonb NOT NULL DEFAULT '{}', -- do 50 poruka i 30 ponuda u trenutku prijave
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz
);

-- Zemljica: početna shema
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Katastar (DGU). Samo javni podaci o česticama: broj, površina, način uporabe.
-- Podaci o posjednicima se NE preuzimaju (GDPR).
-- ---------------------------------------------------------------------------
CREATE TABLE cadastral_municipality (
  id           integer PRIMARY KEY,            -- matični broj k.o. (npr. 331325)
  name         text NOT NULL,                  -- naziv k.o. (npr. VARAŽDIN)
  extent       geometry(Polygon, 4326),        -- obuhvat čestica
  data_updated timestamptz,                    -- datum podataka iz DGU ATOM feeda
  imported_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE parcel (
  id         bigint PRIMARY KEY,               -- CESTICA_ID iz DGU-a
  ko_id      integer NOT NULL REFERENCES cadastral_municipality(id) ON DELETE CASCADE,
  broj       text NOT NULL,                    -- broj katastarske čestice (k.č.), npr. 769/1
  area_m2    numeric(12,2) NOT NULL,           -- grafička površina
  land_use   jsonb NOT NULL DEFAULT '[]',      -- [{ "name": "ORANICA", "area_m2": 812 }]
  geom       geometry(MultiPolygon, 4326) NOT NULL,
  UNIQUE (ko_id, broj)
);
CREATE INDEX parcel_geom_idx ON parcel USING gist (geom);
CREATE INDEX parcel_broj_idx ON parcel (ko_id, broj text_pattern_ops);

CREATE TABLE building (
  id        bigint PRIMARY KEY,                -- ZGRADA_ID
  ko_id     integer NOT NULL REFERENCES cadastral_municipality(id) ON DELETE CASCADE,
  use_name  text,                              -- KUĆA, GOSPODARSKA ZGRADA ...
  geom      geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX building_geom_idx ON building USING gist (geom);

-- ---------------------------------------------------------------------------
-- Korisnici, oglasi, provjera vlasništva, pretplata, poruke
-- ---------------------------------------------------------------------------
CREATE TABLE app_user (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name  text NOT NULL,                 -- javno se prikazuje samo ime + inicijal
  role          text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- status: draft -> pending_review -> approved | rejected ; approved -> paused | sold
-- Oglas je JAVNO vidljiv samo kad je approved I ima aktivnu pretplatu.
CREATE TABLE listing (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('zemljiste', 'kuca')),
  title         text NOT NULL,
  description   text NOT NULL DEFAULT '',
  price_eur     integer NOT NULL CHECK (price_eur > 0),
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected', 'paused', 'sold')),
  review_note   text,
  verified_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_owner_idx ON listing (owner_id);

CREATE TABLE listing_parcel (
  listing_id uuid NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  parcel_id  bigint NOT NULL REFERENCES parcel(id) ON DELETE RESTRICT,
  PRIMARY KEY (listing_id, parcel_id)
);
CREATE INDEX listing_parcel_parcel_idx ON listing_parcel (parcel_id);

-- Dokumenti za provjeru (osobna iskaznica, ZK izvadak). Čuvaju se izvan javnog weba.
CREATE TABLE verification_document (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  uuid NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  doc_type    text NOT NULL CHECK (doc_type IN ('osobna', 'zk_izvadak', 'punomoc')),
  file_name   text NOT NULL,
  stored_path text NOT NULL,
  mime_type   text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscription (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id         uuid NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  provider           text NOT NULL,           -- 'stub' sada, 'stripe' kasnije
  provider_ref       text,
  amount_eur         numeric(8,2) NOT NULL,
  status             text NOT NULL CHECK (status IN ('active', 'canceled')),
  current_period_end timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subscription_listing_idx ON subscription (listing_id);

CREATE TABLE conversation (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  buyer_id   uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, buyer_id)
);

CREATE TABLE message (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  sender_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  body            text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  read_at         timestamptz
);
CREATE INDEX message_conv_idx ON message (conversation_id, created_at);

CREATE TABLE favorite (
  user_id    uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  parcel_id  bigint NOT NULL REFERENCES parcel(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, parcel_id)
);

-- Javno vidljivi oglasi: odobreni i s plaćenom pretplatom.
CREATE VIEW live_listing AS
SELECT l.*
FROM listing l
WHERE l.status = 'approved'
  AND EXISTS (
    SELECT 1 FROM subscription s
    WHERE s.listing_id = l.id AND s.status = 'active' AND s.current_period_end > now()
  );

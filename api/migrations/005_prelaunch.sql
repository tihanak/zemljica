-- Funkcionalnosti prije lansiranja (usporedba funkcionalnosti, 13.12.2026.)

-- 2. Potvrda aktivnosti svakih 30 dana: oglas koji vlasnik ne potvrdi skriva se s karte.
ALTER TABLE listing ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
UPDATE listing SET confirmed_at = coalesce(verified_at, now()) WHERE confirmed_at IS NULL AND status = 'approved';
INSERT INTO app_setting (key, value) VALUES ('confirm_days', '30') ON CONFLICT (key) DO NOTHING;

-- 2. Povijest cijene: svaka promjena ostaje zapisana i ne može se brisati iz aplikacije.
CREATE TABLE IF NOT EXISTS listing_price (
  id          bigserial PRIMARY KEY,
  listing_id  uuid NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  price_eur   integer NOT NULL,
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS listing_price_listing_idx ON listing_price (listing_id, changed_at);
INSERT INTO listing_price (listing_id, price_eur, changed_at)
  SELECT id, price_eur, created_at FROM listing l WHERE NOT EXISTS (SELECT 1 FROM listing_price p WHERE p.listing_id = l.id);

-- 6. "Zainteresiran sam" za česticu koja nije na prodaju.
CREATE TABLE IF NOT EXISTS parcel_interest (
  parcel_id   bigint NOT NULL REFERENCES parcel(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parcel_id, user_id)
);

-- 4. Spremljena pretraga (nacrtano područje + filteri) s obavijestima.
CREATE TABLE IF NOT EXISTS saved_search (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  name        text NOT NULL,
  area        geometry(Polygon, 4326),
  kind        text CHECK (kind IN ('zemljiste', 'kuca')),
  land_use    text,
  max_price   integer,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_search_user_idx ON saved_search (user_id);
CREATE INDEX IF NOT EXISTS saved_search_area_idx ON saved_search USING gist (area);

-- 4, 5, 6. Obavijesti u aplikaciji (e-mail/push kasnije čitaju isti zapis).
CREATE TABLE IF NOT EXISTS notification (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  title       text NOT NULL,
  listing_id  uuid REFERENCES listing(id) ON DELETE CASCADE,
  parcel_id   bigint,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notification_user_idx ON notification (user_id, created_at DESC);

-- Javno: odobren, potvrđen u zadnjih N dana i (ako je uključeno) s pretplatom.
CREATE OR REPLACE VIEW live_listing AS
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

-- Cijela Hrvatska: broj čestica po k.o. računa se pri uvozu, ne pri svakom zahtjevu.
ALTER TABLE cadastral_municipality ADD COLUMN IF NOT EXISTS parcel_count integer;
UPDATE cadastral_municipality k SET parcel_count = (SELECT count(*) FROM parcel p WHERE p.ko_id = k.id) WHERE parcel_count IS NULL;

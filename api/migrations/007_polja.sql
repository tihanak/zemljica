-- Dizajn "Polja": boja govori kakva je zemlja, a vlasnik opisuje svaku stranu međe.

-- Vrsta zemlje iz načina uporabe u katastru. Vlasnik je pri objavi može promijeniti
-- (katastar često kasni za stvarnim stanjem, a maslinik se vodi kao voćnjak).
CREATE OR REPLACE FUNCTION land_type_for(kind text, use_name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN kind = 'kuca' THEN 'kuca'
    WHEN use_name LIKE 'MASLIN%' THEN 'maslinik'
    WHEN use_name LIKE 'VOĆNJAK%' THEN 'vocnjak'
    WHEN use_name LIKE 'VINOGRAD%' THEN 'vinograd'
    WHEN use_name LIKE 'ORANICA%' OR use_name LIKE 'VRT%' THEN 'oranica'
    WHEN use_name LIKE 'ŠUMA%' THEN 'suma'
    ELSE 'livada'
  END
$$;

-- Maslinik i voćnjak dijele boju i pločicu na karti, pa se i spremljena pretraga odnosi na oboje.
CREATE OR REPLACE FUNCTION land_group(land_type text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE land_type WHEN 'vocnjak' THEN 'maslinik' ELSE land_type END
$$;

ALTER TABLE listing ADD COLUMN IF NOT EXISTS land_type text NOT NULL DEFAULT 'livada'
  CHECK (land_type IN ('maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma', 'kuca'));
UPDATE listing l SET land_type = land_type_for(l.kind, (
  SELECT p.land_use->0->>'name' FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id
  WHERE lp.listing_id = l.id ORDER BY p.area_m2 DESC LIMIT 1));

-- "Obiđi među": [{ "dir": 0-7 (0 = sjever, u smjeru kazaljke), "text": "Ovuda se dolazi..." }]
ALTER TABLE listing ADD COLUMN IF NOT EXISTS sides jsonb NOT NULL DEFAULT '[]';

-- Spremljena pretraga po vrsti zemlje s karte
ALTER TABLE saved_search ADD COLUMN IF NOT EXISTS land_type text
  CHECK (land_type IN ('maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma', 'kuca'));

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

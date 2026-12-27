-- Nekretnine uz zemljišta: stanovi, poslovni prostori, vikendice, stare kuće, imanja, hale,
-- turistički objekti, zgrade i garaže. Dijelovi zgrade (stan, poslovni prostor, garaža) su
-- posebni dijelovi nekretnine, pa ih na istoj čestici može biti više, svaki sa svojim oglasom.

CREATE OR REPLACE FUNCTION is_land(land_type text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT land_type IN ('maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma')
$$;
-- Dio zgrade: oglas ne zauzima cijelu česticu.
CREATE OR REPLACE FUNCTION is_unit(land_type text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT land_type IN ('stan', 'poslovni', 'garaza')
$$;

ALTER TABLE listing DROP CONSTRAINT IF EXISTS listing_land_type_check;
ALTER TABLE listing ADD CONSTRAINT listing_land_type_check CHECK (land_type IN (
  'maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma',
  'kuca', 'stan', 'vikendica', 'stara', 'imanje', 'poslovni', 'hala', 'turizam', 'zgrada', 'garaza'));
ALTER TABLE saved_search DROP CONSTRAINT IF EXISTS saved_search_land_type_check;
ALTER TABLE saved_search ADD CONSTRAINT saved_search_land_type_check CHECK (land_type IN (
  'maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma',
  'kuca', 'stan', 'vikendica', 'stara', 'imanje', 'poslovni', 'hala', 'turizam', 'zgrada', 'garaza'));

-- kind: zemljiste | kuca | nekretnina (sve ostale vrste s objektom)
ALTER TABLE listing DROP CONSTRAINT IF EXISTS listing_kind_check;
ALTER TABLE listing ADD CONSTRAINT listing_kind_check CHECK (kind IN ('zemljiste', 'kuca', 'nekretnina'));
ALTER TABLE saved_search DROP CONSTRAINT IF EXISTS saved_search_kind_check;
ALTER TABLE saved_search ADD CONSTRAINT saved_search_kind_check CHECK (kind IN ('zemljiste', 'kuca', 'nekretnina'));

-- Podaci o nekretnini (površina, sobe, kat, energetski razred ...). Popis polja: api/src/lib/land.ts.
ALTER TABLE listing ADD COLUMN IF NOT EXISTS property jsonb NOT NULL DEFAULT '{}';
-- Oznaka dijela zgrade ("stan 12", "E-5"): vide je vlasnik i administrator, ne kupci.
ALTER TABLE listing ADD COLUMN IF NOT EXISTS unit_label text;
ALTER TABLE listing DROP CONSTRAINT IF EXISTS listing_unit_label_check;
ALTER TABLE listing ADD CONSTRAINT listing_unit_label_check CHECK (NOT is_unit(land_type) OR length(trim(coalesce(unit_label, ''))) > 0);

-- Odgovara li vrsta oglasa traženoj vrsti. Pločice "Kuće" i "Poslovno" na karti obuhvaćaju
-- srodne vrste, a maslinik i voćnjak dijele pločicu.
CREATE OR REPLACE FUNCTION land_matches(wanted text, actual text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT wanted = actual
    OR land_group(wanted) = land_group(actual)
    OR (wanted = 'kuca' AND actual IN ('vikendica', 'stara', 'imanje'))
    OR (wanted = 'poslovni' AND actual IN ('hala', 'turizam', 'zgrada'))
$$;

-- Površina koju kupac uspoređuje: kod dijela zgrade stambena ili korisna, inače čestica.
CREATE OR REPLACE FUNCTION listing_area(land_type text, property jsonb, parcel_m2 numeric) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN is_unit(land_type) THEN (property->>'living_m2')::numeric ELSE parcel_m2 END
$$;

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

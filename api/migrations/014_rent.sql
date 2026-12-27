-- Najam i zakup uz prodaju. Cijena najma je mjesečna za nekretnine, a godišnja za zemljišta (zakup);
-- razdoblje slijedi iz vrste, pa se ne sprema (rentPeriod u api/src/lib/land.ts).

ALTER TABLE listing ADD COLUMN IF NOT EXISTS deal text NOT NULL DEFAULT 'prodaja';
ALTER TABLE listing DROP CONSTRAINT IF EXISTS listing_deal_check;
ALTER TABLE listing ADD CONSTRAINT listing_deal_check CHECK (deal IN ('prodaja', 'najam'));
-- Uvjeti najma: polog, od kada je slobodno, najkraće trajanje. Popis polja: Rent u api/src/lib/land.ts.
ALTER TABLE listing ADD COLUMN IF NOT EXISTS rent jsonb NOT NULL DEFAULT '{}';

ALTER TABLE saved_search ADD COLUMN IF NOT EXISTS deal text NOT NULL DEFAULT 'prodaja';
ALTER TABLE saved_search DROP CONSTRAINT IF EXISTS saved_search_deal_check;
ALTER TABLE saved_search ADD CONSTRAINT saved_search_deal_check CHECK (deal IN ('prodaja', 'najam'));

-- razgovor zna je li riječ o prodaji ili najmu, da se cijena i ponude ispravno ispišu
CREATE OR REPLACE VIEW conversation_v AS
SELECT c.id, c.listing_id, c.buyer_id, c.created_at, c.private, c.ended_at,
       coalesce(l.owner_id, c.owner_id) AS owner_id,
       coalesce(l.title, 'k.č. ' || p.broj || ', K.O. ' || initcap(k.name)) AS title,
       l.price_eur, coalesce(l.land_type, 'livada') AS land_type,
       coalesce(c.parcel_id, (SELECT lp.parcel_id FROM listing_parcel lp JOIN parcel p2 ON p2.id = lp.parcel_id WHERE lp.listing_id = l.id ORDER BY p2.broj LIMIT 1)) AS parcel_id,
       coalesce(p.broj, (SELECT p2.broj FROM listing_parcel lp JOIN parcel p2 ON p2.id = lp.parcel_id WHERE lp.listing_id = l.id ORDER BY p2.broj LIMIT 1)) AS parcel_broj,
       coalesce(l.deal, 'prodaja') AS deal
FROM conversation c
LEFT JOIN listing l ON l.id = c.listing_id
LEFT JOIN parcel p ON p.id = c.parcel_id
LEFT JOIN cadastral_municipality k ON k.id = p.ko_id;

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

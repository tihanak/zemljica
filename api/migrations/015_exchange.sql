-- Zamjena uz prodaju: vlasnik i dalje traži cijenu, ali prihvaća i nekretninu u zamjenu.
-- exchange_note je njegova rečenica o tome što bi prihvatio.

ALTER TABLE listing ADD COLUMN IF NOT EXISTS exchange boolean NOT NULL DEFAULT false;
ALTER TABLE listing ADD COLUMN IF NOT EXISTS exchange_note text;
ALTER TABLE listing DROP CONSTRAINT IF EXISTS listing_exchange_sale_check;
ALTER TABLE listing ADD CONSTRAINT listing_exchange_sale_check CHECK (NOT exchange OR deal = 'prodaja');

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

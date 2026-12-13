-- Zemljica 2: priča zemljice (vremenska crta) i "Dan na zemljici" (kako sunce ide po čestici)
ALTER TABLE listing ADD COLUMN IF NOT EXISTS story jsonb NOT NULL DEFAULT '[]';
ALTER TABLE listing ADD COLUMN IF NOT EXISTS day jsonb;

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

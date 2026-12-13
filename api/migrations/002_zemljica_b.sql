-- Dizajn "Zemljica · spojeno": vlasnikova rečenica, fotografija u obliku čestice, bilješke rukom.
ALTER TABLE listing ADD COLUMN owner_quote text CHECK (length(owner_quote) <= 200);
ALTER TABLE listing ADD COLUMN photo_path text;
ALTER TABLE listing ADD COLUMN photo_mime text;
-- Bilješke vlasnika nacrtane po obliku čestice, u koordinatama 0..1000 okvira oblika:
-- [{ "t": "line", "pts": [[x,y],...] } | { "t": "text", "x": 0, "y": 0, "s": "smokva, 60 god." }]
ALTER TABLE listing ADD COLUMN notes jsonb NOT NULL DEFAULT '[]';

-- Postavke aplikacije koje čita i baza (npr. pogled live_listing).
CREATE TABLE app_setting (
  key   text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO app_setting (key, value) VALUES ('require_subscription', 'false');

-- Oglas je javan kad je odobren; pretplata se traži samo ako je uključena.
CREATE OR REPLACE VIEW live_listing AS
SELECT l.*
FROM listing l
WHERE l.status = 'approved'
  AND (
    coalesce((SELECT value FROM app_setting WHERE key = 'require_subscription'), 'false') <> 'true'
    OR EXISTS (
      SELECT 1 FROM subscription s
      WHERE s.listing_id = l.id AND s.status = 'active' AND s.current_period_end > now()
    )
  );

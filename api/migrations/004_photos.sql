-- Više fotografija po oglasu (galerija). Prijašnja jedna fotografija postaje prva u galeriji.
CREATE TABLE IF NOT EXISTS listing_photo (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  uuid NOT NULL REFERENCES listing(id) ON DELETE CASCADE,
  path        text NOT NULL,
  mime        text NOT NULL,
  pos         integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS listing_photo_listing_idx ON listing_photo (listing_id, pos, created_at);
INSERT INTO listing_photo (listing_id, path, mime)
  SELECT id, photo_path, photo_mime FROM listing
  WHERE photo_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM listing_photo p WHERE p.listing_id = listing.id);

-- Faza 4 Ivanove Zemljice: nagib i ekspozicija, sadržaji i ceste iz OpenStreetMapa.

-- Nagib (%), strana prema kojoj se teren spušta (0 = sjever) i visina, iz otvorenih visinskih pločica.
CREATE TABLE IF NOT EXISTS parcel_terrain (
  parcel_id   bigint PRIMARY KEY REFERENCES parcel(id) ON DELETE CASCADE,
  slope_pct   real NOT NULL,
  aspect_deg  smallint,
  elev_min    smallint NOT NULL,
  elev_max    smallint NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS parcel_terrain_slope_idx ON parcel_terrain (slope_pct);

-- Sadržaji (OSM): škola, vrtić, trgovina, ljekarna, bolnica, čvor autoceste.
CREATE TABLE IF NOT EXISTS poi (
  id    text PRIMARY KEY,                       -- npr. n123 ili w456 (OSM)
  kind  text NOT NULL CHECK (kind IN ('school', 'kindergarten', 'shop', 'pharmacy', 'hospital', 'junction')),
  name  text,
  geom  geometry(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS poi_geom_idx ON poi USING gist (geom);
CREATE INDEX IF NOT EXISTS poi_kind_idx ON poi (kind);

-- Cestovna mreža za vrijeme vožnje (bez prometa i zabrana skretanja, kao kod Ivana).
CREATE TABLE IF NOT EXISTS road_node (
  id    bigint PRIMARY KEY,
  geom  geometry(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS road_node_geom_idx ON road_node USING gist (geom);
CREATE TABLE IF NOT EXISTS road_edge (
  source  bigint NOT NULL,
  target  bigint NOT NULL,
  seconds real NOT NULL,
  oneway  boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS road_edge_source_idx ON road_edge (source);
CREATE INDEX IF NOT EXISTS road_edge_target_idx ON road_edge (target);

CREATE TABLE IF NOT EXISTS osm_snapshot (
  id          serial PRIMARY KEY,
  as_of       date NOT NULL,
  pois        integer NOT NULL,
  edges       integer NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

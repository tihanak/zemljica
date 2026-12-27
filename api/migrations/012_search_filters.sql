-- Ivanovi filtri pretrage: udaljenost od mora (Natural Earth obala, puni se iz api/data/coast-hr.json pri prvoj pretrazi).
CREATE TABLE IF NOT EXISTS coastline (
  id   serial PRIMARY KEY,
  geom geometry(LineString, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS coastline_geom_idx ON coastline USING gist (geom);

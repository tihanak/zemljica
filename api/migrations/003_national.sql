-- Uvoz cijele Hrvatske (~3.500 k.o.): brisanje zgrada po k.o. treba indeks.
CREATE INDEX IF NOT EXISTS building_ko_idx ON building (ko_id);

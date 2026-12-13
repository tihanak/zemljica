import AdmZip from 'adm-zip';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { parseFeatures } from './gml.js';
import { tx } from '../db.js';

export const ATOM_FEED = 'https://oss.uredjenazemlja.hr/oss/public/atom/atom_feed.xml';
export const koZipUrl = (koId: number) => `https://oss.uredjenazemlja.hr/oss/public/atom/ko-${koId}.zip`;

/** Pilot: odabrane katastarske općine u Varaždinskoj županiji (matični broj k.o.). */
export const PRESETS: Record<string, { id: number; name: string }[]> = {
  varazdinska: [
    { id: 331325, name: 'VARAŽDIN' },
    { id: 336645, name: 'BIŠKUPEC' },
    { id: 331112, name: 'JALKOVEC' },
    { id: 318680, name: 'VARAŽDINSKE TOPLICE' },
  ],
};

export interface FeedEntry { id: number; name: string; updated: string }

/** Sve katastarske općine iz DGU ATOM feeda (~3.500 za cijelu Hrvatsku). */
export async function fetchFeed(): Promise<FeedEntry[]> {
  const res = await fetch(ATOM_FEED);
  if (!res.ok) throw new Error(`ATOM feed: HTTP ${res.status}`);
  const xml = await res.text();
  const out: FeedEntry[] = [];
  for (const e of xml.split('<entry>').slice(1)) {
    const id = e.match(/ko-(\d+)\.zip<\/id>/)?.[1];
    if (!id) continue;
    out.push({ id: Number(id), name: e.match(/<title>(?:Cadastral municipality )?([^<]*)<\/title>/)?.[1]?.trim() ?? '', updated: e.match(/<updated>([^<]+)<\/updated>/)?.[1] ?? '' });
  }
  return out;
}

export async function fetchFeedDates(): Promise<Map<number, string>> {
  return new Map((await fetchFeed()).map((e) => [e.id, e.updated]));
}

export async function downloadKo(koId: number, cacheDir: string): Promise<string> {
  await mkdir(cacheDir, { recursive: true });
  const file = path.join(cacheDir, `ko-${koId}.zip`);
  try {
    const s = await stat(file);
    if (Date.now() - s.mtimeMs < 24 * 3600 * 1000) return file; // predmemorija 24 h
  } catch { /* nema u predmemoriji */ }
  // DGU poslužitelj povremeno vrati grešku: do 4 pokušaja s rastućom pauzom
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(koZipUrl(koId));
      if (!res.ok) throw new Error(`k.o. ${koId}: HTTP ${res.status}`);
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
      return file;
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt ** 2));
    }
  }
}

function entryText(zip: AdmZip, name: string): string {
  const e = zip.getEntries().find((x) => x.entryName.endsWith(name));
  if (!e) throw new Error(`U paketu nema ${name}`);
  return e.getData().toString('utf8');
}

const BATCH = 1000;
const GEOM = (p: string) => `ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Transform(ST_GeomFromText(${p}, 3765), 4326)), 3))`;

export interface ImportResult { koId: number; name: string; parcels: number; buildings: number; landUseParts: number; keptReferenced: number }

/** Uvozi jedan ko-XXXXXX.zip u bazu. Ponovni uvoz osvježava podatke (upsert). */
export async function importKoZip(zipPath: string, dataUpdated?: string, opts: { analyze?: boolean } = {}): Promise<ImportResult> {
  const zip = new AdmZip(await readFile(zipPath));
  const ko = parseFeatures(entryText(zip, 'katastarske_opcine.gml'))[0];
  const koId = Number(ko.props.MATICNI_BROJ);
  const koName = ko.props.NAZIV;
  const parcels = parseFeatures(entryText(zip, 'katastarske_cestice.gml')).filter((f) => f.wkt);
  const uses = parseFeatures(entryText(zip, 'nacini_uporabe_zemljista.gml')).filter((f) => f.wkt);
  const buildings = parseFeatures(entryText(zip, 'nacini_uporabe_zgrada.gml')).filter((f) => f.wkt);

  return tx(async (c: pg.PoolClient) => {
    await c.query(
      `INSERT INTO cadastral_municipality (id, name, data_updated) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, data_updated = coalesce(EXCLUDED.data_updated, cadastral_municipality.data_updated), imported_at = now()`,
      [koId, koName, dataUpdated ?? null],
    );

    await c.query('CREATE TEMP TABLE tmp_parcel (id bigint, broj text, area numeric, wkt text) ON COMMIT DROP');
    for (let i = 0; i < parcels.length; i += BATCH) {
      const b = parcels.slice(i, i + BATCH);
      await c.query(
        'INSERT INTO tmp_parcel SELECT * FROM unnest($1::bigint[], $2::text[], $3::numeric[], $4::text[])',
        [b.map((f) => f.props.CESTICA_ID), b.map((f) => f.props.BROJ_CESTICE), b.map((f) => f.props.POVRSINA_GRAFICKA || '0'), b.map((f) => f.wkt)],
      );
    }
    await c.query(
      `INSERT INTO parcel (id, ko_id, broj, area_m2, geom)
       SELECT DISTINCT ON (broj) id, $1, broj, area, ${GEOM('wkt')} FROM tmp_parcel ORDER BY broj, id
       ON CONFLICT (id) DO UPDATE SET broj = EXCLUDED.broj, area_m2 = EXCLUDED.area_m2, geom = EXCLUDED.geom`,
      [koId],
    );
    // Čestice koje više ne postoje u katastru brišemo, osim ako su dio oglasa (te ostaju i bilježe se).
    const removed = await c.query(
      `DELETE FROM parcel p WHERE p.ko_id = $1
         AND NOT EXISTS (SELECT 1 FROM tmp_parcel t WHERE t.id = p.id)
         AND NOT EXISTS (SELECT 1 FROM listing_parcel lp WHERE lp.parcel_id = p.id)`,
      [koId],
    );
    const kept = await c.query(
      `SELECT count(*)::int AS n FROM parcel p WHERE p.ko_id = $1 AND NOT EXISTS (SELECT 1 FROM tmp_parcel t WHERE t.id = p.id)`,
      [koId],
    );
    void removed;
    // statistika za planer; kod uvoza cijele zemlje radi se povremeno, ne nakon svake k.o.
    if (opts.analyze !== false) await c.query('ANALYZE parcel');

    // Načini uporabe zemljišta -> agregat po čestici (ORANICA 812 m², DVORIŠTE 140 m² ...)
    await c.query('CREATE TEMP TABLE tmp_use (name text, wkt text) ON COMMIT DROP');
    for (let i = 0; i < uses.length; i += BATCH) {
      const b = uses.slice(i, i + BATCH);
      await c.query('INSERT INTO tmp_use SELECT * FROM unnest($1::text[], $2::text[])', [b.map((f) => f.props.NACINA_UPORABE_ZEMLJISTA), b.map((f) => f.wkt)]);
    }
    await c.query(`ALTER TABLE tmp_use ADD COLUMN geom geometry; UPDATE tmp_use SET geom = ${GEOM('wkt')}; CREATE INDEX ON tmp_use USING gist (geom); ANALYZE tmp_use;`);
    await c.query(
      `UPDATE parcel p SET land_use = coalesce(agg.uses, '[]'::jsonb)
       FROM (
         SELECT p2.id,
                jsonb_agg(jsonb_build_object('name', u.name, 'area_m2', round(u.area)) ORDER BY u.area DESC) AS uses
         FROM parcel p2
         JOIN LATERAL (
           SELECT t.name, sum(ST_Area(t.geom::geography)) AS area
           FROM tmp_use t
           WHERE t.geom && p2.geom AND ST_Intersects(ST_PointOnSurface(t.geom), p2.geom)
           GROUP BY t.name
         ) u ON true
         WHERE p2.ko_id = $1
         GROUP BY p2.id
       ) agg
       WHERE p.id = agg.id`,
      [koId],
    );

    // Zgrade (za prikaz na karti)
    await c.query('DELETE FROM building WHERE ko_id = $1', [koId]);
    for (let i = 0; i < buildings.length; i += BATCH) {
      const b = buildings.slice(i, i + BATCH);
      await c.query(
        `INSERT INTO building (id, ko_id, use_name, geom)
         SELECT id, $1, name, ${GEOM('wkt')} FROM unnest($2::bigint[], $3::text[], $4::text[]) AS t(id, name, wkt)
         ON CONFLICT (id) DO NOTHING`,
        [koId, b.map((f) => f.props.ZGRADA_ID), b.map((f) => f.props.NACIN_UPORABE_ZGRADE), b.map((f) => f.wkt)],
      );
    }

    await c.query(`UPDATE cadastral_municipality SET extent = (SELECT ST_Envelope(ST_Extent(geom)::geometry) FROM parcel WHERE ko_id = $1) WHERE id = $1`, [koId]);
    // broj čestica (stupac iz migracije 005; stariji uvozi ga nemaju)
    await c.query(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'cadastral_municipality' AND column_name = 'parcel_count')
                   THEN UPDATE cadastral_municipality SET parcel_count = (SELECT count(*) FROM parcel WHERE ko_id = ${koId}) WHERE id = ${koId}; END IF; END $$`);

    return { koId, name: koName, parcels: parcels.length, buildings: buildings.length, landUseParts: uses.length, keptReferenced: kept.rows[0].n };
  });
}

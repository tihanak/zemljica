/**
 * Istraživanje karte (prema Ivanovoj Zemljici): pretraga u krugu, susjedne čestice,
 * spajanje susjednih čestica, usporedive cijene i izvoz spremljenog u GeoJSON.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from '../db.js';
import { Deal } from '../lib/land.js';
import { badRequest, notFound } from '../lib/errors.js';

/** Zajednički rub kraći od ovoga (u metrima) ne čini čestice susjednima; jedna točka nije dovoljna. */
export const MIN_SHARED_M = 0.2;
/** Najviše čestica u jednom odabiru susjednih. */
export const MAX_GROUP = 20;
/** Usporedive cijene: polumjer, raspon površine i najmanji broj drugih oglasa. */
export const COMPARABLE = { radiusM: 10_000, minRatio: 0.5, maxRatio: 2, minCount: 3 };

/** Duljina zajedničkog ruba dviju čestica u metrima (HTRS96/TM). */
const SHARED_SQL = (a: string, b: string) =>
  `ST_Length(ST_Transform(ST_CollectionExtract(ST_Intersection(ST_Boundary(${a}.geom), ST_Boundary(${b}.geom)), 2), 3765))`;

/** Središte i površina svakog javnog oglasa (sve njegove čestice zajedno). */
const LIVE_CENTRES = `
  SELECT l.id, l.title, l.kind, l.land_type, l.deal, l.price_eur, l.owner_id,
         listing_area(l.land_type, l.property, sum(p.area_m2)) AS area_m2, min(p.id) AS parcel_id,
         -- zemljišta se uspoređuju po načinu uporabe iz katastra, a nekretnine po svojoj vrsti
         -- (najam kuće je mjesečan, a zakup zemljišta godišnji, pa se kod najma kuća ne uspoređuje sa zemljištem)
         CASE WHEN is_land(l.land_type) OR (l.land_type = 'kuca' AND l.deal = 'prodaja') THEN (array_agg(p.land_use->0->>'name' ORDER BY p.area_m2 DESC))[1] ELSE l.land_type END AS use,
         ST_Centroid(ST_Collect(p.geom)) AS centre
  FROM live_listing l
  JOIN listing_parcel lp ON lp.listing_id = l.id
  JOIN parcel p ON p.id = lp.parcel_id
  GROUP BY l.id, l.title, l.kind, l.land_type, l.deal, l.price_eur, l.owner_id, l.property`;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Jesu li sve čestice povezane zajedničkim rubovima (bez skokova preko jedne točke). */
export function connected(ids: number[], edges: [number, number][]) {
  if (ids.length <= 1) return true;
  const next = new Map(ids.map((id) => [id, [] as number[]]));
  for (const [a, b] of edges) { next.get(a)?.push(b); next.get(b)?.push(a); }
  const seen = new Set([ids[0]]), todo = [ids[0]];
  while (todo.length) for (const n of next.get(todo.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  return seen.size === ids.length;
}

export async function exploreRoutes(app: FastifyInstance) {
  /** Oglasi čije je središte u krugu oko točke (udaljenost u metrima), najbliži prvi. */
  app.get('/api/listings/radius', async (req) => {
    const { lng, lat, r, deal, offset, limit } = z.object({
      lng: z.coerce.number().min(-180).max(180), lat: z.coerce.number().min(-90).max(90),
      r: z.coerce.number().min(10).max(50_000), deal: Deal.default('prodaja'),
      offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(100).default(30),
    }).parse(req.query);
    const rows = await q<any>(
      `WITH c AS (${LIVE_CENTRES}), pt AS (SELECT ST_SetSRID(ST_Point($1, $2), 4326)::geography AS g)
       SELECT c.id, c.title, c.kind, c.land_type, c.deal, c.price_eur, c.area_m2, c.parcel_id, c.use,
              ST_X(c.centre) AS lng, ST_Y(c.centre) AS lat,
              round(ST_Distance(c.centre::geography, pt.g))::int AS dist_m,
              count(*) OVER ()::int AS total
       FROM c, pt WHERE ST_DWithin(c.centre::geography, pt.g, $3) AND c.deal = $6
       ORDER BY dist_m, c.id OFFSET $4 LIMIT $5`,
      [lng, lat, r, offset, limit, deal],
    );
    const total = rows[0]?.total ?? (offset ? (await one<{ n: number }>(
      `WITH c AS (${LIVE_CENTRES}) SELECT count(*)::int AS n FROM c WHERE ST_DWithin(c.centre::geography, ST_SetSRID(ST_Point($1, $2), 4326)::geography, $3) AND c.deal = $4`, [lng, lat, r, deal]))?.n ?? 0 : 0);
    return { total, items: rows.map(({ total: _t, ...x }) => x) };
  });

  /** Čestice koje s ovom dijele rub dulji od 20 cm. */
  app.get('/api/parcels/:id/adjacent', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    if (!(await one('SELECT 1 FROM parcel WHERE id = $1', [id]))) throw notFound('Čestica nije pronađena');
    return q(
      `SELECT * FROM (
         SELECT b.id, b.broj, b.area_m2, b.land_use->0->>'name' AS use, round(${SHARED_SQL('a', 'b')}::numeric, 1)::float AS shared_m,
                ST_AsGeoJSON(b.geom, 7)::json AS geometry
         FROM parcel a JOIN parcel b ON b.geom && a.geom AND b.id <> a.id AND ST_Intersects(a.geom, b.geom)
         WHERE a.id = $1) s
       WHERE shared_m > $2 ORDER BY shared_m DESC LIMIT 60`,
      [id, MIN_SHARED_M],
    );
  });

  /** Odabir više susjednih čestica: zbroj površine i zajednički obris. */
  app.post('/api/parcels/group', async (req) => {
    const { ids } = z.object({ ids: z.array(z.number().int()).min(1).max(MAX_GROUP) }).parse(req.body);
    const uniq = [...new Set(ids)];
    const parcels = await q<{ id: number; broj: string; area_m2: number; ko_name: string }>(
      `SELECT p.id, p.broj, p.area_m2, k.name AS ko_name FROM parcel p JOIN cadastral_municipality k ON k.id = p.ko_id WHERE p.id = ANY($1)`, [uniq]);
    if (parcels.length !== uniq.length) throw notFound('Neka čestica nije pronađena');
    const edges = (await q<{ a: number; b: number }>(
      `SELECT a.id AS a, b.id AS b FROM parcel a JOIN parcel b ON a.id < b.id AND b.geom && a.geom AND ST_Intersects(a.geom, b.geom)
       WHERE a.id = ANY($1) AND b.id = ANY($1) AND ${SHARED_SQL('a', 'b')} > $2`, [uniq, MIN_SHARED_M])).map((e) => [e.a, e.b] as [number, number]);
    if (!connected(uniq, edges)) throw badRequest('Čestice moraju biti povezane zajedničkim rubom');
    const g = await one<{ geometry: { type: string; coordinates: unknown } }>(`SELECT ST_AsGeoJSON(ST_Union(geom), 7)::json AS geometry FROM parcel WHERE id = ANY($1)`, [uniq]);
    return { parcels, area_m2: parcels.reduce((s, p) => s + Number(p.area_m2), 0), geometry: g!.geometry };
  });

  /** Usporedive cijene: barem tri druga oglasa u 10 km, iste ponude (prodaja ili najam), iste namjene i 0,5 do 2 puta površine. */
  app.get('/api/parcels/:id/comparables', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const { oglas } = z.object({ oglas: z.string().uuid().optional().catch(undefined) }).parse(req.query);
    const base = await one<{ listing_id: string | null; deal: string; land_type: string | null; area_m2: number; use: string | null; centre: string; price_eur: number | null }>(
      `WITH c AS (${LIVE_CENTRES})
       SELECT CASE WHEN c.deal = 'prodaja' THEN 0 ELSE 1 END AS o, c.id AS listing_id, c.deal, c.land_type, c.area_m2, c.use, c.centre, c.price_eur FROM c JOIN listing_parcel lp ON lp.listing_id = c.id WHERE lp.parcel_id = $1 AND ($2::uuid IS NULL OR c.id = $2)
       UNION ALL
       SELECT 2, NULL, 'prodaja', NULL, p.area_m2, p.land_use->0->>'name', ST_PointOnSurface(p.geom), NULL FROM parcel p WHERE p.id = $1
       ORDER BY o LIMIT 1`, [id, oglas ?? null]);
    if (!base) throw notFound('Čestica nije pronađena');
    const rows = await q<{ id: string; title: string; price_eur: number; area_m2: number; dist_m: number; parcel_id: number }>(
      `WITH c AS (${LIVE_CENTRES})
       SELECT c.id, c.title, c.price_eur, c.area_m2, c.parcel_id, round(ST_Distance(c.centre::geography, $1::geometry::geography))::int AS dist_m
       FROM c
       WHERE c.id IS DISTINCT FROM $2::uuid AND c.use IS NOT DISTINCT FROM $3::text AND c.deal = $8
         AND c.area_m2 BETWEEN $4::float8 * $5 AND $4::float8 * $6
         AND ST_DWithin(c.centre::geography, $1::geometry::geography, $7)
       ORDER BY dist_m LIMIT 50`,
      [base.centre, base.listing_id, base.use, base.area_m2, COMPARABLE.minRatio, COMPARABLE.maxRatio, COMPARABLE.radiusM, base.deal],
    );
    const perM2 = rows.map((r) => Number(r.price_eur) / Number(r.area_m2));
    const enough = rows.length >= COMPARABLE.minCount;
    // godišnji zakup je i nekoliko centi po m², pa se najam ne zaokružuje na cente
    const k = base.deal === 'najam' ? 1e4 : 100, round = (n: number) => Math.round(n * k) / k;
    return {
      use: base.use, deal: base.deal, land_type: base.land_type, count: rows.length, enough,
      median_eur_m2: enough ? round(median(perM2)) : null,
      min_eur_m2: enough ? round(Math.min(...perM2)) : null,
      max_eur_m2: enough ? round(Math.max(...perM2)) : null,
      this_eur_m2: base.price_eur ? round(Number(base.price_eur) / Number(base.area_m2)) : null,
      items: enough ? rows.slice(0, 8) : [],
    };
  });

  /** Izvoz odabranih čestica (npr. spremljenih) kao GeoJSON u WGS84. */
  app.post('/api/parcels/export', async (req, reply) => {
    const { ids } = z.object({ ids: z.array(z.number().int()).min(1).max(600) }).parse(req.body);
    const row = await one<{ fc: string }>(
      `SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(json_build_object(
         'type', 'Feature', 'geometry', ST_AsGeoJSON(p.geom, 7)::json,
         'properties', json_build_object('id', p.id, 'broj', p.broj, 'ko', k.name, 'ko_id', p.ko_id, 'povrsina_m2', round(p.area_m2),
                                         'namjena', p.land_use->0->>'name',
                                         'cijena_eur', (SELECT l.price_eur FROM live_listing l JOIN listing_parcel lp ON lp.listing_id = l.id WHERE lp.parcel_id = p.id AND l.deal = 'prodaja' ORDER BY l.price_eur LIMIT 1),
                                         'najam_eur', (SELECT l.price_eur FROM live_listing l JOIN listing_parcel lp ON lp.listing_id = l.id WHERE lp.parcel_id = p.id AND l.deal = 'najam' ORDER BY l.price_eur LIMIT 1))
       ) ORDER BY k.name, p.broj), '[]'))::text AS fc
       FROM parcel p JOIN cadastral_municipality k ON k.id = p.ko_id WHERE p.id = ANY($1)`, [ids]);
    reply.header('Content-Type', 'application/geo+json; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="zemljica-spremljeno.geojson"');
    return reply.send(row?.fc ?? '{"type":"FeatureCollection","features":[]}');
  });
}

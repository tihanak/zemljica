/**
 * Faza 4 Ivanove Zemljice: nagib i ekspozicija, sadržaji u blizini, vrijeme vožnje, prostorni planovi (ISPU),
 * slični oblici i pametna pretraga čestica ("Blizu Varaždina, 800–1.500 m² do 50.000 €").
 */
import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { one, q } from '../db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { Deal, LandType } from '../lib/land.js';
import { driveTimes, minutesFor, osmAvailable } from '../lib/roads.js';
import { maskOf, similarity, variants } from '../lib/shape.js';
import { climateAt, fitsClimate, wantsClimate } from '../lib/weather.js';
import { TERRAIN_SOURCE, terrainOf } from '../lib/terrain.js';

export const POI_KINDS = ['school', 'kindergarten', 'shop', 'pharmacy', 'hospital', 'junction'] as const;
const ASPECTS = { N: [315, 45], E: [45, 135], S: [135, 225], W: [225, 315] } as const;
/** Putovi, ulice i vode nisu zemljište za kupnju: pametna pretraga ih preskače. */
const NOT_LAND = `coalesce(p.land_use->0->>'name', '') !~ '^(PUT|CESTA|ULICA|NERAZVRSTANA|VODOTOK|POTOK|KANAL|ŽELJEZNI)'`;

type Ring = [number, number][];
const polysOf = (g: { type: string; coordinates: any }): Ring[][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

/** Izračunaj i spremi nagib čestice (ako već nije). */
export async function terrainFor(id: number) {
  const have = await one('SELECT slope_pct, aspect_deg, elev_min, elev_max FROM parcel_terrain WHERE parcel_id = $1', [id]);
  if (have) return have;
  const p = await one<{ g: any }>('SELECT ST_AsGeoJSON(geom)::json AS g FROM parcel WHERE id = $1', [id]);
  if (!p) return undefined;
  const t = await terrainOf(polysOf(p.g));
  if (!t) return null;
  await q(`INSERT INTO parcel_terrain (parcel_id, slope_pct, aspect_deg, elev_min, elev_max) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (parcel_id) DO UPDATE SET slope_pct = EXCLUDED.slope_pct, aspect_deg = EXCLUDED.aspect_deg, elev_min = EXCLUDED.elev_min, elev_max = EXCLUDED.elev_max, computed_at = now()`,
    [id, t.slope_pct, t.aspect_deg, t.elev_min, t.elev_max]);
  return { slope_pct: t.slope_pct, aspect_deg: t.aspect_deg, elev_min: t.elev_min, elev_max: t.elev_max };
}

// ---- prostorni planovi: katalog javnih WMS slojeva Ministarstva (ISPU), po županijama ----
type PlanEntry = [string, string, number, number, number, number]; // naziv sloja, naslov, okvir u EPSG:3765
let plans: Record<string, PlanEntry[]> | null = null;
function planCatalog() {
  if (!plans) {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/ispu-plans.json');
    try { plans = JSON.parse(readFileSync(file, 'utf8')); } catch { plans = {}; }
    // neki slojevi objavljuju neispravan obuhvat (npr. od 0, 0): zadrži samo one unutar Hrvatske
    const ok = ([, , a, b, c, d]: PlanEntry) => a >= 150000 && c <= 850000 && b >= 4580000 && d <= 5200000 && a < c && b < d;
    for (const k of Object.keys(plans!)) plans![k] = plans![k].filter(ok);
  }
  return plans!;
}
const fold = (s: string) => s.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/\p{M}/gu, '');
/** Planovi čiji obuhvat sadrži točku; prvo oni s imenom mjesta, zatim GP, novija izmjena, manji obuhvat. */
export function plansAt(x: number, y: number, place = '') {
  const out: { score: [number, number, number, number]; county: string; id: string; title: string }[] = [];
  for (const [county, list] of Object.entries(planCatalog())) for (const [id, title, a, b, c, d] of list) {
    if (a <= x && x <= c && b <= y && y <= d) {
      const rev = id.match(/[_-]R(\d+)[_-]/);
      out.push({ score: [place && fold(title).includes(fold(place)) ? 0 : 1, /[_-]GP[_-]/.test(id) ? 0 : 1, rev ? -Number(rev[1]) : 0, (c - a) * (d - b)], county, id, title });
    }
  }
  out.sort((p, r) => p.score[0] - r.score[0] || p.score[1] - r.score[1] || p.score[2] - r.score[2] || p.score[3] - r.score[3]);
  return out.slice(0, 35).map(({ county, id, title }) => ({ county, id, title, wms: `https://gis1.mgipu.hr/srv1/PPRasterZ${county}_Public/wms` }));
}

const Find = z.object({
  koIds: z.array(z.coerce.number().int()).max(20).optional(),
  near: z.object({ lng: z.number(), lat: z.number(), radiusM: z.number().min(50).max(60_000) }).optional(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  minArea: z.number().min(0).optional(),
  maxArea: z.number().min(0).optional(),
  landTypes: z.array(LandType).max(LandType.options.length).optional(),
  built: z.enum(['empty', 'has']).optional(),
  maxSlope: z.number().min(0).max(100).optional(),
  aspect: z.enum(['N', 'E', 'S', 'W']).optional(),
  /** kupnja ili najam; u najmu se traže samo objavljeni oglasi */
  deal: Deal.default('prodaja'),
  maxPrice: z.number().min(0).optional(),
  /** Ivanovi filtri: cijena po m², dimenzije okvira, udaljenost od puta i mora, smjer dulje osi */
  maxPricePerM2: z.number().min(0).optional(),
  minWidth: z.number().min(0).max(5000).optional(),
  minLength: z.number().min(0).max(5000).optional(),
  maxRoadM: z.number().min(0).max(5000).optional(),
  maxCoastKm: z.number().min(0).max(300).optional(),
  axis: z.enum(['EW', 'NESW', 'NS', 'NWSE']).optional(),
  /** nacrtano područje pretrage (prsten lng, lat) */
  area: z.array(z.tuple([z.number(), z.number()])).min(3).max(200).optional(),
  /** državna imovina (SRDI i ručno isključene) se ne nudi; isključivanje se može ugasiti */
  includePublic: z.boolean().optional(),
  listedOnly: z.boolean().optional(),
  /** samo oglasi čiji vlasnik uz prodaju prihvaća i zamjenu */
  exchange: z.boolean().optional(),
  /** podaci iz oglasa nekretnine: stambena površina i broj soba */
  minLiving: z.number().min(0).optional(),
  maxLiving: z.number().min(0).optional(),
  minRooms: z.number().min(0).max(200).optional(),
  drive: z.object({ lng: z.number(), lat: z.number(), minutes: z.number().min(1).max(60) }).optional(),
  amenities: z.object(Object.fromEntries(POI_KINDS.map((k) => [k, z.number().min(0.1).max(60).optional()])) as Record<(typeof POI_KINDS)[number], z.ZodOptional<z.ZodNumber>>).optional(),
  shapeOf: z.coerce.number().int().optional(),
  /** nacrtan oblik (Ivanov "Pronađi sličan oblik"): vrhovi u bilo kojim jedinicama, y prema dolje ili gore */
  shape: z.array(z.tuple([z.number(), z.number()])).min(3).max(40).optional(),
  shapeThreshold: z.number().min(0.3).max(0.98).default(0.7),
  sort: z.enum(['best', 'small', 'large', 'near', 'cheap', 'sunny']).default('best'),
  /** klima (weather.ts): sati sunca, dani s mrazom, kišni dani i dani s 30 °C i više u prosječnoj godini */
  minSunHours: z.number().min(0).max(4000).optional(),
  maxFrostDays: z.number().min(0).max(366).optional(),
  maxRainDays: z.number().min(0).max(366).optional(),
  maxHotDays: z.number().min(0).max(366).optional(),
  /** cijela Hrvatska; samo među objavljenim oglasima */
  everywhere: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().min(0).max(2000).default(0),
});
export type FindQuery = z.infer<typeof Find>;
const CANDIDATES = 3000;
/** Klima se računa nakon upita, pa se za nju uzima više kandidata da udaljenije čestice ne ispadnu prije provjere. */
const CLIMATE_CANDIDATES = 15_000;
const DOF_EDITIONS = ['2011', '2014-2016', '2017_2018', '2019_2020', '2021_2022', '2023_2024', '2025_2026'] as const;
/** DGU koristi tri različita naziva sloja kroz godine (kao kod Ivana). */
const DOF_LAYER = (e: string) => (e === '2011' ? 'OrthoImagery' : e === '2014-2016' ? 'OI.OrthoImagery' : 'OI.OrthoimageCoverage');
const imageryDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.cache/imagery');

export async function insightRoutes(app: FastifyInstance) {
  app.get('/api/parcels/:id/terrain', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    let t;
    try { t = await terrainFor(id); } catch { t = null; }
    if (t === undefined) throw notFound('Čestica nije pronađena');
    return { terrain: t, source: TERRAIN_SOURCE };
  });

  /** Najbliži sadržaj svake vrste (zračna udaljenost), kao Ivanov "closest". */
  app.get('/api/parcels/:id/nearby', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const asOf = await osmAvailable();
    if (!asOf) return { as_of: null, items: [] };
    const items = await q(
      `SELECT k.kind, x.name, round(ST_Distance(x.geom::geography, c.pt::geography))::int AS distance_m, ST_X(x.geom) AS lng, ST_Y(x.geom) AS lat
       FROM (SELECT ST_PointOnSurface(geom) AS pt FROM parcel WHERE id = $1) c
       CROSS JOIN unnest($2::text[]) AS k(kind)
       CROSS JOIN LATERAL (SELECT name, geom FROM poi WHERE poi.kind = k.kind ORDER BY poi.geom <-> c.pt LIMIT 1) x
       ORDER BY distance_m`, [id, POI_KINDS]);
    return { as_of: asOf, items };
  });

  /** Vrijeme vožnje od čestice do odabrane točke (npr. središta grada). */
  app.get('/api/parcels/:id/drive', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const { lng, lat } = z.object({ lng: z.coerce.number(), lat: z.coerce.number() }).parse(req.query);
    const times = await driveTimes(lng, lat);
    if (!times) return { minutes: null };
    return { minutes: (await minutesFor([id], times)).get(id) ?? null };
  });

  app.get('/api/parcels/:id/plans', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const p = await one<{ x: number; y: number; ko: string }>(
      `SELECT ST_X(pt) AS x, ST_Y(pt) AS y, k.name AS ko FROM (SELECT ST_Transform(ST_PointOnSurface(geom), 3765) AS pt, ko_id FROM parcel WHERE id = $1) c
       JOIN cadastral_municipality k ON k.id = c.ko_id`, [id]);
    if (!p) throw notFound('Čestica nije pronađena');
    return { source: 'https://ispu.mgipu.hr/', plans: plansAt(p.x, p.y, p.ko) };
  });

  /** Čestice sličnog oblika (iste k.o. ili u krugu), površina unutar zadane tolerancije. */
  app.post('/api/parcels/:id/similar', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const b = z.object({ radiusM: z.number().min(100).max(20_000).default(3000), tolerance: z.number().min(0).max(100).default(20), threshold: z.number().min(0.3).max(0.98).default(0.7), limit: z.number().int().min(1).max(50).default(20) }).parse(req.body ?? {});
    const items = await find({ shapeOf: id, near: undefined, deal: 'prodaja', shapeThreshold: b.threshold, sort: 'best', limit: b.limit, offset: 0 }, { similarTo: id, radiusM: b.radiusM, tolerance: b.tolerance });
    return items;
  });

  app.post('/api/parcels/find', async (req) => find(Find.parse(req.body)));

  /**
   * DOF snimka DGU-a za okvir u EPSG:3765 (kao Ivanov maps.py): poslužitelj je dohvati i spremi,
   * pa preglednik ne ovisi o CORS-u ni o podršci za Web Mercator na DGU WMS-u.
   */
  app.get('/api/imagery/dof', async (req, reply) => {
    const p = z.object({ e: z.enum(DOF_EDITIONS), bbox: z.string().regex(/^[\d.]+(,[\d.]+){3}$/) }).parse(req.query);
    const [a, b, c, d] = p.bbox.split(',').map(Number);
    if (!(a < c && b < d && c - a <= 3000 && d - b <= 3000 && a > 150000 && c < 850000 && b > 4580000 && d < 5200000)) throw badRequest('Okvir je izvan Hrvatske ili prevelik');
    const file = path.join(imageryDir, `${p.e}-${createHash('sha1').update(p.bbox).digest('hex').slice(0, 16)}.jpg`);
    let img: Buffer;
    try { img = await readFile(file); } catch {
      const url = `https://geoportal.dgu.hr/services/inspire/orthophoto_${p.e}/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${DOF_LAYER(p.e)}&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3765&WIDTH=1600&HEIGHT=1600&BBOX=${p.bbox}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (!res?.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) return reply.status(502).send({ error: 'DGU snimka trenutačno nije dostupna' });
      img = Buffer.from(await res.arrayBuffer());
      await mkdir(imageryDir, { recursive: true });
      await writeFile(file, img).catch(() => {});
    }
    reply.header('Content-Type', 'image/jpeg').header('Cache-Control', 'public, max-age=2592000');
    return reply.send(img);
  });
}

/** Pretraga čestica po kriterijima (pametna pretraga i slični oblici). */
let coastReady: Promise<void> | null = null;
/** Obala (Natural Earth) u bazu pri prvoj pretrazi po udaljenosti od mora, u komadima radi indeksa. */
export function ensureCoast() {
  coastReady ??= (async () => {
    const n = await one<{ n: number }>('SELECT count(*)::int AS n FROM coastline');
    if (n!.n) return;
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/coast-hr.json');
    const { lines } = JSON.parse(readFileSync(file, 'utf8')) as { lines: [number, number][][] };
    const parts: string[] = [];
    for (const l of lines) for (let i = 0; i < l.length - 1; i += 15) parts.push(`LINESTRING(${l.slice(i, i + 16).map((c) => c.join(' ')).join(', ')})`);
    await q('INSERT INTO coastline (geom) SELECT ST_GeomFromText(w, 4326) FROM unnest($1::text[]) AS w', [parts]);
  })().catch((e) => { coastReady = null; throw e; });
  return coastReady;
}

export const DIMS_SQL = (g: string) => `(
       SELECT least(a, c) AS w, greatest(a, c) AS l,
              (ARRAY['EW', 'NESW', 'NS', 'NWSE'])[1 + floor(((CASE WHEN a >= c THEN ang1 ELSE ang2 END) + 22.5)::numeric % 180 / 45)::int] AS axis
       FROM (SELECT ST_Distance(ST_PointN(r, 1), ST_PointN(r, 2)) AS a, ST_Distance(ST_PointN(r, 2), ST_PointN(r, 3)) AS c,
                    (degrees(atan2(ST_Y(ST_PointN(r, 2)) - ST_Y(ST_PointN(r, 1)), ST_X(ST_PointN(r, 2)) - ST_X(ST_PointN(r, 1)))) + 360)::numeric % 180 AS ang1,
                    (degrees(atan2(ST_Y(ST_PointN(r, 3)) - ST_Y(ST_PointN(r, 2)), ST_X(ST_PointN(r, 3)) - ST_X(ST_PointN(r, 2)))) + 360)::numeric % 180 AS ang2
             FROM (SELECT ST_ExteriorRing(ST_OrientedEnvelope(ST_Transform(${g}, 3765))) AS r) e) s)`;
/** Okvir najmanje površine u HTRS96/TM: širina, duljina i smjer dulje osi (0° = istok-zapad). */
async function dimsOf(ids: number[]) {
  if (!ids.length) return new Map<number, { w: number; l: number; axis: string }>();
  const rows = await q<{ id: number; w: number; l: number; axis: string }>(`SELECT p.id, d.* FROM parcel p CROSS JOIN LATERAL ${DIMS_SQL('p.geom')} d WHERE p.id = ANY($1::bigint[])`, [ids]);
  return new Map(rows.map((r) => [Number(r.id), r]));
}

export async function find(f: FindQuery, similar?: { similarTo: number; radiusM: number; tolerance: number }) {
  const params: unknown[] = [];
  const P = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where: string[] = [NOT_LAND];
  const types = f.landTypes?.length ? P(f.landTypes) : null;
  // uvjeti na sam oglas: na čestici ih može biti više, pa se bira najjeftiniji koji odgovara (najprije tražene vrste)
  const deal = `ll.deal = ${P(f.deal)}`;
  const onListing = [
    f.minLiving != null && `(ll.property->>'living_m2')::numeric >= ${P(f.minLiving)}`,
    f.maxLiving != null && `(ll.property->>'living_m2')::numeric <= ${P(f.maxLiving)}`,
    f.minRooms != null && `(ll.property->>'rooms')::numeric >= ${P(f.minRooms)}`,
    f.exchange && 'll.exchange',
  ].filter((x): x is string => !!x);
  let distance = 'NULL::float8';
  if (similar) {
    const s = await one<{ lng: number; lat: number; area_m2: number }>('SELECT ST_X(ST_PointOnSurface(geom)) AS lng, ST_Y(ST_PointOnSurface(geom)) AS lat, area_m2 FROM parcel WHERE id = $1', [similar.similarTo]);
    if (!s) throw notFound('Čestica nije pronađena');
    f = { ...f, near: { lng: s.lng, lat: s.lat, radiusM: similar.radiusM }, minArea: s.area_m2 * (1 - similar.tolerance / 100), maxArea: s.area_m2 * (1 + similar.tolerance / 100) };
    where.push(`p.id <> ${P(similar.similarTo)}`);
  }
  const near = f.near ?? (f.drive ? { lng: f.drive.lng, lat: f.drive.lat, radiusM: f.drive.minutes * 1750 } : undefined);
  if (f.everywhere) where.push('p.id IN (SELECT lp.parcel_id FROM listing_parcel lp JOIN live_listing ll ON ll.id = lp.listing_id)', 'l.id IS NOT NULL');
  else if (!near && !f.koIds?.length && !f.bbox && !f.area) throw badRequest('Odaberi mjesto, katastarsku općinu ili dio karte');
  if (near) {
    const pt = `ST_SetSRID(ST_MakePoint(${P(near.lng)}, ${P(near.lat)}), 4326)`;
    const r = P(near.radiusM);
    where.push(`p.geom && ST_Expand(${pt}, ${r}::float8 / 75000.0)`, `ST_DWithin(ST_PointOnSurface(p.geom)::geography, ${pt}::geography, ${r})`);
    distance = `ST_Distance(ST_PointOnSurface(p.geom)::geography, ${pt}::geography)`;
  }
  if (f.koIds?.length) where.push(`p.ko_id = ANY(${P(f.koIds)}::int[])`);
  if (f.bbox) where.push(`p.geom && ST_MakeEnvelope(${P(f.bbox[0])}, ${P(f.bbox[1])}, ${P(f.bbox[2])}, ${P(f.bbox[3])}, 4326)`);
  if (f.area) {
    const ring = [...f.area, f.area[0]].map(([x, y]) => `${Number(x)} ${Number(y)}`).join(', ');
    const poly = `ST_GeomFromText(${P(`POLYGON((${ring}))`)}, 4326)`;
    where.push(`p.geom && ${poly}`, `ST_Intersects(ST_PointOnSurface(p.geom), ${poly})`);
  }
  if (!f.includePublic) where.push('NOT EXISTS (SELECT 1 FROM public_parcel pp WHERE pp.parcel_id = p.id)');
  if (f.minWidth != null) where.push(`d.w >= ${P(f.minWidth)}`);
  if (f.minLength != null) where.push(`d.l >= ${P(f.minLength)}`);
  if (f.axis) where.push(`d.axis = ${P(f.axis)}`);
  if (f.maxPricePerM2 != null) where.push(`l.price_eur / nullif(listing_area(l.land_type, l.property, p.area_m2), 0) <= ${P(f.maxPricePerM2)}`);
  if (f.maxRoadM != null) {
    const m = P(f.maxRoadM);
    // brzi filtar u stupnjevima (1° dužine je u Hrvatskoj najmanje oko 75 km), zatim točno u metrima
    where.push(`EXISTS (SELECT 1 FROM parcel r WHERE ST_DWithin(r.geom, p.geom, ${m}::float8 / 75000.0) AND r.id <> p.id
                AND coalesce(r.land_use->0->>'name', '') ~ '(PUT|CESTA|ULICA|AUTOCESTA|TRG)'
                AND ST_Distance(ST_Transform(r.geom, 3765), ST_Transform(p.geom, 3765)) <= ${m})`);
  }
  if (f.maxCoastKm != null) {
    await ensureCoast();
    const km = P(f.maxCoastKm);
    where.push(`EXISTS (SELECT 1 FROM coastline c WHERE c.geom && ST_Expand(ST_PointOnSurface(p.geom), ${km}::float8 / 75.0)
                AND ST_DWithin(c.geom::geography, ST_PointOnSurface(p.geom)::geography, ${km}::float8 * 1000))`);
  }
  if (f.minArea != null) where.push(`p.area_m2 >= ${P(f.minArea)}`);
  if (f.maxArea != null) where.push(`p.area_m2 <= ${P(f.maxArea)}`);
  // vrsta iz oglasa ako ga ima (samo on zna za stan ili vikendicu), inače iz katastra
  if (types) where.push(`coalesce(l.land_type, land_type_for(CASE WHEN b.has THEN 'kuca' ELSE 'zemljiste' END, p.land_use->0->>'name')) = ANY(${types}::text[])`);
  if (f.built === 'empty') where.push('NOT b.has');
  if (f.built === 'has') where.push('b.has');
  if (f.maxSlope != null) where.push(`t.slope_pct <= ${P(f.maxSlope)}`);
  if (f.aspect) {
    const [lo, hi] = ASPECTS[f.aspect];
    where.push(lo > hi ? `(t.aspect_deg >= ${lo} OR t.aspect_deg < ${hi} OR t.aspect_deg IS NULL)` : `(t.aspect_deg >= ${lo} AND t.aspect_deg < ${hi} OR t.aspect_deg IS NULL)`);
  }
  if (f.maxPrice != null) where.push(`l.price_eur <= ${P(f.maxPrice)}`);
  if (f.listedOnly || f.deal === 'najam' || f.maxPrice != null || onListing.length) where.push('l.id IS NOT NULL');
  for (const [kind, km] of Object.entries(f.amenities ?? {})) {
    if (km == null) continue;
    where.push(`EXISTS (SELECT 1 FROM poi x WHERE x.kind = ${P(kind)} AND x.geom && ST_Expand(ST_PointOnSurface(p.geom), ${P(km)}::float8 / 75.0)
                AND ST_DWithin(x.geom::geography, ST_PointOnSurface(p.geom)::geography, ${P(km)}::float8 * 1000))`);
  }
  const needDims = f.minWidth != null || f.minLength != null || f.axis != null;
  // dimenzije se računaju za sve kandidate samo kad se po njima filtrira; inače samo za prikazane
  const dimsJoin = needDims ? `CROSS JOIN LATERAL ${DIMS_SQL('p.geom')} d` : 'CROSS JOIN LATERAL (SELECT NULL::float8 AS w, NULL::float8 AS l, NULL::text AS axis) d';
  const order = { best: `(l.id IS NULL), ${distance} NULLS LAST, p.area_m2 DESC`, small: 'p.area_m2', large: 'p.area_m2 DESC', near: `${distance} NULLS LAST`, cheap: 'l.price_eur NULLS LAST, p.area_m2 DESC', sunny: '(l.id IS NULL), p.area_m2 DESC' }[f.sort];
  const byClimate = wantsClimate(f) || f.sort === 'sunny', most = byClimate ? CLIMATE_CANDIDATES : CANDIDATES;
  const rows = await q<any>(
    `SELECT p.id, p.broj, p.area_m2, k.name AS ko_name, p.land_use->0->>'name' AS use,
            coalesce(l.land_type, land_type_for(CASE WHEN b.has THEN 'kuca' ELSE 'zemljiste' END, p.land_use->0->>'name')) AS land_type, b.has AS built,
            ST_X(ST_PointOnSurface(p.geom)) AS lng, ST_Y(ST_PointOnSurface(p.geom)) AS lat,
            t.slope_pct, t.aspect_deg, (t.elev_min + t.elev_max) / 2.0 AS elevation, round(${distance})::int AS distance_m, round(d.w::numeric, 1)::float8 AS width_m, round(d.l::numeric, 1)::float8 AS length_m, d.axis,
            CASE WHEN l.id IS NULL THEN NULL ELSE json_build_object('id', l.id, 'title', l.title, 'deal', l.deal, 'price_eur', l.price_eur, 'property', l.property, 'more', l.n - 1) END AS listing
     FROM parcel p
     JOIN cadastral_municipality k ON k.id = p.ko_id
     LEFT JOIN parcel_terrain t ON t.parcel_id = p.id
     LEFT JOIN LATERAL (SELECT ll.id, ll.title, ll.deal, ll.price_eur, ll.land_type, ll.property, count(*) OVER ()::int AS n FROM listing_parcel lp JOIN live_listing ll ON ll.id = lp.listing_id
       WHERE ${['lp.parcel_id = p.id', deal, ...onListing].join(' AND ')} ORDER BY ${types ? `(ll.land_type = ANY(${types}::text[])) DESC, ` : ''}ll.price_eur LIMIT 1) l ON true
     ${dimsJoin}
     CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM building bd WHERE bd.geom && p.geom AND ST_Intersects(ST_PointOnSurface(bd.geom), p.geom)) AS has) b
     WHERE ${where.join(' AND ')}
     ORDER BY ${order}
     LIMIT ${most + 1}`, params);
  const capped = rows.length > most;
  let items = rows.slice(0, most);
  if (byClimate) {
    for (const r of items) r.climate = climateAt(r.lat, r.lng, r.elevation == null ? null : Math.max(0, Number(r.elevation)))?.year ?? null;
    items = items.filter((r) => r.climate && fitsClimate(r.climate, f));
    if (f.sort === 'sunny') items.sort((a, b) => b.climate.sun_hours - a.climate.sun_hours);
  }

  if (f.drive) {
    const times = await driveTimes(f.drive.lng, f.drive.lat);
    if (!times) throw badRequest('Za vrijeme vožnje nema podataka o cestama u blizini');
    const mins = await minutesFor(items.map((r) => r.id), times);
    items = items.filter((r) => { const m = mins.get(r.id); r.minutes = m; return m != null && m <= f.drive!.minutes; });
  }
  if (f.shapeOf != null || f.shape) {
    const ids = f.shapeOf != null ? [f.shapeOf, ...items.map((r) => r.id)] : items.map((r) => r.id);
    const g = await q<{ id: number; g: any }>('SELECT id, ST_AsGeoJSON(ST_Transform(geom, 3765))::json AS g FROM parcel WHERE id = ANY($1::bigint[])', [ids]);
    const byId = new Map(g.map((r) => [r.id, r.g]));
    if (f.shapeOf != null && !byId.has(f.shapeOf)) throw notFound('Čestica nije pronađena');
    // maska je neovisna o mjerilu, zakretu i zrcaljenju, pa nacrtani oblik može biti u pikselima
    const target = variants(maskOf(f.shape ? [[[...f.shape, f.shape[0]]]] : polysOf(byId.get(f.shapeOf!))));
    for (const r of items) r.score = Math.round(similarity(target, maskOf(polysOf(byId.get(r.id)))) * 100);
    items = items.filter((r) => r.score >= f.shapeThreshold * 100).sort((a, b) => b.score - a.score);
  }
  const page = items.slice(f.offset, f.offset + f.limit);
  if (!needDims) {
    const dims = await dimsOf(page.map((r) => r.id));
    for (const r of page) { const d = dims.get(Number(r.id)); if (d) Object.assign(r, { width_m: Math.round(d.w * 10) / 10, length_m: Math.round(d.l * 10) / 10, axis: d.axis }); }
  }
  for (const r of page) { delete r.elevation; if (r.climate) r.climate = { sun_hours: r.climate.sun_hours, frost_days: r.climate.frost_days, rain_days: r.climate.rain_days, hot_days: r.climate.hot_days }; }
  return { total: items.length, capped, items: page };
}

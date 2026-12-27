import { assertTradable, publicStatus } from '../lib/publicAssets.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from '../db.js';
import { config } from '../config.js';
import { badRequest, notFound } from '../lib/errors.js';
import { Deal } from '../lib/land.js';
import { publicName, requireUser } from '../lib/auth.js';

/** Prijavljeni korisnik ako je poslan token, inače nitko (javni pozivi). */
async function optionalUser(req: any): Promise<string | undefined> {
  try { return ((await req.jwtVerify()) as any)?.id; } catch { return undefined; }
}

/** Podaci o javnom oglasu na čestici (ako postoji). */
const LISTING_FOR_PARCEL = `
  SELECT l.id, l.kind, l.title, l.description, l.deal, l.rent, l.exchange, l.exchange_note, l.price_eur, l.verified_at, u.display_name AS owner_name,
         l.owner_quote, l.notes, l.story, l.day, l.land_type, l.property, l.sides, l.confirmed_at, l.created_at,
         (SELECT coalesce(json_agg(json_build_object('price_eur', h.price_eur, 'changed_at', h.changed_at) ORDER BY h.changed_at), '[]') FROM listing_price h WHERE h.listing_id = l.id) AS price_history,
         (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM r.first_reply - r.first_msg) / 3600)::numeric, 1)
            FROM (SELECT min(m.created_at) FILTER (WHERE m.sender_id <> l2.owner_id) AS first_msg, min(m.created_at) FILTER (WHERE m.sender_id = l2.owner_id) AS first_reply
                  FROM conversation c JOIN listing l2 ON l2.id = c.listing_id JOIN message m ON m.conversation_id = c.id
                  WHERE l2.owner_id = l.owner_id GROUP BY c.id) r
           WHERE r.first_reply > r.first_msg) AS reply_hours, (SELECT coalesce(json_agg(ph.id ORDER BY ph.pos, ph.created_at), '[]') FROM listing_photo ph WHERE ph.listing_id = l.id) AS photos, l.updated_at,
         (SELECT ST_AsGeoJSON(ST_Union(p3.geom), 7)::json FROM listing_parcel lp3 JOIN parcel p3 ON p3.id = lp3.parcel_id WHERE lp3.listing_id = l.id) AS geometry,
         CASE WHEN is_unit(l.land_type) THEN (SELECT ST_AsGeoJSON(ST_Union(b.geom), 7)::json FROM building b JOIN parcel p4 ON p4.id = $1
            WHERE b.geom && p4.geom AND ST_Intersects(ST_PointOnSurface(b.geom), p4.geom)) END AS building,
         (SELECT json_agg(json_build_object('id', p2.id, 'broj', p2.broj, 'area_m2', p2.area_m2) ORDER BY p2.broj)
            FROM listing_parcel lp2 JOIN parcel p2 ON p2.id = lp2.parcel_id WHERE lp2.listing_id = l.id) AS parcels
  FROM live_listing l
  JOIN listing_parcel lp ON lp.listing_id = l.id
  JOIN app_user u ON u.id = l.owner_id
  WHERE lp.parcel_id = $1 AND l.id = $2`;

/** Svi javni oglasi na čestici: jedan za cijelu česticu ili više stanova, prostora i garaža. */
const LISTINGS_ON_PARCEL = `
  SELECT l.id, l.title, l.land_type, l.deal, l.price_eur, l.property
  FROM live_listing l JOIN listing_parcel lp ON lp.listing_id = l.id
  WHERE lp.parcel_id = $1 ORDER BY l.deal DESC, l.land_type, l.price_eur, l.id`;

/** `listingId` bira oglas kad ih je na čestici više; bez njega `listing` je popunjen samo ako je oglas jedan. */
async function parcelDetails(id: number, userId?: string, listingId?: string) {
  const p = await one(
    `SELECT p.id, p.broj, p.area_m2, p.land_use, p.ko_id, k.name AS ko_name, k.data_updated,
            ST_AsGeoJSON(p.geom, 7)::json AS geometry,
            ST_X(ST_PointOnSurface(p.geom)) AS lng, ST_Y(ST_PointOnSurface(p.geom)) AS lat,
            (SELECT json_agg(DISTINCT b.use_name) FROM building b WHERE b.geom && p.geom AND ST_Intersects(ST_PointOnSurface(b.geom), p.geom)) AS buildings
     FROM parcel p JOIN cadastral_municipality k ON k.id = p.ko_id
     WHERE p.id = $1`,
    [id],
  );
  if (!p) return undefined;
  const listings = await q<{ id: string; deal: string }>(LISTINGS_ON_PARCEL, [id]);
  const pick = listings.find((x) => x.id === listingId) ?? (listings.length === 1 ? listings[0] : undefined);
  const l = pick ? await one(LISTING_FOR_PARCEL, [id, pick.id]) : undefined;
  const interest = await one<{ n: number; mine: boolean }>(
    `SELECT count(*)::int AS n, coalesce(bool_or(user_id = $2), false) AS mine FROM parcel_interest WHERE parcel_id = $1`, [id, userId ?? null]);
  // vlasnici koji su javno otvoreni za prodaju (bez oglasa) i moja vlastita oznaka
  const sellers = listings.some((x) => x.deal === 'prodaja') ? [] : await q<{ id: string; name: string; exchange: boolean }>(
    `SELECT ol.id, u.display_name AS name, ol.exchange FROM owner_land ol JOIN app_user u ON u.id = ol.user_id
     WHERE ol.parcel_id = $1 AND ol.mode = 'public' AND ol.user_id IS DISTINCT FROM $2 ORDER BY ol.created_at`, [id, userId ?? null]);
  const mine = userId ? await one<{ mode: string; min_price_eur: number | null; exchange: boolean }>(
    'SELECT mode, min_price_eur, exchange FROM owner_land WHERE parcel_id = $1 AND user_id = $2', [id, userId]) : undefined;
  return {
    ...p,
    open_to_sell: sellers.map((s) => ({ ...s, name: publicName(s.name) })),
    my_land: mine ?? null,
    public_asset: await publicStatus(id),
    interest_count: interest?.n ?? 0,
    i_am_interested: interest?.mine ?? false,
    buildings: p.buildings ?? [],
    listings,
    listing: l ? { ...l, owner_name: publicName(l.owner_name) } : null,
  };
}

export async function parcelRoutes(app: FastifyInstance) {
  app.get('/api/ko', async () =>
    q(`SELECT k.id, k.name, k.data_updated,
              ST_XMin(k.extent) AS west, ST_YMin(k.extent) AS south, ST_XMax(k.extent) AS east, ST_YMax(k.extent) AS north,
              coalesce(k.parcel_count, 0) AS parcels
       FROM cadastral_municipality k ORDER BY k.name`),
  );

  /** 10. Rad bez signala: čestice jedne k.o. kao GeoJSON za spremanje na uređaju. */
  app.get('/api/ko/:id/parcels.geojson', async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = await one<{ fc: string }>(
      `SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(json_build_object(
                'type', 'Feature', 'geometry', ST_AsGeoJSON(p.geom, 6)::json,
                'properties', json_build_object('id', p.id, 'broj', p.broj, 'a', round(p.area_m2), 'ko', p.ko_id, 'use', coalesce(p.land_use->0->>'name', ''))
              )), '[]'))::text AS fc
       FROM parcel p WHERE p.ko_id = $1`, [id]);
    reply.header('Content-Type', 'application/geo+json; charset=utf-8');
    reply.header('Cache-Control', 'public, max-age=86400');
    return reply.send(row?.fc ?? '{"type":"FeatureCollection","features":[]}');
  });

  /** 6. "Zainteresiran sam" za česticu koja nije na prodaju (vlasnik vidi samo broj). */
  app.put('/api/parcels/:id/interest', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    if (!(await one('SELECT 1 FROM parcel WHERE id = $1', [id]))) throw notFound('Čestica nije pronađena');
    await assertTradable([id]);
    await q('INSERT INTO parcel_interest (parcel_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, req.user.id]);
    return parcelDetails(id, req.user.id);
  });
  app.delete('/api/parcels/:id/interest', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    await q('DELETE FROM parcel_interest WHERE parcel_id = $1 AND user_id = $2', [id, req.user.id]);
    return parcelDetails(id, req.user.id);
  });

  app.get('/api/parcels/at', async (req) => {
    const { lng, lat } = z.object({ lng: z.coerce.number(), lat: z.coerce.number() }).parse(req.query);
    const hit = await one<{ id: number }>(
      `SELECT id FROM parcel WHERE ST_Intersects(geom, ST_SetSRID(ST_Point($1, $2), 4326)) ORDER BY ST_Area(geom) LIMIT 1`,
      [lng, lat],
    );
    if (!hit) throw notFound('Na ovom mjestu nema čestice u učitanim katastarskim općinama');
    return parcelDetails(hit.id, await optionalUser(req));
  });

  app.get('/api/parcels/search', async (req) => {
    const { ko, broj } = z.object({ ko: z.coerce.number().int(), broj: z.string().trim().min(1).max(20) }).parse(req.query);
    return q(
      `SELECT p.id, p.broj, p.area_m2, k.name AS ko_name,
              ST_X(ST_PointOnSurface(p.geom)) AS lng, ST_Y(ST_PointOnSurface(p.geom)) AS lat
       FROM parcel p JOIN cadastral_municipality k ON k.id = p.ko_id
       WHERE p.ko_id = $1 AND (p.broj = $2 OR p.broj LIKE $2 || '/%')
       ORDER BY length(p.broj), p.broj LIMIT 20`,
      [ko, broj],
    );
  });

  app.get('/api/parcels/:id', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const { oglas } = z.object({ oglas: z.string().uuid().optional().catch(undefined) }).parse(req.query);
    const p = await parcelDetails(id, await optionalUser(req), oglas);
    if (!p) throw notFound('Čestica nije pronađena');
    return p;
  });

  /** "Obiđi među": susjedne čestice i zgrade oko zemljice (samo obrisi, mali izrez). */
  app.get('/api/around', async (req) => {
    const { bbox } = z.object({ bbox: z.string().regex(/^-?[\d.]+(,-?[\d.]+){3}$/) }).parse(req.query);
    const b = bbox.split(',').map(Number);
    if (b[2] - b[0] > 0.05 || b[3] - b[1] > 0.05) throw badRequest('Područje je preveliko');
    const outlines = (table: 'parcel' | 'building') =>
      q<{ g: { type: string; coordinates: unknown } }>(`SELECT ST_AsGeoJSON(geom, 6)::json AS g FROM ${table} WHERE geom && ST_MakeEnvelope($1, $2, $3, $4, 4326) LIMIT 600`, b);
    const [parcels, buildings] = await Promise.all([outlines('parcel'), outlines('building')]);
    return { parcels: parcels.map((r) => r.g), buildings: buildings.map((r) => r.g) };
  });

  /** Javni oglasi u području karte (oblik, vrsta zemlje i cijena). */
  app.get('/api/listings/live', async (req) => {
    const { bbox, deal } = z.object({ bbox: z.string().regex(/^-?[\d.]+(,-?[\d.]+){3}$/), deal: Deal.default('prodaja') }).parse(req.query);
    const [w, s, e, n] = bbox.split(',').map(Number);
    return q(
      `SELECT l.id, l.kind, l.land_type, l.deal, l.title, l.price_eur, l.property,
              ST_X(ST_PointOnSurface(ST_Union(p.geom))) AS lng, ST_Y(ST_PointOnSurface(ST_Union(p.geom))) AS lat,
              min(p.id) AS parcel_id, sum(p.area_m2) AS area_m2,
              (array_agg(p.land_use->0->>'name' ORDER BY p.area_m2 DESC))[1] AS use, array_to_json(array_agg(p.id ORDER BY p.id)) AS parcel_ids,
              ST_AsGeoJSON(ST_Union(p.geom), 6)::json AS geometry,
              -- stan, prostor ili garaža nije cijela čestica: na karti se oboji samo zgrada
              CASE WHEN is_unit(l.land_type) THEN (SELECT ST_AsGeoJSON(ST_Union(b.geom), 6)::json FROM building b JOIN parcel p1 ON p1.id = min(p.id)
                 WHERE b.geom && p1.geom AND ST_Intersects(ST_PointOnSurface(b.geom), p1.geom)) END AS building
       FROM live_listing l
       JOIN listing_parcel lp ON lp.listing_id = l.id
       JOIN parcel p ON p.id = lp.parcel_id
       WHERE l.deal = $5 AND p.geom && ST_MakeEnvelope($1, $2, $3, $4, 4326)
       GROUP BY l.id, l.kind, l.land_type, l.deal, l.title, l.price_eur, l.property
       LIMIT 500`,
      [w, s, e, n, deal],
    );
  });

  /**
   * Vektorske pločice (MVT) izravno iz PostGIS-a: slojevi "parcels" i "buildings".
   * Čestica nosi for_sale=true ako je dio javnog oglasa.
   */
  app.get('/tiles/:z/:x/:y.pbf', async (req, reply) => {
    const { z: zoom, x, y } = z.object({ z: z.coerce.number().int().min(0).max(22), x: z.coerce.number().int(), y: z.coerce.number().int() }).parse(req.params);
    reply.header('Content-Type', 'application/vnd.mapbox-vector-tile');
    reply.header('Cache-Control', 'public, max-age=60');
    if (zoom < config.parcelMinZoom) return reply.send(Buffer.alloc(0));
    const row = await one<{ tile: Buffer }>(
      `WITH env AS (SELECT ST_TileEnvelope($1, $2, $3) AS e3857),
       env4326 AS (SELECT ST_Transform(e3857, 4326) AS e FROM env),
       live AS (SELECT lp.parcel_id FROM live_listing l JOIN listing_parcel lp ON lp.listing_id = l.id),
       parcels AS (
         SELECT p.id, p.broj, (p.id IN (SELECT parcel_id FROM live)) AS for_sale, p.land_use->0->>'name' AS use,
                ST_AsMVTGeom(ST_Transform(p.geom, 3857), env.e3857, 4096, 64, true) AS geom
         FROM parcel p, env, env4326 WHERE p.geom && env4326.e
       ),
       buildings AS (
         SELECT b.id, b.use_name AS use, ST_AsMVTGeom(ST_Transform(b.geom, 3857), env.e3857, 4096, 64, true) AS geom
         FROM building b, env, env4326 WHERE $1 >= 16 AND b.geom && env4326.e
       )
       SELECT (SELECT coalesce(ST_AsMVT(parcels.*, 'parcels', 4096, 'geom'), '') FROM parcels WHERE geom IS NOT NULL)
           || (SELECT coalesce(ST_AsMVT(buildings.*, 'buildings', 4096, 'geom'), '') FROM buildings WHERE geom IS NOT NULL) AS tile`,
      [zoom, x, y],
    );
    return reply.send(row?.tile ?? Buffer.alloc(0));
  });
}

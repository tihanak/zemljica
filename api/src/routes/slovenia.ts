import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { HttpError, badRequest } from '../lib/errors.js';
import { gursUrl, inSlovenia, parseGursParcels } from '../lib/slovenia.js';

// zadnjih nekoliko upita ostaje u memoriji (Ivan: lru_cache 24), zaokruženo na 100 m
const cache = new Map<string, unknown>();
const remember = (k: string, v: unknown) => {
  cache.set(k, v);
  if (cache.size > 24) cache.delete(cache.keys().next().value!);
  return v;
};

/** GML -> GeoJSON u WGS84; pretvorbu radi PostGIS. Izdvojeno radi testa. */
export async function toFeatures(xml: string) {
  const rows = parseGursParcels(xml);
  if (!rows.length) return [];
  const geoms = await q<{ i: number; g: any }>(
    `SELECT i, ST_AsGeoJSON(ST_Transform(ST_GeomFromText(w, 3794), 4326), 6)::json AS g
     FROM unnest($1::text[]) WITH ORDINALITY AS t(w, i)`, [rows.map((r) => r.wkt)]);
  return geoms.map(({ i, g }) => {
    const r = rows[Number(i) - 1];
    return {
      type: 'Feature' as const,
      id: `SI${r.ko_id}:${r.broj}`,
      geometry: g,
      properties: { country: 'SI', ko_id: r.ko_id, ko_name: r.ko_name, broj: r.broj, area_m2: r.area_m2 },
    };
  });
}

export async function sloveniaRoutes(app: FastifyInstance) {
  app.get('/api/si/parcels', async (req) => {
    const { lng, lat } = z.object({ lng: z.coerce.number(), lat: z.coerce.number() }).parse(req.query);
    const c = await one<{ x: number; y: number }>(
      'SELECT ST_X(p) AS x, ST_Y(p) AS y FROM ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), 4326), 3794) AS p', [lng, lat]);
    if (!c || !inSlovenia(c.x, c.y)) throw badRequest('Točka nije u Sloveniji');
    const x = Math.round(c.x / 100) * 100, y = Math.round(c.y / 100) * 100;
    const key = `${x},${y}`;
    if (cache.has(key)) return cache.get(key);
    let xml: string;
    try {
      const res = await fetch(gursUrl(x, y), { signal: AbortSignal.timeout(28000) });
      if (!res.ok) throw new Error(String(res.status));
      xml = await res.text();
    } catch {
      throw new HttpError(502, 'GURS trenutačno nije dostupan');
    }
    const features = await toFeatures(xml);
    return remember(key, { type: 'FeatureCollection', features, source: 'GURS · Kataster nepremičnin · CC BY 4.0' });
  });
}

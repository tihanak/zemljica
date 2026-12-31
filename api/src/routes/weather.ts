/** Klima čestice iz višegodišnjih prosjeka: temperatura, sunce, kiša, zrak, more, požar i poplava. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { notFound } from '../lib/errors.js';
import { climateAt, seaAt } from '../lib/weather.js';
import { floodAt } from '../lib/flood.js';
import { ensureCoast, terrainFor } from './insight.js';

const Id = z.object({ id: z.coerce.number().int() });

async function place(id: number) {
  const p = await one<{ lng: number; lat: number }>('SELECT ST_X(pt) AS lng, ST_Y(pt) AS lat FROM (SELECT ST_PointOnSurface(geom) AS pt FROM parcel WHERE id = $1) s', [id]);
  if (!p) throw notFound('Čestica nije pronađena');
  // bez visine (nedostupne visinske pločice) vrijedi visina modela
  const t = await terrainFor(id).catch(() => null) as { elev_min: number; elev_max: number } | null | undefined;
  return { ...p, elevation: t ? Math.max(0, (t.elev_min + t.elev_max) / 2) : null };
}

/** Zračna udaljenost do obale; dalje od 15 km more se ne prikazuje. */
const SEA_KM = 15;
async function seaDistance(p: { lng: number; lat: number }) {
  await ensureCoast();
  const r = await one<{ m: number }>(`SELECT round(min(ST_Distance(c.geom::geography, pt::geography)))::int AS m
    FROM (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS pt) s JOIN coastline c ON c.geom && ST_Expand(pt, $3::float8 / 75) `, [p.lng, p.lat, SEA_KM]);
  return r?.m != null && r.m <= SEA_KM * 1000 ? r.m : null;
}

export async function weatherRoutes(app: FastifyInstance) {
  app.get('/api/parcels/:id/climate', async (req) => {
    const { id } = Id.parse(req.params), p = await place(id);
    const edge = await q<{ x: number; y: number }>('SELECT ST_X(d.geom) AS x, ST_Y(d.geom) AS y FROM parcel, ST_DumpPoints(geom) d WHERE id = $1 LIMIT 2000', [id]);
    const distance_m = await seaDistance(p), sea = distance_m == null ? null : seaAt(p.lat, p.lng);
    return { climate: climateAt(p.lat, p.lng, p.elevation), sea: sea && { ...sea, distance_m: distance_m! }, flood: floodAt([[p.lng, p.lat], ...edge.map((e): [number, number] => [e.x, e.y])]) };
  });
}

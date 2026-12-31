/** Vrijeme i klima čestice: klima je iz datoteke (odmah), a prognoza i zrak dolaze izvana pa imaju svoj odgovor. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one } from '../db.js';
import { notFound } from '../lib/errors.js';
import { limit } from '../lib/limit.js';
import { airAt, climateAt, forecastAt } from '../lib/weather.js';
import { terrainFor } from './insight.js';

const Id = z.object({ id: z.coerce.number().int() });

async function place(id: number) {
  const p = await one<{ lng: number; lat: number }>('SELECT ST_X(pt) AS lng, ST_Y(pt) AS lat FROM (SELECT ST_PointOnSurface(geom) AS pt FROM parcel WHERE id = $1) s', [id]);
  if (!p) throw notFound('Čestica nije pronađena');
  // bez visine (nedostupne visinske pločice) vrijedi visina modela
  const t = await terrainFor(id).catch(() => null) as { elev_min: number; elev_max: number } | null | undefined;
  return { ...p, elevation: t ? Math.max(0, (t.elev_min + t.elev_max) / 2) : null };
}

export async function weatherRoutes(app: FastifyInstance) {
  app.get('/api/parcels/:id/climate', async (req) => {
    const p = await place(Id.parse(req.params).id);
    return { climate: climateAt(p.lat, p.lng, p.elevation) };
  });

  app.get('/api/parcels/:id/weather', async (req) => {
    limit(`weather:${req.ip}`, 60, 10 * 60_000);
    const p = await place(Id.parse(req.params).id);
    const quiet = (what: string) => (e: unknown) => { req.log.warn({ err: e }, what); return null; };
    const [forecast, air] = await Promise.all([forecastAt(p.lat, p.lng, p.elevation).catch(quiet('prognoza')), airAt(p.lat, p.lng).catch(quiet('kvaliteta zraka'))]);
    return { forecast, air };
  });
}

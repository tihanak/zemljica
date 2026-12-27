import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { one, q } from '../db.js';
import { HttpError, badRequest, notFound } from '../lib/errors.js';
import { requireUser } from '../lib/auth.js';

/**
 * Privatna karta kupca (Ivanova "Moja karta" / leads): kupac sprema oglase s drugih stranica,
 * a prodavatelju bez računa može poslati jednokratnu poveznicu da označi točnu česticu i ulaz.
 * Poveznica vrijedi 14 dana, u bazi je samo njezin SHA-256 i nakon odgovora više ne radi.
 */
export const LINK_TTL_DAYS = 14;
export const MAX_LEADS = 200;
export const NEAR_M = 120; // ulaz mora biti najviše toliko od označene čestice

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(24).toString('base64url');

const LeadBody = z.object({
  url: z.string().trim().max(2000).url().refine((u) => /^https?:/i.test(u), 'Samo http(s)').nullish(),
  title: z.string().trim().min(1).max(200),
  place: z.string().trim().max(120).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  lat: z.number().min(-90).max(90).nullish(),
  area_m2: z.number().positive().max(5e8).nullish(),
  price_eur: z.number().positive().max(1e10).nullish(),
  note: z.string().trim().max(2000).nullish(),
});
// polja koja određuju "koji je to oglas": nakon odgovora prodavatelja ostaju zaključana
const IDENTITY = ['url', 'title', 'place', 'lng', 'lat', 'area_m2'] as const;

const SELECT = `SELECT l.id, l.url, l.title, l.place, ST_X(l.pos) AS lng, ST_Y(l.pos) AS lat,
    l.area_m2::float8 AS area_m2, l.price_eur::float8 AS price_eur, l.note, l.created_at, l.updated_at,
    l.linked_at, l.expires_at, l.revoked_at, l.answered_at, l.seen,
    (l.token_hash IS NOT NULL AND l.revoked_at IS NULL AND l.answered_at IS NULL AND l.expires_at > now()) AS link_active,
    l.parcel_id, p.broj, k.name AS ko_name, p.ko_id, ST_X(l.entrance) AS entrance_lng, ST_Y(l.entrance) AS entrance_lat,
    CASE WHEN p.id IS NULL THEN NULL ELSE ST_AsGeoJSON(p.geom, 6)::json END AS parcel_geom
  FROM lead l LEFT JOIN parcel p ON p.id = l.parcel_id LEFT JOIN cadastral_municipality k ON k.id = p.ko_id`;

/** Javni podaci uz poveznicu: što prodavatelj smije vidjeti (bez cijene, bilješke i poveznice oglasa). */
async function byToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound('Poveznica ne postoji');
  const l = await one<{ id: string; title: string; place: string | null; lng: number | null; lat: number | null; area_m2: number | null; expires_at: string; revoked_at: string | null; answered_at: string | null }>(
    `SELECT id, title, place, ST_X(pos) AS lng, ST_Y(pos) AS lat, area_m2::float8 AS area_m2, expires_at, revoked_at, answered_at
     FROM lead WHERE token_hash = $1`, [hash(token)]);
  if (!l) throw notFound('Poveznica ne postoji');
  if (l.revoked_at) throw new HttpError(410, 'Kupac je povukao poveznicu');
  if (l.answered_at) throw new HttpError(410, 'Na ovu poveznicu je već odgovoreno');
  if (new Date(l.expires_at) < new Date()) throw new HttpError(410, 'Poveznica je istekla');
  return l;
}

export async function leadRoutes(app: FastifyInstance) {
  app.get('/api/leads', { preHandler: requireUser }, async (req) => {
    const rows = await q(`${SELECT} WHERE l.user_id = $1 ORDER BY l.created_at DESC`, [req.user.id]);
    return { leads: rows, unread: rows.filter((r: any) => r.answered_at && !r.seen).length, max: MAX_LEADS };
  });

  app.post('/api/leads', { preHandler: requireUser }, async (req) => {
    const b = LeadBody.parse(req.body);
    const n = await one<{ n: number }>('SELECT count(*)::int AS n FROM lead WHERE user_id = $1', [req.user.id]);
    if ((n?.n ?? 0) >= MAX_LEADS) throw badRequest(`Najviše ${MAX_LEADS} spremljenih oglasa`);
    const r = await one<{ id: string }>(
      `INSERT INTO lead (user_id, url, title, place, pos, area_m2, price_eur, note)
       VALUES ($1, $2, $3, $4, CASE WHEN $5::float8 IS NULL OR $6::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5, $6), 4326) END, $7, $8, $9)
       RETURNING id`,
      [req.user.id, b.url ?? null, b.title, b.place ?? null, b.lng ?? null, b.lat ?? null, b.area_m2 ?? null, b.price_eur ?? null, b.note ?? null]);
    return one(`${SELECT} WHERE l.id = $1`, [r!.id]);
  });

  const mine = async (id: string, userId: string) => {
    if (!z.string().uuid().safeParse(id).success) throw notFound('Nema tog oglasa');
    const l = await one<{ id: string; answered_at: string | null; url: string | null; title: string; place: string | null; lng: number | null; lat: number | null; area_m2: number | null }>(
      `SELECT id, answered_at, url, title, place, ST_X(pos) AS lng, ST_Y(pos) AS lat, area_m2::float8 AS area_m2 FROM lead WHERE id = $1 AND user_id = $2`, [id, userId]);
    if (!l) throw notFound('Nema tog oglasa');
    return l;
  };

  app.patch('/api/leads/:id', { preHandler: requireUser }, async (req) => {
    const { id } = req.params as { id: string };
    const cur = await mine(id, req.user.id);
    const b = LeadBody.partial().parse(req.body);
    if (cur.answered_at) {
      const changed = IDENTITY.filter((k) => k in b && (b as any)[k] !== undefined && (b as any)[k] !== (cur as any)[k]);
      if (changed.length) throw new HttpError(409, 'Prodavatelj je već odgovorio: mijenjati se mogu samo cijena i bilješka');
    }
    const next = { ...cur, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) } as any;
    await q(
      `UPDATE lead SET url = $2, title = $3, place = $4,
         pos = CASE WHEN $5::float8 IS NULL OR $6::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5, $6), 4326) END,
         area_m2 = $7, price_eur = COALESCE($8, price_eur), note = COALESCE($9, note), updated_at = now()
       WHERE id = $1`,
      [id, next.url ?? null, next.title, next.place ?? null, next.lng ?? null, next.lat ?? null, next.area_m2 ?? null,
        b.price_eur === undefined ? null : b.price_eur, b.note === undefined ? null : b.note]);
    if (b.price_eur === null) await q('UPDATE lead SET price_eur = NULL WHERE id = $1', [id]);
    if (b.note === null) await q('UPDATE lead SET note = NULL WHERE id = $1', [id]);
    return one(`${SELECT} WHERE l.id = $1`, [id]);
  });

  app.delete('/api/leads/:id', { preHandler: requireUser }, async (req) => {
    const { id } = req.params as { id: string };
    await mine(id, req.user.id);
    await q('DELETE FROM lead WHERE id = $1', [id]);
    return { ok: true };
  });

  /** Nova poveznica za prodavatelja; svaka nova poništava prethodnu. Vraća se samo jednom. */
  app.post('/api/leads/:id/link', { preHandler: requireUser }, async (req) => {
    const { id } = req.params as { id: string };
    const cur = await mine(id, req.user.id);
    if (cur.answered_at) throw new HttpError(409, 'Prodavatelj je već odgovorio');
    const token = newToken();
    const r = await one<{ expires_at: string }>(
      `UPDATE lead SET token_hash = $2, linked_at = now(), expires_at = now() + make_interval(days => $3), revoked_at = NULL
       WHERE id = $1 RETURNING expires_at`, [id, hash(token), LINK_TTL_DAYS]);
    return { token, path: `/odgovor/${token}`, expires_at: r!.expires_at };
  });

  app.post('/api/leads/:id/revoke', { preHandler: requireUser }, async (req) => {
    const { id } = req.params as { id: string };
    await mine(id, req.user.id);
    await q('UPDATE lead SET revoked_at = now() WHERE id = $1 AND token_hash IS NOT NULL AND answered_at IS NULL', [id]);
    return { ok: true };
  });

  app.post('/api/leads/:id/seen', { preHandler: requireUser }, async (req) => {
    const { id } = req.params as { id: string };
    const { seen } = z.object({ seen: z.boolean().default(true) }).parse(req.body ?? {});
    await mine(id, req.user.id);
    await q('UPDATE lead SET seen = $2 WHERE id = $1', [id, seen]);
    return { ok: true };
  });

  // ---- prodavatelj bez računa
  app.get('/api/lead-link/:token', async (req) => {
    const l = await byToken((req.params as { token: string }).token);
    return { title: l.title, place: l.place, lng: l.lng, lat: l.lat, area_m2: l.area_m2, expires_at: l.expires_at, near_m: NEAR_M };
  });

  app.post('/api/lead-link/:token', async (req) => {
    const token = (req.params as { token: string }).token;
    const b = z.object({
      parcel_id: z.coerce.number().int().positive(),
      entrance: z.object({ lng: z.number().min(-180).max(180), lat: z.number().min(-90).max(90) }),
    }).parse(req.body);
    const l = await byToken(token);
    const p = await one<{ d: number }>(
      `SELECT ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography) AS d FROM parcel WHERE id = $1`,
      [b.parcel_id, b.entrance.lng, b.entrance.lat]);
    if (!p) throw badRequest('Nema te čestice');
    if (p.d > NEAR_M) throw badRequest(`Ulaz mora biti najviše ${NEAR_M} m od čestice`);
    // jednokratno: odgovor uspijeva samo ako nitko nije odgovorio u međuvremenu
    const done = await one<{ id: string }>(
      `UPDATE lead SET parcel_id = $2, entrance = ST_SetSRID(ST_MakePoint($3, $4), 4326), answered_at = now(), seen = false, token_hash = NULL
       WHERE id = $1 AND answered_at IS NULL AND revoked_at IS NULL RETURNING id`,
      [l.id, b.parcel_id, b.entrance.lng, b.entrance.lat]);
    if (!done) throw new HttpError(410, 'Na ovu poveznicu je već odgovoreno');
    return { ok: true };
  });
}

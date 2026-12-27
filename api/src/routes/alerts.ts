import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../lib/auth.js';
import { Deal, LandType } from '../lib/land.js';
import { badRequest, notFound } from '../lib/errors.js';

/** Nacrtano područje: zatvoren poligon (lng, lat), najviše 200 točaka. */
const Area = z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(3).max(200);
const SearchInput = z.object({
  name: z.string().trim().min(1, 'Upiši naziv pretrage').max(80),
  area: Area.optional(),
  kind: z.enum(['zemljiste', 'kuca', 'nekretnina']).optional(),
  landUse: z.string().trim().max(60).optional(),
  landType: LandType.optional(),
  deal: Deal.default('prodaja'),
  maxPrice: z.coerce.number().int().positive().optional(),
});

/** 4. Spremljene pretrage s obavijestima i popis obavijesti u aplikaciji. */
export async function alertRoutes(app: FastifyInstance) {
  app.get('/api/searches', { preHandler: requireUser }, async (req) =>
    q(`SELECT id, name, deal, kind, land_use, land_type, max_price, created_at, ST_AsGeoJSON(area, 6)::json AS area,
              (SELECT count(*)::int FROM live_listing l WHERE l.deal = s.deal AND (s.kind IS NULL OR l.kind = s.kind) AND (s.land_type IS NULL OR land_matches(s.land_type, l.land_type)) AND (s.max_price IS NULL OR l.price_eur <= s.max_price)
                 AND EXISTS (SELECT 1 FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id
                   AND (s.area IS NULL OR ST_Intersects(p.geom, s.area)) AND (s.land_use IS NULL OR p.land_use->0->>'name' = s.land_use))) AS matches
       FROM saved_search s WHERE user_id = $1 ORDER BY created_at DESC`, [req.user.id]));

  app.post('/api/searches', { preHandler: requireUser }, async (req) => {
    const b = SearchInput.parse(req.body);
    const [{ n }] = await q<{ n: number }>('SELECT count(*)::int AS n FROM saved_search WHERE user_id = $1', [req.user.id]);
    if (n >= 20) throw badRequest('Najviše 20 spremljenih pretraga');
    const ring = b.area ? [...b.area, b.area[0]] : null;
    const r = await one<{ id: string }>(
      `INSERT INTO saved_search (user_id, name, area, kind, land_use, max_price, land_type, deal)
       VALUES ($1, $2, CASE WHEN $3::text IS NULL THEN NULL ELSE ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($3), 4326)) END, $4, $5, $6, $7, $8) RETURNING id`,
      [req.user.id, b.name, ring ? JSON.stringify({ type: 'Polygon', coordinates: [ring] }) : null, b.kind ?? null, b.landUse ?? null, b.maxPrice ?? null, b.landType ?? null, b.deal]);
    return { id: r!.id };
  });

  app.delete('/api/searches/:id', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const r = await one('DELETE FROM saved_search WHERE id = $1 AND user_id = $2 RETURNING id', [id, req.user.id]);
    if (!r) throw notFound('Pretraga nije pronađena');
    return { ok: true };
  });

  app.get('/api/notifications', { preHandler: requireUser }, async (req) =>
    q(`SELECT n.id, n.kind, n.title, n.listing_id, n.parcel_id, n.read_at, n.created_at
       FROM notification n WHERE n.user_id = $1 ORDER BY n.created_at DESC LIMIT 50`, [req.user.id]));

  app.post('/api/notifications/read', { preHandler: requireUser }, async (req) => {
    await q('UPDATE notification SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
    return { ok: true };
  });
}

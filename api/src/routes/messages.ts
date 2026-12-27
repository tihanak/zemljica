import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { publicName, requireUser } from '../lib/auth.js';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { notify } from '../lib/notify.js';

const Body = z.object({ body: z.string().trim().min(1, 'Poruka je prazna').max(4000) });

/** Razgovori kupca i vlasnika. Nikad se ne otkrivaju e-mail ni telefon. */
export async function messageRoutes(app: FastifyInstance) {
  /** "Pošalji upit vlasniku": otvara (ili nastavlja) razgovor za javni oglas. */
  app.post('/api/listings/:id/inquiries', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { body } = Body.parse(req.body);
    const l = await one('SELECT id, owner_id, title FROM live_listing WHERE id = $1', [id]);
    if (!l) throw notFound('Oglas nije aktivan');
    if (l.owner_id === req.user.id) throw badRequest('Ne možeš poslati upit za vlastiti oglas');
    // 7. Zaštita vlasnika: ista poruka na mnogo oglasa u jednom danu (agencije, prevaranti) se blokira.
    const same = await one<{ n: number }>(
      `SELECT count(DISTINCT c.listing_id)::int AS n FROM message m JOIN conversation c ON c.id = m.conversation_id
       WHERE m.sender_id = $1 AND m.body = $2 AND m.created_at > now() - interval '24 hours' AND c.listing_id <> $3`,
      [req.user.id, body, id]);
    if ((same?.n ?? 0) >= 3) throw new HttpError(429, 'Istu poruku već si poslao na više oglasa danas. Napiši poruku za ovu zemljicu.');
    const convId = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO conversation (listing_id, buyer_id) VALUES ($1, $2)
         ON CONFLICT (listing_id, buyer_id) DO UPDATE SET listing_id = EXCLUDED.listing_id RETURNING id`,
        [id, req.user.id],
      );
      await c.query('INSERT INTO message (conversation_id, sender_id, body) VALUES ($1, $2, $3)', [r.rows[0].id, req.user.id, body]);
      return r.rows[0].id as string;
    });
    notify(l.owner_id, `Novi upit za oglas "${l.title}"`);
    return { conversationId: convId };
  });

  app.get('/api/conversations', { preHandler: requireUser }, async (req) => {
    const rows = await q(
      `SELECT c.id, c.listing_id, c.parcel_id, c.private, c.ended_at, c.title AS listing_title, c.price_eur, c.land_type, c.deal,
              (c.owner_id = $1) AS i_am_owner,
              CASE WHEN c.owner_id = $1 THEN bu.display_name ELSE ow.display_name END AS other_name,
              c.parcel_broj,
              last.body AS last_body, last.created_at AS last_at,
              (SELECT count(*)::int FROM message m WHERE m.conversation_id = c.id AND m.sender_id <> $1 AND m.read_at IS NULL) AS unread,
              last.sender_id AS last_sender,
              -- 7. Rok za odgovor: vlasnik vidi do kada bi trebao odgovoriti (48 sati od kupčeve poruke)
              CASE WHEN c.owner_id = $1 AND last.sender_id <> $1 THEN last.created_at + interval '48 hours' END AS reply_due
       FROM conversation_v c
       JOIN app_user bu ON bu.id = c.buyer_id
       JOIN app_user ow ON ow.id = c.owner_id
       JOIN LATERAL (SELECT body, created_at, sender_id FROM message m WHERE m.conversation_id = c.id ORDER BY created_at DESC LIMIT 1) last ON true
       WHERE c.buyer_id = $1 OR c.owner_id = $1
       ORDER BY last.created_at DESC`,
      [req.user.id],
    );
    return rows.map(({ last_sender, ...r }) => ({ ...r, other_name: publicName(r.other_name) }));
  });

  /** Sudionik razgovora (kupac ili vlasnik), s oglasom ili bez njega. */
  async function participant(convId: string, userId: string) {
    const c = await one(
      `SELECT c.*, c.title AS listing_title, bu.display_name AS buyer_name, ow.display_name AS owner_name,
              EXISTS (SELECT 1 FROM user_block b WHERE (b.user_id = c.owner_id AND b.blocked_id = c.buyer_id) OR (b.user_id = c.buyer_id AND b.blocked_id = c.owner_id)) AS blocked,
              EXISTS (SELECT 1 FROM user_block b WHERE b.user_id = $2 AND b.blocked_id = CASE WHEN c.owner_id = $2 THEN c.buyer_id ELSE c.owner_id END) AS i_blocked
       FROM conversation_v c
       JOIN app_user bu ON bu.id = c.buyer_id JOIN app_user ow ON ow.id = c.owner_id
       WHERE c.id = $1`,
      [convId, userId],
    );
    if (!c) throw notFound('Razgovor nije pronađen');
    if (c.buyer_id !== userId && c.owner_id !== userId) throw forbidden();
    return c;
  }

  app.get('/api/conversations/:id', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await participant(id, req.user.id);
    await q('UPDATE message SET read_at = now() WHERE conversation_id = $1 AND sender_id <> $2 AND read_at IS NULL', [id, req.user.id]);
    const messages = await q(
      `SELECT id, body, created_at, read_at, (sender_id = $2) AS mine FROM message WHERE conversation_id = $1 ORDER BY created_at`,
      [id, req.user.id],
    );
    const iAmOwner = c.owner_id === req.user.id;
    return {
      id: c.id,
      listing_id: c.listing_id,
      listing_title: c.listing_title,
      price_eur: c.price_eur,
      land_type: c.land_type,
      deal: c.deal,
      parcel_id: c.parcel_id,
      parcel_broj: c.parcel_broj,
      private: c.private,
      ended_at: c.ended_at,
      blocked: c.blocked,
      i_blocked: c.i_blocked,
      i_am_owner: iAmOwner,
      other_name: publicName(iAmOwner ? c.buyer_name : c.owner_name),
      messages,
    };
  });

  app.post('/api/conversations/:id/messages', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { body } = Body.parse(req.body);
    const c = await participant(id, req.user.id);
    if (c.blocked) throw forbidden('Razgovor je blokiran');
    if (c.ended_at) throw badRequest('Razgovor je završen');
    const m = await one(
      'INSERT INTO message (conversation_id, sender_id, body) VALUES ($1, $2, $3) RETURNING id, body, created_at, read_at, true AS mine',
      [id, req.user.id, body],
    );
    notify(c.owner_id === req.user.id ? c.buyer_id : c.owner_id, `Nova poruka: "${c.listing_title}"`);
    return m;
  });

  // Spremljene čestice
  app.get('/api/favorites', { preHandler: requireUser }, async (req) =>
    q(
      `SELECT p.id, p.broj, p.area_m2, k.name AS ko_name,
              ST_X(ST_PointOnSurface(p.geom)) AS lng, ST_Y(ST_PointOnSurface(p.geom)) AS lat,
              ST_AsGeoJSON(p.geom, 7)::json AS geometry, l.price_eur, l.land_type, l.deal, l.owner_name
       FROM favorite f JOIN parcel p ON p.id = f.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id
       LEFT JOIN LATERAL (SELECT ll.price_eur, ll.land_type, ll.deal, u.display_name AS owner_name
         FROM live_listing ll JOIN listing_parcel lp ON lp.listing_id = ll.id JOIN app_user u ON u.id = ll.owner_id WHERE lp.parcel_id = p.id ORDER BY ll.deal DESC, ll.price_eur LIMIT 1) l ON true
       WHERE f.user_id = $1 ORDER BY f.created_at DESC`,
      [req.user.id],
    ).then((rows) => rows.map((r) => ({ ...r, owner_name: r.owner_name && publicName(r.owner_name) }))),
  );
  app.put('/api/favorites/:parcelId', { preHandler: requireUser }, async (req) => {
    const { parcelId } = z.object({ parcelId: z.coerce.number().int() }).parse(req.params);
    await q('INSERT INTO favorite (user_id, parcel_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user.id, parcelId]);
    return { ok: true };
  });
  app.delete('/api/favorites/:parcelId', { preHandler: requireUser }, async (req) => {
    const { parcelId } = z.object({ parcelId: z.coerce.number().int() }).parse(req.params);
    await q('DELETE FROM favorite WHERE user_id = $1 AND parcel_id = $2', [req.user.id, parcelId]);
    return { ok: true };
  });
}

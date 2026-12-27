import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { q, one } from '../db.js';
import { config } from '../config.js';
import { requireAdmin } from '../lib/auth.js';
import { badRequest, notFound } from '../lib/errors.js';
import { notify } from '../lib/notify.js';
import { listingLive, parcelTaken } from '../lib/events.js';
import { listingView } from './listings.js';

/**
 * Naknadna provjera vlasništva. Administrator ime iz oglasa usporedi s javnom zemljišnom knjigom
 * (oss.uredjenazemlja.hr): poklapanje samo zapiše, a oznaku "provjereni vlasnik" daje tek uz osobnu.
 */
export async function adminRoutes(app: FastifyInstance) {
  /** Red za provjeru: prvo prijavljeni, zatim poslane osobne, zatim novi oglasi bez usporedbe imena. */
  app.get('/api/admin/reviews', { preHandler: requireAdmin }, async () => {
    const rows = await q<{ id: string }>(
      `SELECT l.id FROM listing l
       LEFT JOIN LATERAL (SELECT count(*) AS n FROM listing_report r WHERE r.listing_id = l.id AND r.closed_at IS NULL) r ON true
       WHERE (l.status IN ('approved', 'paused') AND (r.n > 0 OR (l.verified_at IS NULL AND (l.id_sent_at IS NOT NULL OR l.name_match_at IS NULL))))
          OR l.status = 'pending_review'
       ORDER BY r.n > 0 DESC, l.status = 'pending_review' OR l.id_sent_at IS NOT NULL DESC, l.updated_at`);
    const out = [];
    for (const r of rows) {
      const v = await listingView(r.id);
      const owner = await one('SELECT display_name, email, phone FROM app_user WHERE id = $1', [v.owner_id]);
      const reports = await q('SELECT id, reason, note, contact, created_at FROM listing_report WHERE listing_id = $1 AND closed_at IS NULL ORDER BY created_at', [r.id]);
      out.push({ ...v, owner, reports });
    }
    return out;
  });

  /** Ime se poklapa sa zemljišnom knjigom: oglas ostaje vidljiv, ali bez oznake provjerenog vlasnika. */
  app.post('/api/admin/listings/:id/name-match', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const r = await one(`UPDATE listing SET name_match_at = now() WHERE id = $1 AND status IN ('approved', 'paused') RETURNING id`, [id]);
    if (!r) throw notFound('Oglas nije pronađen');
    return listingView(id);
  });

  /** Prijave su pregledane i oglas ostaje. */
  app.post('/api/admin/listings/:id/reports/close', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await closeReports(id);
    return { ok: true };
  });

  app.get('/api/admin/documents/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const d = await one('SELECT * FROM verification_document WHERE id = $1', [id]);
    if (!d) throw notFound('Dokument nije pronađen');
    const root = path.resolve(config.uploadDir);
    if (!path.resolve(d.stored_path).startsWith(root)) throw notFound();
    reply.header('Content-Type', d.mime_type);
    reply.header('Content-Disposition', `inline; filename="${encodeURIComponent(d.file_name)}"`);
    reply.header('Cache-Control', 'private, no-store');
    return reply.send(createReadStream(d.stored_path));
  });

  /** `approve`: osobna i vlasništvo su u redu. Inače se oglas skriva dok vlasnik ne pošalje osobnu. */
  app.post('/api/admin/listings/:id/decision', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { approve, note } = z.object({ approve: z.boolean(), note: z.string().trim().max(1000).optional() }).parse(req.body);
    const l = await one('SELECT * FROM listing WHERE id = $1', [id]);
    if (!l) throw notFound('Oglas nije pronađen');
    if (!['pending_review', 'approved', 'paused'].includes(l.status)) throw badRequest('Oglas nije na čekanju za provjeru');
    if (!approve && !note) throw badRequest('Upiši razlog, vidi ga vlasnik');
    const hidden = l.status === 'pending_review';
    if (approve) {
      if (!hidden && !l.id_sent_at) throw badRequest('Vlasnik još nije poslao osobnu iskaznicu');
      const parcels = (await q<{ parcel_id: number }>('SELECT parcel_id FROM listing_parcel WHERE listing_id = $1', [id])).map((r) => r.parcel_id);
      const taken = await parcelTaken(parcels, l.deal, id, l.unit_label);
      if (taken) throw badRequest(`Čestica ${taken} već ima aktivan oglas drugog vlasnika`);
      await q(
        `UPDATE listing SET status = CASE WHEN $2 THEN 'approved' ELSE status END, verified_at = now(), review_note = NULL, id_sent_at = NULL,
                confirmed_at = CASE WHEN $2 THEN now() ELSE confirmed_at END, updated_at = now() WHERE id = $1`, [id, hidden]);
    } else {
      await q(
        `UPDATE listing SET status = 'rejected', verified_at = NULL, name_match_at = NULL, id_sent_at = NULL, review_note = $2, updated_at = now() WHERE id = $1`, [id, note]);
    }
    await closeReports(id);
    notify(l.owner_id, approve ? `Oglas "${l.title}" ima oznaku provjerenog vlasnika` : `Oglas "${l.title}" je skriven dok ne pošalješ osobnu iskaznicu`, { kind: 'review', listingId: id });
    if (approve && hidden) await listingLive(id);
    return listingView(id);
  });
}

const closeReports = (id: string) => q('UPDATE listing_report SET closed_at = now() WHERE listing_id = $1 AND closed_at IS NULL', [id]);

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
 * Ručna provjera vlasništva: administrator usporedi ime s osobne, broj ZK čestice
 * i udio vlasništva, te javno provjeri izvadak na OSS-u (oss.uredjenazemlja.hr).
 */
export async function adminRoutes(app: FastifyInstance) {
  app.get('/api/admin/reviews', { preHandler: requireAdmin }, async () => {
    const rows = await q<{ id: string }>(`SELECT id FROM listing WHERE status = 'pending_review' ORDER BY updated_at`);
    const out = [];
    for (const r of rows) {
      const v = await listingView(r.id);
      const owner = await one('SELECT display_name, email FROM app_user WHERE id = $1', [v.owner_id]);
      out.push({ ...v, owner });
    }
    return out;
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

  app.post('/api/admin/listings/:id/decision', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { approve, note } = z.object({ approve: z.boolean(), note: z.string().trim().max(1000).optional() }).parse(req.body);
    const l = await one('SELECT * FROM listing WHERE id = $1', [id]);
    if (!l) throw notFound('Oglas nije pronađen');
    if (l.status !== 'pending_review') throw badRequest('Oglas nije na čekanju za provjeru');
    if (!approve && !note) throw badRequest('Upiši razlog odbijanja');
    if (approve) {
      const parcels = (await q<{ parcel_id: number }>('SELECT parcel_id FROM listing_parcel WHERE listing_id = $1', [id])).map((r) => r.parcel_id);
      const taken = await parcelTaken(parcels, l.deal, id, l.unit_label);
      if (taken) throw badRequest(`Čestica ${taken} već ima aktivan oglas drugog vlasnika`);
    }
    await q(
      `UPDATE listing SET status = $2, review_note = $3, verified_at = CASE WHEN $2 = 'approved' THEN now() ELSE NULL END,
              confirmed_at = CASE WHEN $2 = 'approved' THEN now() ELSE confirmed_at END, updated_at = now() WHERE id = $1`,
      [id, approve ? 'approved' : 'rejected', note ?? null],
    );
    notify(l.owner_id, approve ? `Oglas "${l.title}" je odobren i vidljiv na karti` : `Oglas "${l.title}" treba doradu`, { kind: 'review', listingId: id });
    if (approve) await listingLive(id);
    return listingView(id);
  });
}

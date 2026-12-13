import { q } from '../db.js';

/**
 * Obavijesti: zapis u aplikaciji (Spremljeno → Obavijesti) + log.
 * E-mail i push (npr. Postmark/SES, Web Push) kasnije čitaju isti zapis.
 */
export function notify(userId: string, title: string, extra: { kind?: string; listingId?: string; parcelId?: number } = {}) {
  console.log(`[obavijest] korisnik ${userId}: ${title}`);
  q('INSERT INTO notification (user_id, kind, title, listing_id, parcel_id) VALUES ($1, $2, $3, $4, $5)',
    [userId, extra.kind ?? 'info', title, extra.listingId ?? null, extra.parcelId ?? null]).catch((e) => console.error('[obavijest] nije spremljena', e.message));
}

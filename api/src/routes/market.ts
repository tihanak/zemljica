import { assertTradable } from '../lib/publicAssets.js';
/**
 * Tržište (prema Ivanovoj Zemljici): moje zemljište, javna oznaka "otvoren za prodaju",
 * privatni zahtjevi kupaca i upiti, anonimna potražnja, ponude i protuponude,
 * blokiranje i prijave, karta potražnje.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { publicName, requireAdmin, requireUser } from '../lib/auth.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { LandType, MIN_PRICE, priceText, type Deal } from '../lib/land.js';
import { notify } from '../lib/notify.js';
import { publicMarkLive } from '../lib/events.js';

/** Potražnja se pokazuje tek kad je barem toliko ljudi, i to samo kao raspon. */
export const DEMAND_MIN = 3;
export function demandRange(n: number): string | null {
  if (n < DEMAND_MIN) return null;
  if (n <= 5) return '3–5';
  if (n <= 10) return '6–10';
  if (n <= 20) return '11–20';
  return '20+';
}
/** Najviše poruka i ponuda koje idu uz prijavu moderatorima. */
const EVIDENCE = { messages: 50, offers: 30 };

/** Odgovara li čestica (p) uz moje zemljište (ol) zahtjevu kupca (r). */
const MATCH_SQL = `
  NOT r.paused
  AND (r.area IS NULL OR ST_Intersects(ST_PointOnSurface(p.geom), r.area))
  AND (r.ko_id IS NULL OR p.ko_id = r.ko_id)
  AND (r.min_area_m2 IS NULL OR p.area_m2 >= r.min_area_m2)
  AND (r.max_area_m2 IS NULL OR p.area_m2 <= r.max_area_m2)
  AND (r.land_type IS NULL OR land_matches(r.land_type, land_type_for('zemljiste', p.land_use->0->>'name')))`;
/** Isto za javni oglas (l): vrsta je ona iz oglasa, a stan se mjeri svojom površinom, ne česticom. */
const LISTING_MATCH_SQL = MATCH_SQL.replace('NOT r.paused', 'true')
  .replaceAll('p.area_m2', 'listing_area(l.land_type, l.property, p.area_m2)')
  .replace("land_type_for('zemljiste', p.land_use->0->>'name')", 'l.land_type');
/** Ista provjera uz najnižu cijenu vlasnika (privatno: kupac je nikad ne vidi, samo odluči hoće li se čestica pokazati). */
const PRICE_SQL = `(r.budget_eur IS NULL OR ol.min_price_eur IS NULL OR ol.min_price_eur <= r.budget_eur)`;

const Land = z.object({
  mode: z.enum(['curious', 'private', 'public']),
  minPriceEur: z.number().int().positive().max(100_000_000).nullable().optional(),
  exchange: z.boolean().optional(),
});
const Request = z.object({
  name: z.string().trim().min(1).max(120),
  area: z.array(z.tuple([z.number(), z.number()])).min(3).max(200).optional(),
  koId: z.number().int().optional(),
  minAreaM2: z.number().int().positive().optional(),
  maxAreaM2: z.number().int().positive().optional(),
  budgetEur: z.number().int().positive().optional(),
  landType: LandType.optional(),
  note: z.string().trim().max(1000).optional(),
  includePrivate: z.boolean().default(true),
  shareDemand: z.boolean().default(true),
}).refine((r) => r.area || r.koId, 'Odaberi područje ili katastarsku općinu');
const ringWkt = (pts: [number, number][]) => {
  const ring = [...pts, pts[0]];
  return `POLYGON((${ring.map(([x, y]) => `${x} ${y}`).join(',')}))`;
};

async function conversationFor(id: string, userId: string) {
  const c = await one<{ id: string; owner_id: string; buyer_id: string; title: string; ended_at: string | null; parcel_id: number | null; deal: string; land_type: string }>(
    'SELECT id, owner_id, buyer_id, title, ended_at, parcel_id, deal, land_type FROM conversation_v WHERE id = $1', [id]);
  if (!c) throw notFound('Razgovor nije pronađen');
  if (c.owner_id !== userId && c.buyer_id !== userId) throw forbidden();
  return { ...c, other: c.owner_id === userId ? c.buyer_id : c.owner_id };
}
const blockedBetween = async (a: string, b: string) =>
  !!(await one('SELECT 1 FROM user_block WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1)', [a, b]));

export async function marketRoutes(app: FastifyInstance) {
  // ---------------- moje zemljište ----------------
  app.get('/api/land', { preHandler: requireUser }, async (req) => {
    const rows = await q<any>(
      `SELECT ol.id, ol.parcel_id, ol.mode, ol.min_price_eur, ol.exchange, ol.created_at, p.broj, p.area_m2, k.name AS ko_name,
              p.land_use->0->>'name' AS use, ST_AsGeoJSON(p.geom, 7)::json AS geometry,
              (SELECT count(*)::int FROM parcel_interest i WHERE i.parcel_id = p.id AND i.user_id <> $1) AS interested,
              (SELECT count(DISTINCT r.user_id)::int FROM buyer_request r WHERE r.share_demand AND r.user_id <> $1 AND ${MATCH_SQL}) AS demand,
              (SELECT count(*)::int FROM private_inquiry pi WHERE pi.owner_land_id = ol.id AND pi.status = 'pending') AS pending
       FROM owner_land ol JOIN parcel p ON p.id = ol.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id
       WHERE ol.user_id = $1 ORDER BY ol.created_at DESC`, [req.user.id]);
    return rows.map(({ demand, ...r }) => ({ ...r, demand: demandRange(demand) }));
  });

  app.put('/api/land/:parcelId', { preHandler: requireUser }, async (req) => {
    const { parcelId } = z.object({ parcelId: z.coerce.number().int() }).parse(req.params);
    const b = Land.parse(req.body);
    if (!(await one('SELECT 1 FROM parcel WHERE id = $1', [parcelId]))) throw notFound('Čestica nije pronađena');
    if (b.mode !== 'curious') await assertTradable([parcelId]);
    const before = await one<{ mode: string }>('SELECT mode FROM owner_land WHERE user_id = $1 AND parcel_id = $2', [req.user.id, parcelId]);
    const row = await one<{ id: string }>(
      `INSERT INTO owner_land (user_id, parcel_id, mode, min_price_eur, exchange) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, parcel_id) DO UPDATE SET mode = EXCLUDED.mode, min_price_eur = EXCLUDED.min_price_eur, exchange = EXCLUDED.exchange, updated_at = now()
       RETURNING id`, [req.user.id, parcelId, b.mode, b.minPriceEur ?? null, b.exchange ?? false]);
    // tko ne prima više privatne ponude, zatvara i otvorene privatne upite
    if (b.mode === 'curious') await q(`UPDATE private_inquiry SET status = 'declined' WHERE owner_land_id = $1 AND status = 'pending'`, [row!.id]);
    if (b.mode === 'public' && before?.mode !== 'public') publicMarkLive(row!.id).catch((e) => console.error('[obavijest]', e.message));
    return { id: row!.id, mode: b.mode };
  });

  /** Uklanjanje zemljišta zatvara i povezane privatne pregovore. */
  app.delete('/api/land/:parcelId', { preHandler: requireUser }, async (req) => {
    const { parcelId } = z.object({ parcelId: z.coerce.number().int() }).parse(req.params);
    await tx(async (c) => {
      await c.query(`UPDATE conversation SET ended_at = now() WHERE parcel_id = $1 AND owner_id = $2 AND listing_id IS NULL AND private AND ended_at IS NULL`, [parcelId, req.user.id]);
      await c.query('DELETE FROM owner_land WHERE user_id = $1 AND parcel_id = $2', [req.user.id, parcelId]);
    });
    return { ok: true };
  });

  /** Anonimna potražnja za mojom česticom: raspon tek od tri osobe i kretanje kroz 30 dana. */
  app.get('/api/land/:parcelId/demand', { preHandler: requireUser }, async (req) => {
    const { parcelId } = z.object({ parcelId: z.coerce.number().int() }).parse(req.params);
    const d = await one<{ total: number; recent: number; before: number; interested: number }>(
      `SELECT count(DISTINCT r.user_id)::int AS total,
              count(DISTINCT r.user_id) FILTER (WHERE r.created_at > now() - interval '30 days')::int AS recent,
              count(DISTINCT r.user_id) FILTER (WHERE r.created_at BETWEEN now() - interval '60 days' AND now() - interval '30 days')::int AS before,
              (SELECT count(*)::int FROM parcel_interest i WHERE i.parcel_id = $1 AND i.user_id <> $2) AS interested
       FROM parcel p JOIN buyer_request r ON r.share_demand AND r.user_id <> $2 AND ${MATCH_SQL}
       WHERE p.id = $1`, [parcelId, req.user.id]);
    const interested = d?.interested ?? (await one<{ n: number }>('SELECT count(*)::int AS n FROM parcel_interest WHERE parcel_id = $1 AND user_id <> $2', [parcelId, req.user.id]))?.n ?? 0;
    const trend = d && d.recent >= DEMAND_MIN && d.before >= DEMAND_MIN ? (d.recent > d.before ? 'up' : d.recent < d.before ? 'down' : 'flat') : null;
    return { requests: demandRange(d?.total ?? 0), trend, interested };
  });

  /** Kupac piše vlasniku koji je javno otvoren za prodaju (bez oglasa). */
  app.post('/api/land/:id/contact', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { body } = z.object({ body: z.string().trim().min(1, 'Poruka je prazna').max(4000) }).parse(req.body);
    const ol = await one<{ user_id: string; parcel_id: number; broj: string }>(
      `SELECT ol.user_id, ol.parcel_id, p.broj FROM owner_land ol JOIN parcel p ON p.id = ol.parcel_id WHERE ol.id = $1 AND ol.mode = 'public'`, [id]);
    if (!ol) throw notFound('Vlasnik više nije otvoren za prodaju');
    if (ol.user_id === req.user.id) throw badRequest('Ne možeš pisati sam sebi');
    if (await blockedBetween(ol.user_id, req.user.id)) throw forbidden('Ne možeš pisati ovom korisniku');
    const convId = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO conversation (parcel_id, owner_id, buyer_id) VALUES ($1, $2, $3)
         ON CONFLICT (parcel_id, owner_id, buyer_id) WHERE listing_id IS NULL DO UPDATE SET ended_at = NULL RETURNING id`, [ol.parcel_id, ol.user_id, req.user.id]);
      await c.query('INSERT INTO message (conversation_id, sender_id, body) VALUES ($1, $2, $3)', [r.rows[0].id, req.user.id, body]);
      return r.rows[0].id as string;
    });
    notify(ol.user_id, `Nova poruka za k.č. ${ol.broj}`, { kind: 'message', parcelId: ol.parcel_id });
    return { conversationId: convId };
  });

  // ---------------- zahtjevi kupaca ----------------
  const requestView = `SELECT r.id, r.name, r.ko_id, k.name AS ko_name, r.min_area_m2, r.max_area_m2, r.budget_eur, r.land_type, r.note,
                              r.include_private, r.share_demand, r.paused, r.created_at, ST_AsGeoJSON(r.area, 7)::json AS area
                       FROM buyer_request r LEFT JOIN cadastral_municipality k ON k.id = r.ko_id`;
  app.get('/api/requests', { preHandler: requireUser }, async (req) =>
    q(`${requestView} WHERE r.user_id = $1 ORDER BY r.created_at DESC`, [req.user.id]));

  app.post('/api/requests', { preHandler: requireUser }, async (req) => {
    const b = Request.parse(req.body);
    if (b.minAreaM2 && b.maxAreaM2 && b.minAreaM2 > b.maxAreaM2) throw badRequest('Najmanja površina je veća od najveće');
    const r = await one<{ id: string }>(
      `INSERT INTO buyer_request (user_id, name, area, ko_id, min_area_m2, max_area_m2, budget_eur, land_type, note, include_private, share_demand)
       VALUES ($1, $2, CASE WHEN $3::text IS NULL THEN NULL ELSE ST_MakeValid(ST_GeomFromText($3, 4326)) END, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [req.user.id, b.name, b.area ? ringWkt(b.area) : null, b.koId ?? null, b.minAreaM2 ?? null, b.maxAreaM2 ?? null, b.budgetEur ?? null, b.landType ?? null, b.note ?? '', b.includePrivate, b.shareDemand]);
    return one(`${requestView} WHERE r.id = $1`, [r!.id]);
  });

  /** Pauza zadržava prihvaćene pregovore; promjena postavki ne briše upite. */
  app.patch('/api/requests/:id', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = z.object({ paused: z.boolean().optional(), shareDemand: z.boolean().optional(), includePrivate: z.boolean().optional(), budgetEur: z.number().int().positive().nullable().optional() }).parse(req.body);
    const r = await one(
      `UPDATE buyer_request SET paused = coalesce($3, paused), share_demand = coalesce($4, share_demand), include_private = coalesce($5, include_private),
              budget_eur = CASE WHEN $6::boolean THEN $7 ELSE budget_eur END
       WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, req.user.id, b.paused ?? null, b.shareDemand ?? null, b.includePrivate ?? null, b.budgetEur !== undefined, b.budgetEur ?? null]);
    if (!r) throw notFound('Zahtjev nije pronađen');
    return one(`${requestView} WHERE r.id = $1`, [id]);
  });

  /** Povlačenje briše zahtjev i povezane upite; ranije poruke i ponude ostaju sudionicima. */
  app.delete('/api/requests/:id', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const r = await one('DELETE FROM buyer_request WHERE id = $1 AND user_id = $2 RETURNING id', [id, req.user.id]);
    if (!r) throw notFound('Zahtjev nije pronađen');
    return { ok: true };
  });

  /**
   * Što odgovara zahtjevu: javni oglasi i javne oznake (s brojem čestice) te privatne prilike
   * (samo k.o., približna površina i vrsta, bez broja čestice i točnog mjesta).
   */
  app.get('/api/requests/:id/matches', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const r0 = await one<{ include_private: boolean; budget_eur: number | null }>('SELECT include_private, budget_eur FROM buyer_request WHERE id = $1 AND user_id = $2', [id, req.user.id]);
    if (!r0) throw notFound('Zahtjev nije pronađen');
    const listings = await q(
      `SELECT DISTINCT ON (l.id) l.id, l.title, l.price_eur, l.land_type, p.id AS parcel_id, p.broj, k.name AS ko_name
       FROM buyer_request r, live_listing l JOIN listing_parcel lp ON lp.listing_id = l.id JOIN parcel p ON p.id = lp.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id
       WHERE r.id = $1 AND l.owner_id <> r.user_id AND l.deal = 'prodaja' AND (r.budget_eur IS NULL OR l.price_eur <= r.budget_eur)
         AND ${LISTING_MATCH_SQL} LIMIT 100`, [id]);
    const marks = await q(
      `SELECT ol.id AS land_id, p.id AS parcel_id, p.broj, p.area_m2, k.name AS ko_name, u.display_name AS owner_name, ol.exchange
       FROM buyer_request r, owner_land ol JOIN parcel p ON p.id = ol.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id JOIN app_user u ON u.id = ol.user_id
       WHERE r.id = $1 AND ol.mode = 'public' AND ol.user_id <> r.user_id AND ${MATCH_SQL.replace('NOT r.paused', 'true')}
         AND NOT EXISTS (SELECT 1 FROM live_listing l JOIN listing_parcel lp ON lp.listing_id = l.id WHERE lp.parcel_id = p.id AND l.deal = 'prodaja') LIMIT 100`, [id]);
    const priv = r0.include_private ? await q(
      `SELECT ol.id AS land_id, k.name AS ko_name, (round(p.area_m2 / 50) * 50)::int AS approx_area_m2,
              land_type_for('zemljiste', p.land_use->0->>'name') AS land_type, ol.exchange,
              pi.status AS inquiry_status, pi.conversation_id
       FROM buyer_request r, owner_land ol JOIN parcel p ON p.id = ol.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id
       LEFT JOIN private_inquiry pi ON pi.owner_land_id = ol.id AND pi.request_id = $1
       WHERE r.id = $1 AND ol.mode = 'private' AND ol.user_id <> r.user_id AND ${MATCH_SQL.replace('NOT r.paused', 'true')} AND ${PRICE_SQL}
         AND NOT EXISTS (SELECT 1 FROM user_block b WHERE (b.user_id = ol.user_id AND b.blocked_id = r.user_id) OR (b.user_id = r.user_id AND b.blocked_id = ol.user_id))
       ORDER BY ol.created_at LIMIT 100`, [id]) : [];
    return { listings, marks: marks.map((m: any) => ({ ...m, owner_name: publicName(m.owner_name) })), private: priv };
  });

  /** Kupac pošalje interes za privatnu priliku: vlasnik vidi bilješku i raspon budžeta. */
  app.post('/api/requests/:id/matches/:landId/interest', { preHandler: requireUser }, async (req) => {
    const { id, landId } = z.object({ id: z.string().uuid(), landId: z.string().uuid() }).parse(req.params);
    const b = z.object({ note: z.string().trim().max(1000).default(''), budgetFrom: z.number().int().positive().optional(), budgetTo: z.number().int().positive().optional() }).parse(req.body);
    const ok = await one<{ owner: string; broj: string; parcel_id: number }>(
      `SELECT ol.user_id AS owner, p.broj, p.id AS parcel_id FROM buyer_request r, owner_land ol JOIN parcel p ON p.id = ol.parcel_id
       WHERE r.id = $1 AND r.user_id = $3 AND ol.id = $2 AND ol.mode = 'private' AND ol.user_id <> r.user_id AND ${MATCH_SQL} AND ${PRICE_SQL}`, [id, landId, req.user.id]);
    if (!ok) throw notFound('Ova prilika više ne odgovara zahtjevu');
    if (await blockedBetween(ok.owner, req.user.id)) throw forbidden('Ne možeš pisati ovom korisniku');
    const row = await one<{ id: string }>(
      `INSERT INTO private_inquiry (request_id, owner_land_id, note, budget_from, budget_to) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (request_id, owner_land_id) DO NOTHING RETURNING id`, [id, landId, b.note, b.budgetFrom ?? null, b.budgetTo ?? null]);
    if (!row) throw new HttpError(409, 'Interes je već poslan');
    notify(ok.owner, `Kupac se zanima za tvoju česticu k.č. ${ok.broj} (privatno)`, { kind: 'private_inquiry', parcelId: ok.parcel_id });
    return { id: row.id, status: 'pending' };
  });

  /** Vlasnik: primljeni privatni upiti. */
  app.get('/api/inquiries', { preHandler: requireUser }, async (req) =>
    (await q<any>(
      `SELECT pi.id, pi.note, pi.budget_from, pi.budget_to, pi.status, pi.conversation_id, pi.created_at, p.id AS parcel_id, p.broj, k.name AS ko_name,
              u.display_name AS buyer_name, r.land_type, r.min_area_m2, r.max_area_m2
       FROM private_inquiry pi JOIN owner_land ol ON ol.id = pi.owner_land_id JOIN parcel p ON p.id = ol.parcel_id
       JOIN cadastral_municipality k ON k.id = p.ko_id JOIN buyer_request r ON r.id = pi.request_id JOIN app_user u ON u.id = r.user_id
       WHERE ol.user_id = $1 ORDER BY pi.created_at DESC LIMIT 200`, [req.user.id])).map((r) => ({ ...r, buyer_name: publicName(r.buyer_name) })));

  /** Prihvaćanje otvara privatni razgovor (dijele se samo nadimci); odbijanje ga ne otvara. */
  app.post('/api/inquiries/:id/:action', { preHandler: requireUser }, async (req) => {
    const { id, action } = z.object({ id: z.string().uuid(), action: z.enum(['accept', 'decline']) }).parse(req.params);
    const pi = await one<{ id: string; status: string; note: string; budget_from: number | null; budget_to: number | null; owner: string; buyer: string; parcel_id: number; broj: string }>(
      `SELECT pi.id, pi.status, pi.note, pi.budget_from, pi.budget_to, ol.user_id AS owner, r.user_id AS buyer, p.id AS parcel_id, p.broj
       FROM private_inquiry pi JOIN owner_land ol ON ol.id = pi.owner_land_id JOIN buyer_request r ON r.id = pi.request_id JOIN parcel p ON p.id = ol.parcel_id
       WHERE pi.id = $1`, [id]);
    if (!pi || pi.owner !== req.user.id) throw notFound('Upit nije pronađen');
    if (pi.status !== 'pending') throw badRequest('Na upit je već odgovoreno');
    if (action === 'decline') {
      await q(`UPDATE private_inquiry SET status = 'declined' WHERE id = $1`, [id]);
      notify(pi.buyer, 'Vlasnik je odbio privatni upit', { kind: 'private_inquiry' });
      return { status: 'declined' };
    }
    const convId = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO conversation (parcel_id, owner_id, buyer_id, private) VALUES ($1, $2, $3, true)
         ON CONFLICT (parcel_id, owner_id, buyer_id) WHERE listing_id IS NULL DO UPDATE SET private = true, ended_at = NULL RETURNING id`, [pi.parcel_id, pi.owner, pi.buyer]);
      const budget = pi.budget_from || pi.budget_to ? `\n\nBudžet: ${[pi.budget_from, pi.budget_to].filter(Boolean).map((n) => priceText(n!, 'prodaja', '')).join(' do ')}` : '';
      await c.query('INSERT INTO message (conversation_id, sender_id, body) VALUES ($1, $2, $3)', [r.rows[0].id, pi.buyer, (pi.note || 'Zanima me vaše zemljište.') + budget]);
      await c.query(`UPDATE private_inquiry SET status = 'accepted', conversation_id = $2 WHERE id = $1`, [id, r.rows[0].id]);
      return r.rows[0].id as string;
    });
    notify(pi.buyer, `Vlasnik je prihvatio privatni upit za k.č. ${pi.broj}`, { kind: 'private_inquiry', parcelId: pi.parcel_id });
    return { status: 'accepted', conversationId: convId };
  });

  // ---------------- ponude i protuponude ----------------
  const offerList = async (convId: string, userId: string) => {
    await q(`UPDATE offer SET status = 'expired' WHERE conversation_id = $1 AND status = 'open' AND expires_at < now()`, [convId]);
    return q(`SELECT id, price_eur, conditions, expires_at, status, created_at, responded_at, (sender_id = $2) AS mine FROM offer WHERE conversation_id = $1 ORDER BY created_at`, [convId, userId]);
  };
  app.get('/api/conversations/:id/offers', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await conversationFor(id, req.user.id);
    return offerList(id, req.user.id);
  });
  /** Nova ponuda ili protuponuda: zamjenjuje otvorenu ponudu. Neobvezujuće, samo zapis pregovora. */
  app.post('/api/conversations/:id/offers', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = z.object({ priceEur: z.number().int().positive().max(100_000_000), conditions: z.string().trim().max(1000).default(''), days: z.number().int().min(1).max(60).optional() }).parse(req.body);
    const c = await conversationFor(id, req.user.id);
    if (c.ended_at) throw badRequest('Razgovor je završen');
    const least = MIN_PRICE[c.deal as Deal];
    if (b.priceEur < least) throw badRequest(`Upiši iznos (najmanje ${least} €)`);
    if (await blockedBetween(c.owner_id, c.buyer_id)) throw forbidden('Razgovor je blokiran');
    await tx(async (t) => {
      await t.query(`UPDATE offer SET status = 'replaced', responded_at = now() WHERE conversation_id = $1 AND status = 'open'`, [id]);
      await t.query(`INSERT INTO offer (conversation_id, sender_id, price_eur, conditions, expires_at) VALUES ($1, $2, $3, $4, CASE WHEN $5::int IS NULL THEN NULL ELSE now() + make_interval(days => $5::int) END)`,
        [id, req.user.id, b.priceEur, b.conditions, b.days ?? null]);
    });
    notify(c.other, `Nova ponuda: ${priceText(b.priceEur, c.deal, c.land_type)} (${c.title})`, { kind: 'offer', parcelId: c.parcel_id ?? undefined });
    return offerList(id, req.user.id);
  });
  /** Druga strana prihvaća ili odbija; pošiljatelj može povući svoju ponudu. */
  app.post('/api/offers/:id/:action', { preHandler: requireUser }, async (req) => {
    const { id, action } = z.object({ id: z.string().uuid(), action: z.enum(['accept', 'decline', 'withdraw']) }).parse(req.params);
    const o = await one<{ conversation_id: string; sender_id: string; status: string; price_eur: number; expires_at: string | null }>('SELECT conversation_id, sender_id, status, price_eur, expires_at FROM offer WHERE id = $1', [id]);
    if (!o) throw notFound('Ponuda nije pronađena');
    const c = await conversationFor(o.conversation_id, req.user.id);
    if (o.status !== 'open' || (o.expires_at && Date.parse(o.expires_at) < Date.now())) throw badRequest('Ponuda više nije otvorena');
    const mine = o.sender_id === req.user.id;
    if (action === 'withdraw' ? !mine : mine) throw forbidden(action === 'withdraw' ? 'Možeš povući samo svoju ponudu' : 'Na vlastitu ponudu ne možeš odgovoriti');
    const status = { accept: 'accepted', decline: 'declined', withdraw: 'withdrawn' }[action];
    await q('UPDATE offer SET status = $2, responded_at = now() WHERE id = $1', [id, status]);
    if (action !== 'withdraw') notify(o.sender_id, `Ponuda od ${priceText(o.price_eur, c.deal, c.land_type)} je ${action === 'accept' ? 'prihvaćena' : 'odbijena'} (${c.title})`, { kind: 'offer', parcelId: c.parcel_id ?? undefined });
    return offerList(o.conversation_id, req.user.id);
  });

  /** Bilo koja strana može završiti razgovor (npr. privatne pregovore). */
  app.post('/api/conversations/:id/end', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await conversationFor(id, req.user.id);
    await tx(async (t) => {
      await t.query('UPDATE conversation SET ended_at = now() WHERE id = $1 AND ended_at IS NULL', [id]);
      await t.query(`UPDATE offer SET status = 'withdrawn', responded_at = now() WHERE conversation_id = $1 AND status = 'open'`, [id]);
    });
    notify(c.other, `Razgovor je završen: ${c.title}`, { kind: 'message', parcelId: c.parcel_id ?? undefined });
    return { ok: true };
  });

  // ---------------- blokiranje i prijave ----------------
  app.post('/api/conversations/:id/block', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await conversationFor(id, req.user.id);
    await q('INSERT INTO user_block (user_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user.id, c.other]);
    return { blocked: true };
  });
  app.delete('/api/conversations/:id/block', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const c = await conversationFor(id, req.user.id);
    await q('DELETE FROM user_block WHERE user_id = $1 AND blocked_id = $2', [req.user.id, c.other]);
    return { blocked: false };
  });
  /** Prijava moderatorima: uz nju ide do 50 posljednjih poruka i 30 ponuda. */
  app.post('/api/conversations/:id/report', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { reason } = z.object({ reason: z.string().trim().min(3, 'Napiši razlog prijave').max(1000) }).parse(req.body);
    const c = await conversationFor(id, req.user.id);
    const messages = await q(`SELECT sender_id, body, created_at FROM (SELECT * FROM message WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT ${EVIDENCE.messages}) m ORDER BY created_at`, [id]);
    const offers = await q(`SELECT sender_id, price_eur, conditions, status, created_at FROM (SELECT * FROM offer WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT ${EVIDENCE.offers}) o ORDER BY created_at`, [id]);
    const r = await one<{ id: string }>(
      'INSERT INTO report (reporter_id, reported_id, conversation_id, reason, evidence) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [req.user.id, c.other, id, reason, JSON.stringify({ title: c.title, messages, offers })]);
    return { id: r!.id };
  });
  app.get('/api/admin/reports', { preHandler: requireAdmin }, async () =>
    q(`SELECT r.id, r.reason, r.evidence, r.status, r.created_at, a.display_name AS reporter, b.display_name AS reported, b.email AS reported_email
       FROM report r JOIN app_user a ON a.id = r.reporter_id JOIN app_user b ON b.id = r.reported_id
       ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 200`));
  app.post('/api/admin/reports/:id/close', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await q(`UPDATE report SET status = 'closed', closed_at = now() WHERE id = $1`, [id]);
    return { ok: true };
  });

  // ---------------- karta potražnje ----------------
  /** Javne oznake kupnje i prodaje zbrojene u ćelijama 500 × 500 m (bez privatnih područja). */
  app.get('/api/demand/cells', async (req) => {
    const { bbox } = z.object({ bbox: z.string().regex(/^-?[\d.]+(,-?[\d.]+){3}$/) }).parse(req.query);
    const b = bbox.split(',').map(Number);
    if (b[2] - b[0] > 1.5 || b[3] - b[1] > 1.5) throw badRequest('Područje je preveliko');
    return q(
      `WITH env AS (SELECT ST_MakeEnvelope($1, $2, $3, $4, 4326) AS e),
       marks AS (
         SELECT p.geom, 1 AS buy, 0 AS sell FROM parcel_interest i JOIN parcel p ON p.id = i.parcel_id, env WHERE p.geom && env.e
         UNION ALL SELECT p.geom, 0, 1 FROM owner_land ol JOIN parcel p ON p.id = ol.parcel_id, env WHERE ol.mode = 'public' AND p.geom && env.e
         UNION ALL SELECT p.geom, 0, 1 FROM live_listing l JOIN listing_parcel lp ON lp.listing_id = l.id JOIN parcel p ON p.id = lp.parcel_id, env WHERE l.deal = 'prodaja' AND p.geom && env.e
       ),
       cells AS (
         SELECT ST_SnapToGrid(ST_Transform(ST_PointOnSurface(geom), 3765), 500) AS c, sum(buy)::int AS buy, sum(sell)::int AS sell FROM marks GROUP BY 1
       )
       SELECT buy, sell, ST_AsGeoJSON(ST_Transform(ST_MakeEnvelope(ST_X(c) - 250, ST_Y(c) - 250, ST_X(c) + 250, ST_Y(c) + 250, 3765), 4326), 6)::json AS geometry
       FROM cells LIMIT 5000`, b);
  });
}

import { assertTradable } from '../lib/publicAssets.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { q, one, tx } from '../db.js';
import { config } from '../config.js';
import { limit } from '../lib/limit.js';
import { requireUser } from '../lib/auth.js';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { billing } from '../lib/billing.js';
import { Deal, isLand, isUnit, kindOf, LandType, MIN_PRICE, needsEnergy, Property, Rent, Sides } from '../lib/land.js';
import { listingLive, listingSold, parcelTaken, priceChanged } from '../lib/events.js';

/** Što bi vlasnik prihvatio u zamjenu, njegovim riječima. Zamjena postoji samo uz prodaju. */
const ExchangeNote = z.string().trim().max(120);

const ListingInput = z.object({
  deal: Deal.default('prodaja'),
  kind: z.enum(['zemljiste', 'kuca', 'nekretnina']).optional(),
  title: z.string().trim().min(3, 'Naslov je prekratak').max(120),
  description: z.string().trim().max(4000).default(''),
  // cijena je obavezna: bez "cijena na upit" i bez 1 € za izbacivanje na vrh (checkPrice)
  priceEur: z.coerce.number().int().positive('Upiši stvarnu cijenu u eurima'),
  rent: Rent.optional(),
  exchange: z.boolean().default(false),
  exchangeNote: ExchangeNote.optional(),
  parcelIds: z.array(z.coerce.number().int()).min(1, 'Odaberi barem jednu česticu').max(20),
  ownerQuote: z.string().trim().max(200).optional(),
  // bez odabira vrijedi način uporabe iz katastra
  landType: LandType.optional(),
  property: Property.optional(),
  /** Oznaka stana, prostora ili garaže iz ZK izvatka; bez nje se duplikati ne mogu prepoznati. */
  unitLabel: z.string().trim().max(60).optional(),
});

/** Bilješke rukom, u koordinatama 0..1000 okvira oblika čestice. */
const Point = z.tuple([z.number().min(-50).max(1050), z.number().min(-50).max(1050)]);
/** Priča zemljice: do 6 godina s jednom rečenicom. */
const Story = z.array(z.object({ year: z.string().trim().min(1).max(12), text: z.string().trim().min(1).max(140) })).max(6);
/** Dan na zemljici: što vlasnik zna o suncu i hladu (jutro, podne, večer). */
const Day = z.object({ morning: z.string().trim().max(60), noon: z.string().trim().max(60), evening: z.string().trim().max(60) }).nullable();
const Notes = z.array(z.union([
  z.object({ t: z.literal('line'), pts: z.array(Point).min(2).max(400) }),
  z.object({ t: z.literal('text'), x: z.number().min(0).max(1000), y: z.number().min(0).max(1000), s: z.string().trim().min(1).max(60) }),
])).max(40);
const PHOTO_MIME: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const checkPrice = (n: number, deal: Deal) => {
  if (n < MIN_PRICE[deal]) throw badRequest(`Upiši stvarnu cijenu u eurima (najmanje ${MIN_PRICE[deal]} €)`);
};

const NO_LABEL = 'Upiši oznaku stana, prostora ili garaže iz ZK izvatka';
const takenText = (broj: string, unit: boolean) => (unit ? `Na čestici ${broj} već postoji aktivan oglas za taj dio ili za cijelu česticu. Ako si ti vlasnik, otvori ga i prijavi.` : `Čestica ${broj} već ima aktivan oglas. Ako si ti vlasnik, otvori ga i prijavi.`);

const DOC_TYPES = ['osobna', 'zk_izvadak', 'punomoc'] as const;
const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp']);

/** Koliko oglasa s neprovjerenim vlasništvom smije istodobno biti vidljivo na jednom računu. */
const MAX_UNVERIFIED = 5;

/** Oglas s izvedenim stanjem: je li javno vidljiv i do kada traje pretplata. */
export async function listingView(id: string) {
  return one(
    `SELECT l.id, l.owner_id, l.kind, l.title, l.description, l.deal, l.rent, l.exchange, l.exchange_note, l.price_eur, l.status, l.review_note, l.verified_at,
            l.owner_full_name, l.name_match_at, l.id_sent_at, l.owner_quote, l.notes, l.story, l.day, l.land_type, l.property, l.unit_label, l.sides, l.created_at, l.updated_at, l.confirmed_at,
            (SELECT value::int FROM app_setting WHERE key = 'confirm_days') AS confirm_days,
            (SELECT coalesce(json_agg(json_build_object('price_eur', h.price_eur, 'changed_at', h.changed_at) ORDER BY h.changed_at), '[]') FROM listing_price h WHERE h.listing_id = l.id) AS price_history,
            (SELECT count(DISTINCT w.user_id)::int FROM (
               SELECT f.user_id FROM favorite f JOIN listing_parcel lp ON lp.parcel_id = f.parcel_id WHERE lp.listing_id = l.id
               UNION SELECT i.user_id FROM parcel_interest i JOIN listing_parcel lp ON lp.parcel_id = i.parcel_id WHERE lp.listing_id = l.id) w
             WHERE w.user_id <> l.owner_id) AS interest_count,
            (SELECT max(s.current_period_end) FROM subscription s WHERE s.listing_id = l.id AND s.status = 'active') AS paid_until,
            EXISTS (SELECT 1 FROM live_listing ll WHERE ll.id = l.id) AS is_live,
            (SELECT ST_AsGeoJSON(ST_Union(p.geom), 7)::json FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS geometry,
            (SELECT json_agg(json_build_object('id', p.id, 'broj', p.broj, 'area_m2', p.area_m2, 'ko_name', k.name) ORDER BY p.broj)
               FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id
               WHERE lp.listing_id = l.id) AS parcels,
            (SELECT coalesce(json_agg(ph.id ORDER BY ph.pos, ph.created_at), '[]') FROM listing_photo ph WHERE ph.listing_id = l.id) AS photos,
            (SELECT coalesce(json_agg(json_build_object('id', d.id, 'doc_type', d.doc_type, 'file_name', d.file_name, 'uploaded_at', d.uploaded_at)), '[]')
               FROM verification_document d WHERE d.listing_id = l.id) AS documents
     FROM listing l WHERE l.id = $1`,
    [id],
  );
}

/** Sve što oglas mora imati prije nego što ga kupci vide. */
async function assertComplete(l: any) {
  if (isUnit(l.land_type) && !l.property?.living_m2) throw badRequest('Upiši površinu u podatke o nekretnini');
  if (needsEnergy(l.land_type) && !l.property?.energy) throw badRequest('Upiši energetski razred u podatke o nekretnini. Oglas ga po zakonu mora imati, i za prodaju i za najam.');
  const parcels = (await q<{ parcel_id: number }>('SELECT parcel_id FROM listing_parcel WHERE listing_id = $1', [l.id])).map((r) => r.parcel_id);
  await assertTradable(parcels);
  const taken = await parcelTaken(parcels, l.deal, l.id, l.unit_label);
  if (taken) throw new HttpError(409, takenText(taken, isUnit(l.land_type)));
}

/** Osobna se šalje dok oglas nije provjeren, i ne dok prethodna već čeka. */
const canSendId = (l: any) => ['approved', 'paused', 'rejected'].includes(l.status) && !l.verified_at && !l.id_sent_at;

async function ownListing(id: string, userId: string) {
  const l = await one('SELECT * FROM listing WHERE id = $1', [id]);
  if (!l) throw notFound('Oglas nije pronađen');
  if (l.owner_id !== userId) throw forbidden('To nije tvoj oglas');
  return l;
}

export async function listingRoutes(app: FastifyInstance) {
  app.get('/api/listings/mine', { preHandler: requireUser }, async (req) => {
    const rows = await q<{ id: string }>('SELECT id FROM listing WHERE owner_id = $1 ORDER BY created_at DESC', [req.user.id]);
    return Promise.all(rows.map((r) => listingView(r.id)));
  });

  app.get('/api/listings/:id', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await ownListing(id, req.user.id);
    return listingView(id);
  });

  app.post('/api/listings', { preHandler: requireUser }, async (req) => {
    const body = ListingInput.parse(req.body);
    checkPrice(body.priceEur, body.deal);
    const found = await q('SELECT id FROM parcel WHERE id = ANY($1)', [body.parcelIds]);
    if (found.length !== new Set(body.parcelIds).size) throw badRequest('Neka od odabranih čestica ne postoji');
    const unit = !!body.landType && isUnit(body.landType);
    if (unit && !body.unitLabel) throw badRequest(NO_LABEL);
    if (unit && body.parcelIds.length > 1) throw badRequest('Stan, poslovni prostor i garaža mogu biti samo na jednoj čestici');
    // jedan aktivan oglas po čestici ili dijelu zgrade: duplikat tehnički ne može postojati
    await assertTradable(body.parcelIds);
    const taken = await parcelTaken(body.parcelIds, body.deal, undefined, unit ? body.unitLabel : null);
    if (taken) throw new HttpError(409, takenText(taken, unit));
    const exchange = body.exchange && body.deal === 'prodaja';
    const id = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO listing (owner_id, kind, title, description, price_eur, owner_quote, land_type, property, unit_label, deal, rent, exchange, exchange_note)
         VALUES ($1, $2, $3, $4, $5, $6, coalesce($7, land_type_for($2, (SELECT land_use->0->>'name' FROM parcel WHERE id = ANY($8::bigint[]) ORDER BY area_m2 DESC LIMIT 1))), $9, $10, $11, $12, $13, $14) RETURNING id`,
        [req.user.id, body.landType ? kindOf(body.landType) : body.kind === 'kuca' ? 'kuca' : 'zemljiste', body.title, body.description, body.priceEur, body.ownerQuote || null, body.landType ?? null, body.parcelIds,
         JSON.stringify(body.property ?? {}), unit ? body.unitLabel : null, body.deal, JSON.stringify(body.deal === 'najam' ? body.rent ?? {} : {}), exchange, exchange ? body.exchangeNote || null : null],
      );
      const lid = r.rows[0].id as string;
      await c.query('INSERT INTO listing_parcel (listing_id, parcel_id) SELECT $1, unnest($2::bigint[]) ON CONFLICT DO NOTHING', [lid, body.parcelIds]);
      await c.query('INSERT INTO listing_price (listing_id, price_eur) VALUES ($1, $2)', [lid, body.priceEur]);
      return lid;
    });
    return listingView(id);
  });

  app.patch('/api/listings/:id', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const l = await ownListing(id, req.user.id);
    const body = z.object({
      title: z.string().trim().min(3).max(120).optional(),
      description: z.string().trim().max(4000).optional(),
      priceEur: z.coerce.number().int().positive('Upiši stvarnu cijenu u eurima').optional(),
      deal: Deal.optional(),
      rent: Rent.optional(),
      exchange: z.boolean().optional(),
      exchangeNote: ExchangeNote.optional(),
      status: z.enum(['paused', 'sold', 'approved']).optional(),
      ownerQuote: z.string().trim().max(200).optional(),
      notes: Notes.optional(),
      story: Story.optional(),
      day: Day.optional(),
      landType: LandType.optional(),
      property: Property.optional(),
      unitLabel: z.string().trim().max(60).optional(),
      sides: Sides.optional(),
    }).parse(req.body);
    const type = body.landType ?? (l.land_type as LandType), unit = isUnit(type), deal = body.deal ?? (l.deal as Deal);
    const early = ['draft', 'rejected'].includes(l.status);
    // prodajna cijena nije najamnina, a godišnji zakup nije mjesečni najam: tada povijest cijene počinje iznova
    const newPrice = deal !== l.deal || (deal === 'najam' && isLand(type) !== isLand(l.land_type));
    if (newPrice && !early) throw badRequest('Nakon objave ne može se promijeniti nudi li se prodaja, najam ili zakup. Napravi novi oglas.');
    if (deal !== l.deal && !body.priceEur) throw badRequest('Uz promjenu ponude upiši i novu cijenu');
    if (body.priceEur) checkPrice(body.priceEur, deal);
    const label = unit ? body.unitLabel ?? l.unit_label : null;
    if (unit && !label) throw badRequest(NO_LABEL);
    if (type !== l.land_type || label !== l.unit_label || deal !== l.deal) {
      const parcels = (await q<{ parcel_id: number }>('SELECT parcel_id FROM listing_parcel WHERE listing_id = $1', [id])).map((r) => r.parcel_id);
      if (unit && parcels.length > 1) throw badRequest('Stan, poslovni prostor i garaža mogu biti samo na jednoj čestici');
      // provjerava se vlasništvo baš tog dijela: nakon objave se ono što se nudi više ne mijenja
      if (!early && (unit !== isUnit(l.land_type) || label !== l.unit_label)) throw badRequest('Nakon objave ne može se promijeniti što se prodaje. Napravi novi oglas.');
      const taken = await parcelTaken(parcels, deal, id, label);
      if (taken) throw new HttpError(409, takenText(taken, unit));
    }
    const exchange = deal === 'prodaja' && (body.exchange ?? l.exchange);
    if (body.status) {
      const allowed: Record<string, string[]> = { approved: ['paused', 'sold'], paused: ['approved', 'sold'] };
      if (!allowed[l.status]?.includes(body.status)) throw badRequest('Ta promjena statusa nije moguća');
    }
    await q(
      `UPDATE listing SET title = coalesce($2, title), description = coalesce($3, description),
              price_eur = coalesce($4, price_eur), status = coalesce($5, status),
              owner_quote = CASE WHEN $6::text IS NULL THEN owner_quote ELSE nullif($6, '') END,
              notes = coalesce($7::jsonb, notes), story = coalesce($8::jsonb, story),
              day = CASE WHEN $9::text IS NULL THEN day ELSE nullif($9::jsonb, 'null'::jsonb) END,
              land_type = coalesce($10, land_type), sides = coalesce($11::jsonb, sides),
              kind = coalesce($12, kind), property = coalesce($13::jsonb, property), unit_label = $14, deal = $15,
              rent = CASE WHEN $15 = 'najam' THEN coalesce($16::jsonb, rent) ELSE '{}' END,
              exchange = $17, exchange_note = CASE WHEN $17 THEN nullif(coalesce($18, exchange_note), '') END, updated_at = now(),
              confirmed_at = CASE WHEN $5 = 'approved' THEN now() ELSE confirmed_at END
       WHERE id = $1`,
      [id, body.title ?? null, body.description ?? null, body.priceEur ?? null, body.status ?? null,
       body.ownerQuote ?? null, body.notes ? JSON.stringify(body.notes) : null,
       body.story ? JSON.stringify(body.story) : null, body.day !== undefined ? JSON.stringify(body.day) : null,
       body.landType ?? null, body.sides ? JSON.stringify(body.sides) : null,
       body.landType ? kindOf(body.landType) : null, body.property ? JSON.stringify(body.property) : null, label, deal, body.rent ? JSON.stringify(body.rent) : null,
       exchange, body.exchangeNote ?? null],
    );
    if (newPrice) {
      await q('DELETE FROM listing_price WHERE listing_id = $1', [id]);
      await q('INSERT INTO listing_price (listing_id, price_eur) VALUES ($1, $2)', [id, body.priceEur ?? l.price_eur]);
    } else if (body.priceEur && body.priceEur !== l.price_eur) {
      await q('INSERT INTO listing_price (listing_id, price_eur) VALUES ($1, $2)', [id, body.priceEur]);
      if (l.status === 'approved') await priceChanged(id, l.price_eur, body.priceEur);
    }
    if (body.status === 'sold') await listingSold(id);
    if (body.status === 'approved' && l.status === 'paused') await listingLive(id);
    return listingView(id);
  });

  /**
   * Objava odmah: potvrđen mobitel i ime kako piše u zemljišnoj knjizi. Do provjere vlasništva
   * oglas nosi oznaku da vlasništvo nije provjereno (verified_at je prazan).
   */
  app.post('/api/listings/:id/publish', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { ownerName } = z.object({ ownerName: z.string().trim().max(120).regex(/\S{2,}\s+\S{2,}/, 'Upiši ime i prezime kako piše u zemljišnoj knjizi') }).parse(req.body);
    const l = await ownListing(id, req.user.id);
    if (l.status !== 'draft') throw badRequest('Oglas je već objavljen ili čeka provjeru');
    const u = await one<{ phone: string | null }>('SELECT phone FROM app_user WHERE id = $1', [req.user.id]);
    if (!u?.phone) throw badRequest('Prvo potvrdi broj mobitela');
    const n = await one<{ n: number }>(`SELECT count(*)::int AS n FROM listing WHERE owner_id = $1 AND status IN ('approved', 'paused') AND verified_at IS NULL`, [req.user.id]);
    if (n!.n >= MAX_UNVERIFIED) throw badRequest(`Bez provjere vlasništva možeš imati najviše ${MAX_UNVERIFIED} oglasa. Pošalji osobnu iskaznicu za neki od njih.`);
    await assertComplete(l);
    const done = await one(`UPDATE listing SET status = 'approved', owner_full_name = $2, confirmed_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft' RETURNING id`, [id, ownerName]);
    if (done) await listingLive(id);
    return listingView(id);
  });

  /** Prijava oglasa, i bez računa: pravi vlasnik ne mora ništa otvarati da bi se javio. */
  app.post('/api/listings/:id/report', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = z.object({ reason: z.enum(['vlasnik', 'lazno', 'netocno']), note: z.string().trim().max(1000).default(''), contact: z.string().trim().max(120).default('') }).parse(req.body);
    if (b.reason === 'vlasnik' && b.contact.length < 5) throw badRequest('Upiši broj mobitela ili e-mail, da ti se možemo javiti');
    limit('listing-report:' + req.ip, 10, 3600_000);
    if (!(await one('SELECT 1 FROM live_listing WHERE id = $1', [id]))) throw notFound('Oglas nije aktivan');
    if (req.headers.authorization) await requireUser(req);
    await q('INSERT INTO listing_report (listing_id, reporter_id, reason, note, contact) VALUES ($1, $2, $3, $4, $5)', [id, req.user?.id ?? null, b.reason, b.note, b.contact]);
    return { ok: true };
  });

  /** Dokument za provjeru vlasništva (osobna iskaznica, ZK izvadak, punomoć). */
  app.post('/api/listings/:id/documents', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const l = await ownListing(id, req.user.id);
    if (!canSendId(l)) throw badRequest('Dokumenti se mogu dodati samo prije slanja na provjeru');
    const file = await req.file();
    if (!file) throw badRequest('Nema datoteke');
    const docType = (file.fields.doc_type as any)?.value as string;
    if (!DOC_TYPES.includes(docType as any)) throw badRequest('Nepoznata vrsta dokumenta');
    if (!ALLOWED_MIME.has(file.mimetype)) throw badRequest('Dopušteni su PDF i fotografije (JPG, PNG, HEIC, WEBP)');
    const buf = await file.toBuffer();
    const dir = path.resolve(config.uploadDir, id);
    await mkdir(dir, { recursive: true });
    const stored = path.join(dir, `${docType}-${randomUUID()}${path.extname(file.filename).slice(0, 6)}`);
    await writeFile(stored, buf, { mode: 0o600 });
    await q(
      `INSERT INTO verification_document (listing_id, doc_type, file_name, stored_path, mime_type) VALUES ($1, $2, $3, $4, $5)`,
      [id, docType, file.filename.slice(0, 200), stored, file.mimetype],
    );
    return listingView(id);
  });

  /**
   * Osobna za oznaku "provjereni vlasnik". Objavljen oglas pritom ostaje vidljiv, a oglas koji smo
   * skrili (ime se ne poklapa ili je prijavljen) vraća se tek kad provjera prođe.
   */
  app.post('/api/listings/:id/submit', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const l = await ownListing(id, req.user.id);
    if (!canSendId(l)) throw badRequest(l.status === 'draft' ? 'Prvo objavi oglas' : 'Oglas je već poslan na provjeru');
    if (!(await one(`SELECT 1 FROM verification_document WHERE listing_id = $1 AND doc_type = 'osobna'`, [id]))) throw badRequest('Za provjeru treba osobna iskaznica');
    if (l.status === 'rejected') await assertComplete(l);
    await q(
      `UPDATE listing SET status = CASE WHEN status = 'rejected' THEN 'pending_review' ELSE status END, id_sent_at = now(), review_note = NULL, updated_at = now() WHERE id = $1`, [id]);
    return listingView(id);
  });

  /** "Još je na prodaju": vlasnik potvrđuje oglas svakih 30 dana, inače se skriva s karte. */
  app.post('/api/listings/:id/confirm', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const l = await ownListing(id, req.user.id);
    if (l.status !== 'approved') throw badRequest('Potvrditi se može samo objavljen oglas');
    const wasHidden = !(await one('SELECT 1 FROM live_listing WHERE id = $1', [id]));
    await q('UPDATE listing SET confirmed_at = now(), updated_at = now() WHERE id = $1', [id]);
    if (wasHidden) await listingLive(id);
    return listingView(id);
  });

  /** Fotografije oglasa (galerija). /photo je stari naziv istog poziva. */
  const addPhoto = async (req: any) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await ownListing(id, req.user.id);
    const [{ n }] = await q<{ n: number }>('SELECT count(*)::int AS n FROM listing_photo WHERE listing_id = $1', [id]);
    if (n >= config.freePhotos) throw badRequest(`Osnovni oglas ima najviše ${config.freePhotos} fotografija`);
    const file = await req.file();
    if (!file) throw badRequest('Nema datoteke');
    const ext = PHOTO_MIME[file.mimetype];
    if (!ext) throw badRequest('Fotografija mora biti JPG, PNG ili WEBP');
    const dir = path.resolve(config.uploadDir, id);
    await mkdir(dir, { recursive: true });
    const stored = path.join(dir, `foto-${randomUUID()}${ext}`);
    await writeFile(stored, await file.toBuffer());
    await q('INSERT INTO listing_photo (listing_id, path, mime, pos) VALUES ($1, $2, $3, $4)', [id, stored, file.mimetype, n]);
    await q('UPDATE listing SET updated_at = now() WHERE id = $1', [id]);
    return listingView(id);
  };
  app.post('/api/listings/:id/photos', { preHandler: requireUser }, addPhoto);
  app.post('/api/listings/:id/photo', { preHandler: requireUser }, addPhoto);

  app.delete('/api/listings/:id/photos/:pid', { preHandler: requireUser }, async (req) => {
    const { id, pid } = z.object({ id: z.string().uuid(), pid: z.string().uuid() }).parse(req.params);
    await ownListing(id, req.user.id);
    const ph = await one('DELETE FROM listing_photo WHERE id = $1 AND listing_id = $2 RETURNING path', [pid, id]);
    if (!ph) throw notFound('Nema fotografije');
    await unlink(ph.path).catch(() => {});
    await q('UPDATE listing SET updated_at = now() WHERE id = $1', [id]);
    return listingView(id);
  });

  /** Javno za objavljene oglase; za ostale samo vlasnik ili admin (Authorization ili ?t=token). */
  app.get('/api/listings/:id/photos/:pid', async (req, reply) => {
    const { id, pid } = z.object({ id: z.string().uuid(), pid: z.string().uuid() }).parse(req.params);
    const ph = await one(
      `SELECT ph.path, ph.mime, l.owner_id, EXISTS (SELECT 1 FROM live_listing ll WHERE ll.id = l.id) AS live
       FROM listing_photo ph JOIN listing l ON l.id = ph.listing_id WHERE ph.id = $1 AND l.id = $2`, [pid, id]);
    if (!ph) throw notFound('Nema fotografije');
    if (!ph.live) {
      const token = (req.query as any)?.t as string | undefined;
      let user: { id: string; role: string } | null = null;
      try { user = token ? (app.jwt.verify(token) as any) : ((await req.jwtVerify()) as any); } catch { user = null; }
      if (!user || (user.id !== ph.owner_id && user.role !== 'admin')) throw notFound('Nema fotografije');
    }
    reply.header('Content-Type', ph.mime);
    reply.header('Cache-Control', ph.live ? 'public, max-age=3600' : 'private, no-store');
    return reply.send(createReadStream(ph.path));
  });

  /** Pokreni mjesečnu pretplatu (u MVP-u testni način bez naplate). */
  app.post('/api/listings/:id/subscribe', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const l = await ownListing(id, req.user.id);
    if (['sold'].includes(l.status)) throw badRequest('Oglas je označen kao prodan');
    const active = await one(`SELECT 1 FROM subscription WHERE listing_id = $1 AND status = 'active' AND current_period_end > now()`, [id]);
    if (active) throw badRequest('Pretplata je već aktivna');
    const amount = config.subscriptionPriceEur;
    const r = await billing().startSubscription(id, amount);
    await q(
      `INSERT INTO subscription (listing_id, provider, provider_ref, amount_eur, status, current_period_end) VALUES ($1, $2, $3, $4, 'active', $5)`,
      [id, r.provider, r.providerRef, amount, r.periodEnd],
    );
    return { ...(await listingView(id)), redirectUrl: r.redirectUrl ?? null };
  });

  app.post('/api/listings/:id/unsubscribe', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await ownListing(id, req.user.id);
    await q(`UPDATE subscription SET status = 'canceled' WHERE listing_id = $1 AND status = 'active'`, [id]);
    return listingView(id);
  });
}

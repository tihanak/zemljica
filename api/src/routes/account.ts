import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { one, q } from '../db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { requireAdmin, requireUser } from '../lib/auth.js';
import { SRDI_SOURCE } from '../lib/publicAssets.js';
import { limit } from '../lib/limit.js';
import { checkCode } from './phone.js';
import { foldText } from '../lib/text.js';

// kod za oporavak: 4 skupine po 5 znakova bez znakova koji se lako zamijene (0/O, 1/I/L)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 4 }, () => Array.from(randomBytes(5), (b) => ALPHABET[b % ALPHABET.length]).join('')).join('-');
const codeHash = (code: string) => createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

/** Uvjet za jednu riječ upita: broj kao cijela riječ, ostalo kao dio riječi. */
const wordCond = (w: string, i: number) =>
  /^\d/.test(w) ? `(' ' || search || ' ') LIKE '% ' || $${i + 1} || ' %'` : `search LIKE '%' || $${i + 1} || '%'`;

export async function accountRoutes(app: FastifyInstance) {
  const sign = (u: { id: string; role: 'user' | 'admin'; display_name: string; token_version: number }) =>
    app.jwt.sign({ id: u.id, role: u.role, name: u.display_name, tv: u.token_version }, { expiresIn: '30d' });
  const checkPassword = async (userId: string, password: string) => {
    const u = await one<{ password_hash: string }>('SELECT password_hash FROM app_user WHERE id = $1', [userId]);
    if (!u?.password_hash || !(await bcrypt.compare(password, u.password_hash))) throw badRequest('Pogrešna lozinka');
  };

  /** Novi jednokratni kod zamjenjuje prethodni. Prikazuje se samo jednom; čuva se samo sažetak. */
  app.post('/api/auth/recovery/issue', { preHandler: requireUser }, async (req) => {
    const { password } = z.object({ password: z.string() }).parse(req.body);
    limit('issue:' + req.user.id, 6, 3600_000);
    await checkPassword(req.user.id, password);
    const code = newCode();
    await q('UPDATE app_user SET recovery_hash = $2, recovery_issued_at = now() WHERE id = $1', [req.user.id, codeHash(code)]);
    return { code };
  });

  /** Oporavak: e-mail + kod + nova lozinka. Kod se troši, a sve ranije prijave prestaju vrijediti. */
  app.post('/api/auth/recover', async (req) => {
    const b = z.object({
      email: z.string().trim().toLowerCase(),
      code: z.string().trim().min(10, 'Upiši cijeli kod'),
      password: z.string().min(8, 'Lozinka mora imati barem 8 znakova'),
    }).parse(req.body);
    limit('recover:' + req.ip, 8, 900_000);
    const hash = await bcrypt.hash(b.password, 10);
    const u = await one(
      `UPDATE app_user SET password_hash = $3, recovery_hash = NULL, recovery_issued_at = NULL, token_version = token_version + 1
       WHERE email = $1 AND recovery_hash = $2 RETURNING id, email, display_name, role, token_version`,
      [b.email, codeHash(b.code), hash],
    );
    if (!u) throw badRequest('Pogrešan e-mail ili kod za oporavak');
    const token = sign(u);
    delete u.token_version;
    return { token, user: u };
  });

  /** Promjena lozinke poništava kod za oporavak i odjavljuje ostale uređaje. */
  app.post('/api/auth/password', { preHandler: requireUser }, async (req) => {
    const b = z.object({ old: z.string(), password: z.string().min(8, 'Lozinka mora imati barem 8 znakova') }).parse(req.body);
    limit('password:' + req.user.id, 10, 3600_000);
    await checkPassword(req.user.id, b.old);
    const u = await one(
      `UPDATE app_user SET password_hash = $2, recovery_hash = NULL, recovery_issued_at = NULL, token_version = token_version + 1
       WHERE id = $1 RETURNING id, display_name, role, token_version`,
      [req.user.id, await bcrypt.hash(b.password, 10)],
    );
    return { token: sign(u) };
  });

  /** Brisanje računa: oglasi, poruke, oznake i zahtjevi idu s njim (ON DELETE CASCADE). */
  app.delete('/api/me', { preHandler: requireUser }, async (req) => {
    const b = z.object({ password: z.string().optional(), code: z.string().trim().optional() }).parse(req.body ?? {});
    // račun otvoren mobitelom nema lozinku, pa brisanje potvrđuje novi kod iz SMS-a
    const u = await one<{ phone: string | null; password_hash: string | null }>('SELECT phone, password_hash FROM app_user WHERE id = $1', [req.user.id]);
    if (u?.password_hash || !u?.phone) await checkPassword(req.user.id, b.password ?? '');
    else await checkCode(u.phone, b.code ?? '');
    await q('DELETE FROM app_user WHERE id = $1', [req.user.id]);
    return { ok: true };
  });

  /** Spremljene čestice iz preglednika (prije prijave) spajaju se s računom. */
  app.post('/api/favorites/sync', { preHandler: requireUser }, async (req) => {
    const { ids } = z.object({ ids: z.array(z.coerce.number().int()).max(500) }).parse(req.body);
    if (ids.length) {
      await q(
        `INSERT INTO favorite (user_id, parcel_id) SELECT $1, p.id FROM parcel p WHERE p.id = ANY($2::bigint[]) ON CONFLICT DO NOTHING`,
        [req.user.id, ids],
      );
    }
    const rows = await q<{ parcel_id: number }>('SELECT parcel_id FROM favorite WHERE user_id = $1', [req.user.id]);
    return { ids: rows.map((r) => r.parcel_id) };
  });

  /** Traženje po adresi (DGU INSPIRE adrese): "Ilica 1, Zagreb", "Zagreb Ilica 1", "Školska 5a Ledinec". */
  app.get('/api/addresses', async (req) => {
    const p = z.object({ q: z.string().max(120), lng: z.coerce.number().optional(), lat: z.coerce.number().optional() }).parse(req.query);
    const text = foldText(p.q);
    const words = text.split(' ').filter(Boolean).slice(0, 8);
    if (text.length < 3 || !words.some((w) => w.length >= 2 && !/^\d/.test(w))) return [];
    const n = words.length;
    const near = p.lng != null && p.lat != null;
    const order = `similarity(search, $${n + 1}) DESC` + (near ? `, geom <-> ST_SetSRID(ST_MakePoint($${n + 2}, $${n + 3}), 4326)` : '');
    return q(
      `SELECT id, label, town, ST_X(geom) AS lng, ST_Y(geom) AS lat FROM address
       WHERE ${words.map(wordCond).join(' AND ')}
       ORDER BY ${order}, label LIMIT 8`,
      near ? [...words, text, p.lng, p.lat] : [...words, text],
    );
  });

  /** Stanje registra javne imovine (izvor i datum snimke). */
  app.get('/api/public-assets', async () => {
    const s = await one(`SELECT to_char(as_of, 'YYYY-MM-DD') AS as_of, matched, imported_at FROM public_asset_snapshot ORDER BY id DESC LIMIT 1`);
    const n = await one<{ n: number }>(`SELECT count(*)::int AS n FROM public_parcel WHERE source = 'operator'`);
    return { source: SRDI_SOURCE, snapshot: s ?? null, operator: n?.n ?? 0 };
  });

  /** Operaterova ručna isključenja (npr. javna cesta koju registar još ne navodi). */
  app.get('/api/admin/public-parcels', { preHandler: requireAdmin }, async () =>
    q(`SELECT pp.parcel_id, p.broj, k.name AS ko_name, pp.note, pp.added_at FROM public_parcel pp
       JOIN parcel p ON p.id = pp.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id
       WHERE pp.source = 'operator' ORDER BY pp.added_at DESC LIMIT 200`));
  app.post('/api/admin/public-parcels', { preHandler: requireAdmin }, async (req) => {
    const b = z.object({ koId: z.coerce.number().int(), broj: z.string().trim().min(1), note: z.string().trim().max(300).optional() }).parse(req.body);
    const p = await one<{ id: number }>('SELECT id FROM parcel WHERE ko_id = $1 AND broj = $2', [b.koId, b.broj]);
    if (!p) throw notFound('Čestica nije pronađena');
    await q(
      `INSERT INTO public_parcel (parcel_id, source, note) VALUES ($1, 'operator', $2)
       ON CONFLICT (parcel_id) DO UPDATE SET source = 'operator', note = EXCLUDED.note`,
      [p.id, b.note ?? null],
    );
    return { ok: true, parcel_id: p.id };
  });
  app.delete('/api/admin/public-parcels/:id', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    await q(`DELETE FROM public_parcel WHERE parcel_id = $1 AND source = 'operator'`, [id]);
    return { ok: true };
  });
}

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { one, q, tx } from '../db.js';
import { config } from '../config.js';
import { HttpError, badRequest } from '../lib/errors.js';
import { requireUser } from '../lib/auth.js';
import { normalizePhone, sendSms } from '../lib/sms.js';

const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const hashOf = (phone: string, code: string) => createHmac('sha256', config.jwtSecret).update(`${phone}:${code}`).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Provjeri kod i potroši ga. Pokušaj se broji prije usporedbe, da se paralelnim zahtjevima ne može pogađati. */
export async function checkCode(phone: string, code: string, consume = true) {
  const c = await one<{ id: number; code_hash: string }>(
    `UPDATE phone_code SET attempts = attempts + 1
     WHERE id = (SELECT id FROM phone_code WHERE phone = $1 ORDER BY id DESC LIMIT 1)
       AND used_at IS NULL AND attempts < $2 AND created_at > now() - make_interval(mins => $3)
     RETURNING id, code_hash`, [phone, MAX_ATTEMPTS, CODE_MINUTES]);
  if (!c) throw badRequest('Kod više ne vrijedi. Zatraži novi.');
  if (!same(c.code_hash, hashOf(phone, code))) throw badRequest('Kod nije točan');
  if (consume && !(await one('UPDATE phone_code SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [c.id]))) throw badRequest('Kod više ne vrijedi. Zatraži novi.');
}

/** Prijava i otvaranje računa samo s brojem mobitela. Tko je već prijavljen, broj dodaje svom računu. */
export async function phoneRoutes(app: FastifyInstance) {
  const signedIn = async (req: FastifyRequest) => {
    if (!req.headers.authorization) return null;
    await requireUser(req);
    return req.user.id;
  };

  app.post('/api/auth/phone/start', async (req) => {
    const phone = normalizePhone(z.object({ phone: z.string().max(40) }).parse(req.body).phone);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // brojanje i upis pod istim ključem, da usporedni zahtjevi ne zaobiđu ograničenje
    const id = await tx(async (c) => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext('phone_code'))`);
      const n = (await c.query(
        `SELECT count(*) FILTER (WHERE phone = $1 AND created_at > now() - interval '1 minute')::int AS minute,
                count(*) FILTER (WHERE phone = $1 AND created_at > now() - interval '1 hour')::int AS phone,
                count(*) FILTER (WHERE ip = $2 AND created_at > now() - interval '1 hour')::int AS ip,
                count(*)::int AS day
         FROM phone_code WHERE created_at > now() - interval '1 day'`, [phone, req.ip])).rows[0];
      if (n.minute >= 1) throw new HttpError(429, 'Kod je već poslan. Novi možeš zatražiti za minutu.');
      if (n.phone >= 5 || n.ip >= config.smsPerIpHour || n.day >= config.smsPerDay) throw new HttpError(429, 'Previše pokušaja. Pokušaj ponovno kasnije.');
      await c.query(`DELETE FROM phone_code WHERE created_at < now() - interval '7 days'`);
      return (await c.query('INSERT INTO phone_code (phone, code_hash, ip) VALUES ($1, $2, $3) RETURNING id', [phone, hashOf(phone, code), req.ip])).rows[0].id;
    });
    try {
      // zadnji red je oblik iz kojeg mobitel sam ponudi kod
      await sendSms(phone, `${code} je tvoj kod za Zemljicu. Vrijedi ${CODE_MINUTES} minuta. Nikome ga ne šalji.`);
    } catch (e) {
      await q('DELETE FROM phone_code WHERE id = $1', [id]);
      if (e instanceof HttpError) throw e;
      req.log.error(e);
      throw new HttpError(502, 'SMS nije poslan. Pokušaj ponovno.');
    }
    return { phone, minutes: CODE_MINUTES, ...(config.smsProvider === 'test' && { testCode: code }) };
  });

  app.post('/api/auth/phone/verify', async (req) => {
    const b = z.object({ phone: z.string().max(40), code: z.string().trim().regex(/^\d{6}$/, 'Kod ima 6 znamenki'), name: z.string().trim().max(80).optional() }).parse(req.body);
    const phone = normalizePhone(b.phone);
    const userId = await signedIn(req);
    const owner = await one('SELECT id, email, display_name, role, token_version FROM app_user WHERE phone = $1', [phone]);
    const needName = !userId && !owner && (b.name ?? '').length < 2;
    await checkCode(phone, b.code, !needName);
    // kod je točan, ali računa još nema: aplikacija pita za ime i šalje isti kod ponovno
    if (needName) return { needName: true };
    if (userId) {
      if (owner && owner.id !== userId) throw new HttpError(409, 'Taj broj već ima svoj račun. Odjavi se i prijavi tim brojem.');
      if (!owner) await q('UPDATE app_user SET phone = $2 WHERE id = $1', [userId, phone]);
    }
    const u = userId
      ? await one('SELECT id, email, display_name, role, token_version FROM app_user WHERE id = $1', [userId])
      : owner ?? await one('INSERT INTO app_user (phone, display_name) VALUES ($1, $2) RETURNING id, email, display_name, role, token_version', [phone, b.name]);
    const token = app.jwt.sign({ id: u.id, role: u.role, name: u.display_name, tv: u.token_version }, { expiresIn: '30d' });
    delete u.token_version;
    return { token, user: u };
  });
}

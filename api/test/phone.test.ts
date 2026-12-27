/** Prijava samo s brojem mobitela: kod iz SMS-a, ograničenja i vezanje broja uz postojeći račun. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { normalizePhone } from '../src/lib/sms.js';

const run = String(Date.now()).slice(-6);
const LOCAL = `097 1${run.slice(0, 2)} ${run.slice(2)}`, FULL = `+385971${run}`;
let app: FastifyInstance;
const call = async (method: string, url: string, token?: string, payload?: any) => {
  const r = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.statusCode, body: r.json() };
};
const start = async (phone = LOCAL) => (await call('POST', '/api/auth/phone/start', undefined, { phone })).body.testCode as string;
const clear = () => q('DELETE FROM phone_code WHERE phone = $1', [FULL]);

beforeAll(async () => { await migrate(() => {}); app = await buildApp(); });
beforeEach(clear);
afterAll(async () => {
  await clear();
  await q(`DELETE FROM app_user WHERE phone = $1 OR email LIKE $2`, [FULL, `%-${run}@phone.hr`]);
  await app.close(); await pool.end();
});

describe('mobitel', () => {
  it('prepoznaje oblike broja i odbija fiksne i daleke', () => {
    for (const x of ['091 234 5678', '+385 91/234-5678', '00385912345678', '+385 (0)91 234 5678']) expect(normalizePhone(x)).toBe('+385912345678');
    expect(normalizePhone('+49 151 23456789')).toBe('+4915123456789');
    for (const x of ['042 123 456', '123', '+1 202 555 0100']) expect(() => normalizePhone(x)).toThrow();
  });

  it('novi broj traži ime, a isti kod se tada još smije upotrijebiti', async () => {
    const code = await start();
    expect((await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code })).body).toEqual({ needName: true });
    const r = await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code, name: 'Ana Anić' });
    const me = (await call('GET', '/api/me', r.body.token)).body;
    expect(me).toMatchObject({ phone: FULL, email: null, display_name: 'Ana Anić', has_password: false });
    // potrošen kod
    expect((await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code })).status).toBe(400);
    // račun bez lozinke ne otvara nijedna lozinka
    expect((await call('POST', '/api/auth/recovery/issue', r.body.token, { password: '' })).status).toBe(400);
  });

  it('ponovna prijava vodi na isti račun', async () => {
    const r = await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code: await start() });
    expect(r.body.user.display_name).toBe('Ana Anić');
  });

  it('pet pogrešnih pokušaja poništava kod, a novi se ne šalje odmah', async () => {
    const code = await start(), wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code: wrong })).body.error).toBe('Kod nije točan');
    expect((await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code })).status).toBe(400);
    expect((await call('POST', '/api/auth/phone/start', undefined, { phone: LOCAL })).status).toBe(429);
  });

  it('istekao kod ne vrijedi', async () => {
    const code = await start();
    await q(`UPDATE phone_code SET created_at = now() - interval '11 minutes' WHERE phone = $1`, [FULL]);
    expect((await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code })).status).toBe(400);
  });

  it('prijavljeni ne može preuzeti tuđi broj, a brisanje računa traži novi kod', async () => {
    const reg = (await call('POST', '/api/auth/register', undefined, { email: `b-${run}@phone.hr`, password: 'tajna1234', displayName: 'Bruno B' })).body.token;
    expect((await call('POST', '/api/auth/phone/verify', reg, { phone: LOCAL, code: await start() })).status).toBe(409);
    await clear();
    const token = (await call('POST', '/api/auth/phone/verify', undefined, { phone: LOCAL, code: await start() })).body.token;
    expect((await call('DELETE', '/api/me', token, {})).status).toBe(400);
    await clear();
    expect((await call('DELETE', '/api/me', token, { code: await start() })).status).toBe(200);
    const code = (await clear(), await start());
    expect((await call('POST', '/api/auth/phone/verify', reg, { phone: LOCAL, code })).status).toBe(200);
    expect((await call('GET', '/api/me', reg)).body).toMatchObject({ phone: FULL, email: `b-${run}@phone.hr` });
  });
});

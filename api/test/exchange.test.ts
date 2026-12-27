/** Zamjena uz prodaju: cijena ostaje obavezna, zamjena je dodatak, a uz najam ne postoji. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';

const KO = 999991, P = (n: number) => 9999910000 + n;
const run = Date.now();
let app: FastifyInstance, owner: string;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
const publish = (id: string) => q(`UPDATE listing SET status = 'approved', verified_at = now(), confirmed_at = now() WHERE id = $1`, [id]);
const land = (n: number, more: object = {}) => ({ landType: 'oranica', title: `Oranica ${n}`, priceEur: 9000, parcelIds: [P(n)], ...more });
const clean = async () => {
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
};

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await clean();
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'ZAMJENA')`, [KO]);
  for (let i = 1; i <= 3; i++) {
    const x = 15.4 + i * 0.001;
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, $3, 1000, '[{"name":"ORANICA","area_m2":1000}]', ST_Multi(ST_MakeEnvelope($4, 44.4, $5, 44.4004, 4326)))`,
      [P(i), KO, `9/${i}`, x, x + 0.0004]);
  }
  owner = (await call('POST', '/api/auth/register', undefined, { email: `vlasnica-${run}@zamjena.hr`, password: 'tajna1234', displayName: 'Vlasnica Testić' })).body.token;
});
afterAll(async () => {
  await clean();
  await q(`DELETE FROM app_user WHERE email LIKE '%-${run}@zamjena.hr'`);
  await app.close();
  await pool.end();
});

describe('zamjena', () => {
  let swap: string, plain: string;

  it('sprema se uz prodaju, a cijena je i dalje obavezna', async () => {
    expect((await call('POST', '/api/listings', owner, land(1, { exchange: true, priceEur: undefined }))).status).toBe(400);
    const a = await call('POST', '/api/listings', owner, land(1, { exchange: true, exchangeNote: '  Vinograd do 30 km  ' }));
    expect(a.body).toMatchObject({ exchange: true, exchange_note: 'Vinograd do 30 km', price_eur: 9000 });
    const b = await call('POST', '/api/listings', owner, land(2));
    expect(b.body).toMatchObject({ exchange: false, exchange_note: null });
    swap = a.body.id; plain = b.body.id;
    await publish(swap); await publish(plain);
  });

  it('uz najam ili zakup je nema', async () => {
    const r = await call('POST', '/api/listings', owner, land(3, { deal: 'najam', priceEur: 200, exchange: true, exchangeNote: 'stan' }));
    expect(r.body).toMatchObject({ deal: 'najam', exchange: false, exchange_note: null });
    expect((await call('PATCH', `/api/listings/${r.body.id}`, owner, { exchange: true })).body.exchange).toBe(false);
    // nacrt se vraća na prodaju, dobije zamjenu, pa opet postane zakup
    const s = await call('PATCH', `/api/listings/${r.body.id}`, owner, { deal: 'prodaja', priceEur: 9000, exchange: true, exchangeNote: 'stan' });
    expect(s.body).toMatchObject({ exchange: true, exchange_note: 'stan' });
    expect((await call('PATCH', `/api/listings/${r.body.id}`, owner, { deal: 'najam', priceEur: 200 })).body).toMatchObject({ exchange: false, exchange_note: null });
  });

  it('kupac je vidi u oglasu, pretrazi i na podijeljenoj stranici', async () => {
    expect((await call('GET', `/api/parcels/${P(1)}`)).body.listing).toMatchObject({ exchange: true, exchange_note: 'Vinograd do 30 km' });
    const find = async (more: object) => (await call('POST', '/api/parcels/find', undefined, { koIds: [KO], ...more })).body.items.map((x: any) => Number(x.id)).sort();
    expect(await find({ listedOnly: true })).toEqual([P(1), P(2)]);
    expect(await find({ exchange: true })).toEqual([P(1)]);
    expect((await call('GET', `/o/${swap}`)).body).toContain('Moguća je i zamjena.');
    expect((await call('GET', `/o/${swap}?lang=en`)).body).toContain('An exchange is also possible.');
    expect((await call('GET', `/o/${plain}`)).body).not.toContain('zamjena');
  });

  it('druge izmjene je ne diraju, a isključivanje briše i rečenicu', async () => {
    expect((await call('PATCH', `/api/listings/${swap}`, owner, { priceEur: 8500 })).body).toMatchObject({ exchange: true, exchange_note: 'Vinograd do 30 km' });
    expect((await call('PATCH', `/api/listings/${swap}`, owner, { exchangeNote: '' })).body).toMatchObject({ exchange: true, exchange_note: null });
    await call('PATCH', `/api/listings/${swap}`, owner, { exchangeNote: 'stan' });
    expect((await call('PATCH', `/api/listings/${swap}`, owner, { exchange: false })).body).toMatchObject({ exchange: false, exchange_note: null });
    expect((await call('PATCH', `/api/listings/${swap}`, owner, { exchangeNote: 'x'.repeat(121) })).status).toBe(400);
  });
});

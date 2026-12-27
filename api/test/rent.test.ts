/** Najam i zakup: objava, uvjeti, odvojene pretrage, usporedive cijene, povijest i obavijesti. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';

const KO = 999992, P = (n: number) => 9999920000 + n;
const run = Date.now(), BOX = '15.3,44.29,15.32,44.31';
let app: FastifyInstance, owner: string, other: string, tenant: string;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
const register = async (name: string) =>
  (await call('POST', '/api/auth/register', undefined, { email: `${name}-${run}@najam.hr`, password: 'tajna1234', displayName: `${name} Testić` })).body.token as string;
const publish = (id: string) => q(`UPDATE listing SET status = 'approved', verified_at = now(), confirmed_at = now() WHERE id = $1`, [id]);
const clean = async () => {
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
};
const flat = (unitLabel: string, priceEur: number, more: object = {}) =>
  ({ landType: 'stan', title: `Stan ${unitLabel}`, priceEur, parcelIds: [P(1)], unitLabel, property: { living_m2: 50, energy: 'C' }, ...more });

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await clean();
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'NAJAM')`, [KO]);
  for (let i = 1; i <= 6; i++) {
    const x = 15.3 + i * 0.001;
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, $3, 10000, $6, ST_Multi(ST_MakeEnvelope($4, 44.3, $5, 44.3004, 4326)))`,
      [P(i), KO, `8/${i}`, x, x + 0.0004, JSON.stringify([{ name: i === 1 ? 'DVORIŠTE' : 'ORANICA', area_m2: 10000 }])]);
  }
  [owner, other, tenant] = [await register('vlasnica'), await register('drugi'), await register('najmoprimac')];
});
afterAll(async () => {
  await clean();
  await q(`DELETE FROM app_user WHERE email LIKE '%-${run}@najam.hr'`);
  await app.close();
  await pool.end();
});

describe('najam i zakup', () => {
  let rent: string, sale: string;

  it('najam prima malu cijenu i uvjete, a prodaja i dalje traži stvarnu cijenu', async () => {
    expect((await call('POST', '/api/listings', owner, flat('1', 50))).status).toBe(400);
    expect((await call('POST', '/api/listings', owner, flat('1', 50, { deal: 'najam', rent: { deposit_eur: -1 } }))).status).toBe(400);
    expect((await call('POST', '/api/listings', owner, flat('1', 50, { deal: 'najam', rent: { available_from: 'sutra' } }))).status).toBe(400);
    const r = await call('POST', '/api/listings', owner, flat('1', 500, { deal: 'najam', rent: { deposit_eur: 500, available_from: '2027-02-01', min_months: 12 } }));
    expect(r.body).toMatchObject({ deal: 'najam', price_eur: 500, rent: { deposit_eur: 500, available_from: '2027-02-01', min_months: 12 } });
    rent = r.body.id;
  });

  it('najam zgrade također treba energetski razred', async () => {
    await q(`INSERT INTO verification_document (listing_id, doc_type, file_name, stored_path, mime_type) VALUES ($1, 'osobna', 'o', 'o', 'application/pdf'), ($1, 'zk_izvadak', 'z', 'z', 'application/pdf')`, [rent]);
    await call('PATCH', `/api/listings/${rent}`, owner, { property: { living_m2: 50 } });
    expect((await call('POST', `/api/listings/${rent}/submit`, owner, {})).body.error).toContain('energetski razred');
    await call('PATCH', `/api/listings/${rent}`, owner, { property: { living_m2: 50, energy: 'C' } });
    expect((await call('POST', `/api/listings/${rent}/submit`, owner, {})).status).toBe(200);
    await publish(rent);
  });

  it('isti stan smije biti na prodaju i za najam, ali svaki samo jednom', async () => {
    expect((await call('POST', '/api/listings', other, flat('1', 450, { deal: 'najam' }))).status).toBe(409);
    const r = await call('POST', '/api/listings', owner, flat('1', 100000));
    expect(r.body).toMatchObject({ deal: 'prodaja', rent: {} });
    sale = r.body.id;
    await publish(sale);
  });

  it('karta, krug i pretraga ne miješaju ponude; bez izbora vrijedi prodaja', async () => {
    const ids = async (url: string) => (await call('GET', url)).body.map((x: any) => x.id);
    expect(await ids(`/api/listings/live?bbox=${BOX}`)).toEqual([sale]);
    expect(await ids(`/api/listings/live?bbox=${BOX}&deal=najam`)).toEqual([rent]);
    const radius = async (deal: string) => (await call('GET', `/api/listings/radius?lng=15.301&lat=44.3&r=1000${deal}`)).body;
    expect(await radius('')).toMatchObject({ total: 1, items: [{ id: sale }] });
    expect(await radius('&deal=najam')).toMatchObject({ total: 1, items: [{ id: rent, deal: 'najam' }] });
    const find = async (body: object) => (await call('POST', '/api/parcels/find', undefined, { koIds: [KO], ...body })).body.items;
    expect(await find({ maxPrice: 600 })).toEqual([]);
    expect(await find({ maxPrice: 600, deal: 'najam' })).toMatchObject([{ id: P(1), listing: { id: rent, deal: 'najam' } }]);
    // u najmu se ne nude čestice bez oglasa
    expect((await find({ deal: 'najam' })).length).toBe(1);
    expect((await find({})).length).toBe(6);
  });

  it('čestica popisuje obje ponude, a na oglasu su uvjeti najma', async () => {
    const p = (await call('GET', `/api/parcels/${P(1)}`)).body;
    expect(p.listings.map((x: any) => x.deal)).toEqual(['prodaja', 'najam']);
    expect((await call('GET', `/api/parcels/${P(1)}?oglas=${rent}`)).body.listing).toMatchObject({ deal: 'najam', rent: { min_months: 12 } });
  });

  it('usporedive cijene najma uzimaju samo najam', async () => {
    const ids: string[] = [];
    for (const [i, price] of [[2, 200], [3, 300], [4, 400], [5, 500]]) ids.push((await call('POST', '/api/listings', other, { deal: 'najam', landType: 'oranica', title: 'Oranica u zakup', priceEur: price, parcelIds: [P(i)] })).body.id);
    const forSale = (await call('POST', '/api/listings', other, { landType: 'oranica', title: 'Oranica na prodaju', priceEur: 20000, parcelIds: [P(6)] })).body.id;
    for (const id of [...ids, forSale]) await publish(id);
    const c = (await call('GET', `/api/parcels/${P(2)}/comparables?oglas=${ids[0]}`)).body;
    expect(c).toMatchObject({ deal: 'najam', land_type: 'oranica', count: 3, enough: true, median_eur_m2: 0.04, this_eur_m2: 0.02 });
    expect((await call('GET', `/api/parcels/${P(6)}/comparables`)).body).toMatchObject({ deal: 'prodaja', count: 0 });
  });

  it('spremljena pretraga i obavijest vrijede samo za svoju ponudu', async () => {
    const area = [[15.3, 44.29], [15.32, 44.29], [15.32, 44.31], [15.3, 44.31]];
    await call('POST', '/api/searches', tenant, { name: 'Najam', deal: 'najam', landType: 'stan', maxPrice: 600, area });
    await call('POST', '/api/searches', tenant, { name: 'Kupnja', landType: 'stan', area });
    const s = (await call('GET', '/api/searches', tenant)).body;
    expect(Object.fromEntries(s.map((x: any) => [x.name, [x.deal, x.matches]]))).toEqual({ Najam: ['najam', 1], Kupnja: ['prodaja', 1] });
    await call('PATCH', `/api/listings/${rent}`, owner, { status: 'paused' });
    await call('PATCH', `/api/listings/${rent}`, owner, { status: 'approved' });
    await new Promise((r) => setTimeout(r, 200));
    const n = (await call('GET', '/api/notifications', tenant)).body.map((x: any) => x.title);
    expect(n).toEqual([expect.stringContaining('500 € mjesečno')]);
    expect(n[0]).toContain('"Najam"');
  });

  it('objavljen najam ne prelazi u prodaju, a u skici kreće nova povijest cijene', async () => {
    expect((await call('PATCH', `/api/listings/${rent}`, owner, { deal: 'prodaja', priceEur: 90000 })).status).toBe(400);
    const d = (await call('POST', '/api/listings', owner, flat('2', 95000))).body.id;
    expect((await call('PATCH', `/api/listings/${d}`, owner, { deal: 'najam' })).status).toBe(400);
    const r = (await call('PATCH', `/api/listings/${d}`, owner, { deal: 'najam', priceEur: 450, rent: { min_months: 6 } })).body;
    expect(r).toMatchObject({ deal: 'najam', price_eur: 450, rent: { min_months: 6 } });
    expect(r.price_history.map((x: any) => x.price_eur)).toEqual([450]);
    expect((await call('PATCH', `/api/listings/${d}`, owner, { deal: 'prodaja', priceEur: 90000 })).body.rent).toEqual({});
  });

  it('ponuda u razgovoru o najmu smije biti ispod 100 €, a stranica za dijeljenje piše razdoblje', async () => {
    const [l] = await q<{ id: string }>(`SELECT id FROM listing WHERE title = 'Oranica u zakup' AND price_eur = 200 AND deal = 'najam' LIMIT 1`);
    const c = (await call('POST', `/api/listings/${l.id}/inquiries`, tenant, { body: 'Zanima me zakup.' })).body.conversationId;
    expect((await call('POST', `/api/conversations/${c}/offers`, tenant, { priceEur: 80 })).status).toBe(200);
    expect((await call('GET', `/api/conversations/${c}`, tenant)).body).toMatchObject({ deal: 'najam', land_type: 'oranica' });
    expect((await call('GET', '/api/notifications', other)).body[0].title).toContain('80 € godišnje');
    const page = (await call('GET', `/o/${l.id}`)).body as string;
    expect(page).toContain('200 € godišnje');
    expect(page).toContain('daje u zakup izravno');
    // strani kupac dobiva istu stranicu na engleskom, s imenom engleske verzije
    const en = (await call('GET', `/o/${rent}?lang=en`)).body as string;
    expect(en).toContain('<html lang="en">');
    expect(en).toContain('Kinland');
    expect(en).toContain('€500 per month');
    expect(en).toContain('&amp;lang=en');
    expect(en).not.toMatch(/mjesečno|Otvori|zemljica/);
    expect((await call('GET', `/o/${rent}`)).body).toContain('500 € mjesečno');
  });
});

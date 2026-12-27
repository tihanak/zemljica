/** Vrste nekretnina: podaci o stanu, više dijelova zgrade na jednoj čestici, pretraga i usporedive cijene. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';

const KO = 999993, P = (n: number) => 9999930000 + n;
const run = Date.now();
let app: FastifyInstance, owner: string, other: string, buyer: string;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
const register = async (name: string) =>
  (await call('POST', '/api/auth/register', undefined, { email: `${name}-${run}@test.hr`, password: 'tajna1234', displayName: `${name} Testić` })).body.token as string;
const publish = (id: string) => q(`UPDATE listing SET status = 'approved', verified_at = now(), confirmed_at = now() WHERE id = $1`, [id]);
const flat = (unitLabel: string, priceEur: number, property: object, parcel = P(1)) =>
  ({ landType: 'stan', title: `Stan ${unitLabel}`, priceEur, parcelIds: [parcel], unitLabel, property });
const clean = async () => {
  await q('DELETE FROM buyer_request WHERE ko_id = $1', [KO]);
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
};

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await clean();
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'STANOVI')`, [KO]);
  // tri čestice po 1.000 m² u nizu kod 15.2, 44.2; na prvoj je zgrada
  for (let i = 1; i <= 3; i++) {
    const x = 15.2 + i * 0.001;
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, $3, 1000, '[{"name":"DVORIŠTE","area_m2":1000}]', ST_Multi(ST_MakeEnvelope($4, 44.2, $5, 44.2004, 4326)))`,
      [P(i), KO, `7/${i}`, x, x + 0.0004]);
  }
  await q(`INSERT INTO building (id, ko_id, use_name, geom) VALUES ($1, $2, 'ZGRADA', ST_Multi(ST_MakeEnvelope(15.2011, 44.2001, 15.2013, 44.2002, 4326)))`, [P(1), KO]);
  [owner, other, buyer] = [await register('vlasnica'), await register('drugi'), await register('kupac')];
});
afterAll(async () => {
  await clean();
  await q(`DELETE FROM app_user WHERE email LIKE '%-${run}@test.hr'`);
  await app.close();
  await pool.end();
});

describe('nekretnine', () => {
  let a: string, b: string;

  it('stan traži oznaku i čuva svoje podatke', async () => {
    expect((await call('POST', '/api/listings', owner, { ...flat('1', 90000, {}), unitLabel: undefined })).status).toBe(400);
    expect((await call('POST', '/api/listings', owner, flat('1', 90000, { nepoznato: 1 }))).status).toBe(400);
    const r = await call('POST', '/api/listings', owner, flat('Stan 1', 90000, { living_m2: 45, rooms: 2, floor: 0 }));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'nekretnina', land_type: 'stan', unit_label: 'Stan 1', property: { living_m2: 45, rooms: 2, floor: 0 } });
    a = r.body.id;
  });

  it('bez energetskog razreda oglas ne ide na provjeru', async () => {
    await q(`INSERT INTO verification_document (listing_id, doc_type, file_name, stored_path, mime_type) VALUES ($1, 'osobna', 'o', 'o', 'application/pdf'), ($1, 'zk_izvadak', 'z', 'z', 'application/pdf')`, [a]);
    const no = await call('POST', `/api/listings/${a}/submit`, owner, {});
    expect(no.status).toBe(400);
    expect(no.body.error).toContain('energetski razred');
    expect((await call('PATCH', `/api/listings/${a}`, owner, { property: { living_m2: 45, rooms: 2, floor: 0, energy: 'C' } })).status).toBe(200);
    expect((await call('POST', `/api/listings/${a}/submit`, owner, {})).status).toBe(200);
    await publish(a);
  });

  it('više stanova na istoj čestici, ali svaki samo jednom', async () => {
    expect((await call('POST', '/api/listings', other, flat('stan-1', 80000, {}))).status).toBe(409);
    const r = await call('POST', '/api/listings', other, flat('Stan 2', 150000, { living_m2: 80, rooms: 3.5, energy: 'B' }));
    expect(r.status).toBe(200);
    b = r.body.id;
    await publish(b);
    // cijela čestica se ne može prodavati dok se prodaju njezini stanovi, ni obrnuto
    expect((await call('POST', '/api/listings', other, { landType: 'zgrada', title: 'Cijela zgrada', priceEur: 900000, parcelIds: [P(1)] })).status).toBe(409);
    const house = await call('POST', '/api/listings', owner, { landType: 'vikendica', title: 'Vikendica', priceEur: 60000, parcelIds: [P(2)], property: { living_m2: 50, energy: 'izuzeto' } });
    expect(house.body.kind).toBe('nekretnina');
    await publish(house.body.id);
    expect((await call('POST', '/api/listings', other, flat('5', 50000, {}, P(2)))).status).toBe(409);
  });

  it('objavljenom stanu ne mijenja se oznaka ni u cijelu česticu', async () => {
    expect((await call('PATCH', `/api/listings/${b}`, other, { unitLabel: 'Stan 9' })).status).toBe(400);
    expect((await call('PATCH', `/api/listings/${b}`, other, { landType: 'kuca' })).status).toBe(400);
    expect((await call('PATCH', `/api/listings/${b}`, other, { priceEur: 149000 })).body).toMatchObject({ price_eur: 149000, unit_label: 'Stan 2' });
  });

  it('čestica popisuje oba stana, a oznaku stana kupac ne vidi', async () => {
    const p = await call('GET', `/api/parcels/${P(1)}`);
    expect(p.body.listing).toBeNull();
    expect(p.body.listings.map((x: any) => x.price_eur)).toEqual([90000, 149000]);
    const one = await call('GET', `/api/parcels/${P(1)}?oglas=${b}`);
    expect(one.body.listing).toMatchObject({ id: b, property: { rooms: 3.5 } });
    expect(one.body.listing).not.toHaveProperty('unit_label');
    expect((await call('GET', `/api/parcels/${P(2)}`)).body.listing).toMatchObject({ land_type: 'vikendica' });
  });

  it('na karti stan nosi obris zgrade, a vikendica nema poseban obris', async () => {
    const live = (await call('GET', '/api/listings/live?bbox=15.2,44.19,15.21,44.21')).body;
    expect(live.find((x: any) => x.id === a).building.type).toMatch(/Polygon/);
    expect(live.find((x: any) => x.land_type === 'vikendica').building).toBeNull();
  });

  it('pretraga po vrsti, sobama i stambenoj površini', async () => {
    const find = async (body: object) => (await call('POST', '/api/parcels/find', undefined, { koIds: [KO], ...body })).body.items;
    expect((await find({ landTypes: ['stan'] })).map((x: any) => x.id)).toEqual([P(1)]);
    expect(await find({ landTypes: ['stan'], minRooms: 3 })).toMatchObject([{ land_type: 'stan', listing: { id: b } }]);
    expect(await find({ minLiving: 48, maxLiving: 60 })).toMatchObject([{ id: P(2), land_type: 'vikendica' }]);
    expect(await find({ minRooms: 5 })).toEqual([]);
    // 90.000 € / 45 m² = 2.000 €/m²: stan se ne mjeri površinom čestice
    expect((await find({ landTypes: ['stan'], maxPricePerM2: 1500 }))).toEqual([]);
    expect((await find({ landTypes: ['stan'], maxPricePerM2: 2100 })).length).toBe(1);
  });

  it('spremljena pretraga "Kuće" obuhvaća vikendice, ali ne stanove', async () => {
    const box = [[15.2, 44.19], [15.21, 44.19], [15.21, 44.21], [15.2, 44.21]];
    for (const landType of ['kuca', 'stan', 'poslovni', 'hala']) await call('POST', '/api/searches', buyer, { name: landType, landType, area: box });
    const s = (await call('GET', '/api/searches', buyer)).body;
    expect(Object.fromEntries(s.map((x: any) => [x.name, x.matches]))).toEqual({ kuca: 1, stan: 2, poslovni: 0, hala: 0 });
  });

  it('zahtjev kupca za stan mjeri stambenu površinu', async () => {
    const r = await call('POST', '/api/requests', buyer, { name: 'Trosoban', koId: KO, landType: 'stan', minAreaM2: 70, maxAreaM2: 100 });
    const m = await call('GET', `/api/requests/${r.body.id}/matches`, buyer);
    expect(m.body.listings.map((x: any) => x.id)).toEqual([b]);
  });

  it('usporedive cijene stana ne miješaju zemljišta', async () => {
    const c = await call('GET', `/api/parcels/${P(1)}/comparables?oglas=${a}`);
    expect(c.body).toMatchObject({ use: 'stan', count: 1, enough: false, this_eur_m2: 2000 });
  });

  it('javna stranica oglasa piše površinu stana i vodi na taj oglas', async () => {
    const page = (await call('GET', `/o/${a}`)).body as string;
    expect(page).toContain('45 m²');
    expect(page).toContain(`oglas=${a}`);
  });
});

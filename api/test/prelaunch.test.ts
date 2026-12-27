/**
 * Funkcionalnosti prije lansiranja: jedan oglas po čestici, potvrda aktivnosti, povijest cijene,
 * praćenje i "zainteresiran sam", spremljena pretraga s obavijesti, zaštita od masovnih poruka, dijeljenje.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';

const KO = 999998;
const P1 = 9999980001, P2 = 9999980002;
const run = Date.now();
let app: FastifyInstance;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
async function register(name: string) {
  const r = await call('POST', '/api/auth/register', undefined, { email: `${name}-${run}@test.hr`, password: 'tajna1234', displayName: `${name} Testić` });
  return r.body.token as string;
}
function doc(docType: string) {
  const boundary = '----z' + Math.random().toString(16).slice(2);
  return {
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="doc_type"\r\n\r\n${docType}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="d.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\r\n--${boundary}--\r\n`),
    ]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}
const settle = () => new Promise((r) => setTimeout(r, 150)); // obavijesti se spremaju u pozadini

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'PROBNA')`, [KO]);
  await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES
    (${P1}, $1, '5/1', 400, '[{"name":"VINOGRAD","area_m2":400}]', ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((0 0, 20 0, 20 20, 0 20, 0 0))', 3765), 4326))),
    (${P2}, $1, '5/2', 400, '[]', ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((20 0, 40 0, 40 20, 20 20, 20 0))', 3765), 4326)))`, [KO]);
  await q(`UPDATE parcel SET geom = ST_Multi(ST_Translate(geom, 16.2, 46.2)) WHERE ko_id = $1`, [KO]);
});

afterAll(async () => {
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`DELETE FROM app_user WHERE email LIKE '%-${run}@test.hr'`);
  await app.close();
  await pool.end();
});

describe('prije lansiranja', () => {
  let owner: string, other: string, buyer: string, admin: string, listingId: string;

  it('kupac prati česticu, zainteresiran je i sprema pretragu prije nego što postoji oglas', async () => {
    owner = await register('vl'); other = await register('drugi'); buyer = await register('ku'); admin = await register('adm');
    await q(`UPDATE app_user SET role = 'admin' WHERE email = $1`, [`adm-${run}@test.hr`]);
    admin = (await call('POST', '/api/auth/login', undefined, { email: `adm-${run}@test.hr`, password: 'tajna1234' })).body.token;
    const i = await call('PUT', `/api/parcels/${P2}/interest`, buyer);
    expect(i.body).toMatchObject({ interest_count: 1, i_am_interested: true });
    expect((await call('GET', `/api/parcels/${P2}`)).body.interest_count).toBe(1);
    const [c] = await q<{ x: number; y: number }>(`SELECT ST_X(ST_Centroid(geom)) AS x, ST_Y(ST_Centroid(geom)) AS y FROM parcel WHERE id = ${P1}`);
    const d = 0.01;
    const search = await call('POST', '/api/searches', buyer, {
      name: 'Vinogradi kod Probne', landUse: 'VINOGRAD', maxPrice: 30000,
      area: [[c.x - d, c.y - d], [c.x + d, c.y - d], [c.x + d, c.y + d], [c.x - d, c.y + d]],
    });
    expect(search.status).toBe(200);
  });

  it('cijena je obavezna i jedna čestica ima samo jedan aktivan oglas', async () => {
    expect((await call('POST', '/api/listings', owner, { kind: 'zemljiste', title: 'Vinograd', priceEur: 1, parcelIds: [P1, P2] })).status).toBe(400);
    const r = await call('POST', '/api/listings', owner, { kind: 'zemljiste', title: 'Vinograd', priceEur: 25000, parcelIds: [P1, P2] });
    expect(r.status).toBe(200);
    listingId = r.body.id;
    expect(r.body.interest_count).toBe(1);
    for (const t of ['osobna', 'zk_izvadak']) {
      const d = doc(t);
      await app.inject({ method: 'POST', url: `/api/listings/${listingId}/documents`, payload: d.payload, headers: { ...d.headers, authorization: `Bearer ${owner}` } });
    }
    expect((await call('POST', `/api/listings/${listingId}/submit`, owner)).status).toBe(200);
    const dup = await call('POST', '/api/listings', other, { kind: 'zemljiste', title: 'Isti vinograd jeftinije', priceEur: 20000, parcelIds: [P1] });
    expect(dup.status).toBe(409);
  });

  it('odobrenje obavještava zainteresirane i spremljenu pretragu, jednom', async () => {
    expect((await call('POST', `/api/admin/listings/${listingId}/decision`, admin, { approve: true })).status).toBe(200);
    await settle();
    const n = (await call('GET', '/api/notifications', buyer)).body;
    expect(n.filter((x: any) => x.listing_id === listingId)).toHaveLength(1);
    expect((await call('GET', '/api/me', buyer)).body.notifications).toBeGreaterThan(0);
    const s = (await call('GET', '/api/searches', buyer)).body;
    expect(s[0].matches).toBe(1);
  });

  it('Polja: vrsta zemlje iz katastra, promjena vrste, opis međe i susjedi', async () => {
    const live = async () => {
      const [b] = await q<{ x: number; y: number }>(`SELECT ST_X(ST_Centroid(geom)) AS x, ST_Y(ST_Centroid(geom)) AS y FROM parcel WHERE id = ${P1}`);
      const bbox = [b.x - 0.002, b.y - 0.002, b.x + 0.002, b.y + 0.002].join(',');
      return { bbox, l: (await call('GET', `/api/listings/live?bbox=${bbox}`)).body.find((x: any) => x.id === listingId) };
    };
    expect((await live()).l).toMatchObject({ land_type: 'vinograd' });
    expect((await live()).l.geometry.type).toMatch(/Polygon/);
    const sides = [{ dir: 0, text: 'Ovuda se dolazi.' }, { dir: 4, text: '' }];
    const p = await call('PATCH', `/api/listings/${listingId}`, owner, { landType: 'maslinik', sides });
    expect(p.body).toMatchObject({ land_type: 'maslinik', kind: 'zemljiste', sides });
    expect((await call('PATCH', `/api/listings/${listingId}`, owner, { landType: 'pustinja' })).status).toBe(400);
    expect((await call('PATCH', `/api/listings/${listingId}`, owner, { priceEur: 25000 })).body).toMatchObject({ land_type: 'maslinik', sides });
    expect((await call('GET', `/api/parcels/${P1}`)).body.listing).toMatchObject({ land_type: 'maslinik', sides });
    await call('POST', '/api/searches', buyer, { name: 'Samo šume', landType: 'suma' });
    await call('POST', '/api/searches', buyer, { name: 'Maslinici', landType: 'maslinik' });
    const s = (await call('GET', '/api/searches', buyer)).body;
    expect(s.find((x: any) => x.name === 'Samo šume').land_type).toBe('suma');
    expect(s.find((x: any) => x.name === 'Maslinici').matches).toBeGreaterThan(0);
    // maslinik i voćnjak dijele pločicu na karti, pa ih ista spremljena pretraga nalazi oboje
    await call('PATCH', `/api/listings/${listingId}`, owner, { landType: 'vocnjak' });
    expect((await call('GET', '/api/searches', buyer)).body.find((x: any) => x.name === 'Maslinici').matches).toBeGreaterThan(0);
    await call('PATCH', `/api/listings/${listingId}`, owner, { landType: 'maslinik' });
    const { bbox } = await live();
    expect((await call('GET', `/api/around?bbox=${bbox}`)).body.parcels.length).toBeGreaterThanOrEqual(2);
    expect((await call('GET', '/api/around?bbox=13,42,19,46')).status).toBe(400);
  });

  it('povijest cijene i obavijest o padu cijene pratiteljima', async () => {
    await call('PUT', `/api/favorites/${P1}`, buyer);
    expect((await call('PATCH', `/api/listings/${listingId}`, owner, { priceEur: 22000 })).status).toBe(200);
    await settle();
    const p = (await call('GET', `/api/parcels/${P1}`)).body;
    expect(p.listing.price_history.map((h: any) => h.price_eur)).toEqual([25000, 22000]);
    const n = (await call('GET', '/api/notifications', buyer)).body;
    expect(n.some((x: any) => x.kind === 'price_drop')).toBe(true);
    const fav = (await call('GET', '/api/favorites', buyer)).body;
    expect(fav[0]).toMatchObject({ price_eur: 22000, land_type: 'maslinik', owner_name: 'vl T.' });
    expect(fav[0].geometry.type).toBe('MultiPolygon');
  });

  it('nepotvrđen oglas nestaje s karte nakon 30 dana, potvrda ga vraća', async () => {
    await q(`UPDATE listing SET confirmed_at = now() - interval '31 days' WHERE id = $1`, [listingId]);
    expect((await call('GET', `/api/parcels/${P1}`)).body.listing).toBeNull();
    const c = await call('POST', `/api/listings/${listingId}/confirm`, owner);
    expect(c.status).toBe(200);
    expect((await call('GET', `/api/parcels/${P1}`)).body.listing).not.toBeNull();
  });

  it('ista poruka na mnogo oglasa se blokira; rok za odgovor vidi vlasnik', async () => {
    const r = await call('POST', `/api/listings/${listingId}/inquiries`, buyer, { body: 'Zanima me, javite se.' });
    expect(r.status).toBe(200);
    const list = (await call('GET', '/api/conversations', owner)).body;
    expect(list[0].reply_due).toBeTruthy();
    // isti tekst već poslan na 3 druga oglasa u zadnja 24 sata
    const others = await q<{ id: string }>(`SELECT id FROM listing WHERE id <> $1 LIMIT 3`, [listingId]);
    if (others.length === 3) {
      const [{ id: buyerId }] = await q<{ id: string }>(`SELECT id FROM app_user WHERE email = $1`, [`ku-${run}@test.hr`]);
      for (const o of others) {
        const [cv] = await q<{ id: string }>(`INSERT INTO conversation (listing_id, buyer_id) VALUES ($1, $2) ON CONFLICT (listing_id, buyer_id) DO UPDATE SET listing_id = EXCLUDED.listing_id RETURNING id`, [o.id, buyerId]);
        await q(`INSERT INTO message (conversation_id, sender_id, body) VALUES ($1, $2, 'Kupujem odmah, nazovite.')`, [cv.id, buyerId]);
      }
      expect((await call('POST', `/api/listings/${listingId}/inquiries`, buyer, { body: 'Kupujem odmah, nazovite.' })).status).toBe(429);
      await q(`DELETE FROM conversation WHERE buyer_id = $1 AND listing_id = ANY($2::uuid[])`, [buyerId, others.map((o) => o.id)]);
    }
  });

  it('javna stranica za dijeljenje i GeoJSON k.o. za rad bez signala', async () => {
    const page = await app.inject({ method: 'GET', url: `/o/${listingId}` });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('og:title');
    expect(page.body).toContain('5/1, 5/2');
    const geo = await app.inject({ method: 'GET', url: `/api/ko/${KO}/parcels.geojson` });
    expect(geo.json().features).toHaveLength(2);
  });

  it('prodaja obavještava pratitelje', async () => {
    expect((await call('PATCH', `/api/listings/${listingId}`, owner, { status: 'sold' })).status).toBe(200);
    await settle();
    expect((await call('GET', '/api/notifications', buyer)).body.some((x: any) => x.kind === 'sold')).toBe(true);
  });
});

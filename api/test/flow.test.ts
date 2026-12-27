/**
 * Cijeli tok MVP-a na stvarnoj PostGIS bazi (DATABASE_URL), s malom testnom k.o. 999999:
 * vlasnik odmah objavi oglas -> osobna i oznaka provjerenog vlasnika -> prijava -> pretplata -> kupac šalje upit.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';

const KO = 999999;
const run = Date.now();
let app: FastifyInstance;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}

async function register(name: string) {
  const r = await call('POST', '/api/auth/register', undefined, { email: `${name}-${run}@test.hr`, password: 'tajna1234', displayName: `${name} Testić` });
  expect(r.status).toBe(200);
  return r.body.token as string;
}

function multipart(docType: string, filename: string, mime: string) {
  const boundary = '----zemljica' + Math.random().toString(16).slice(2);
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="doc_type"\r\n\r\n${docType}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`),
    Buffer.from('%PDF-1.4 test'),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'TESTNA')`, [KO]);
  // dvije susjedne čestice kod Varaždina (EPSG:3765 -> 4326)
  await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES
    (9999990001, $1, '1/1', 400, '[{"name":"ORANICA","area_m2":400}]', ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((0 0, 20 0, 20 20, 0 20, 0 0))', 3765), 4326))),
    (9999990002, $1, '1/2', 400, '[]', ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((20 0, 40 0, 40 20, 20 20, 20 0))', 3765), 4326)))`, [KO]);
  await q(`UPDATE parcel SET geom = ST_Multi(ST_Translate(geom, 16.3, 46.3)) WHERE ko_id = $1`, [KO]);
  await q(`UPDATE cadastral_municipality SET extent = (SELECT ST_Envelope(ST_Extent(geom)::geometry) FROM parcel WHERE ko_id = $1) WHERE id = $1`, [KO]);
});

afterAll(async () => {
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`DELETE FROM app_user WHERE email LIKE '%-${run}@test.hr'`);
  await app.close();
  await pool.end();
});

describe('tok: oglas, provjera, pretplata, upit', () => {
  let owner: string, buyer: string, admin: string, listingId: string, convId: string;
  let center: { lng: number; lat: number };

  const sendId = async () => {
    const m = multipart('osobna', 'osobna.pdf', 'application/pdf');
    const r = await app.inject({ method: 'POST', url: `/api/listings/${listingId}/documents`, payload: m.body, headers: { ...m.headers, authorization: `Bearer ${owner}` } });
    expect(r.statusCode).toBe(200);
    return call('POST', `/api/listings/${listingId}/submit`, owner);
  };

  it('pronalazi česticu dodirom i pretragom', async () => {
    const [p] = (await call('GET', `/api/parcels/search?ko=${KO}&broj=1`)).body;
    expect(p.broj).toBe('1/1');
    center = { lng: p.lng, lat: p.lat };
    const at = await call('GET', `/api/parcels/at?lng=${p.lng}&lat=${p.lat}`);
    expect(at.status).toBe(200);
    expect(at.body).toMatchObject({ broj: '1/1', ko_name: 'TESTNA', listing: null });
  });

  it('vlasnik izrađuje oglas na dvije čestice i odmah ga objavljuje', async () => {
    owner = await register('vlasnik');
    buyer = await register('kupac');
    const r = await call('POST', '/api/listings', owner, { kind: 'zemljiste', title: 'Oranica', description: 'Test', priceEur: 20000, parcelIds: [9999990001, 9999990002] });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('draft');
    expect(r.body.parcels).toHaveLength(2);
    listingId = r.body.id;

    // bez potvrđenog mobitela nema objave, a tuđi oglas se ne može objaviti
    expect((await call('POST', `/api/listings/${listingId}/publish`, owner, { ownerName: 'Vlasnik Testić' })).status).toBe(400);
    expect((await call('POST', `/api/listings/${listingId}/publish`, buyer, { ownerName: 'Vlasnik Testić' })).status).toBe(403);
    await q('UPDATE app_user SET phone = $2 WHERE email = $1', [`vlasnik-${run}@test.hr`, `+3859${String(run).slice(-8)}`]);
    expect((await call('POST', `/api/listings/${listingId}/publish`, owner, { ownerName: 'Vlasnik' })).status).toBe(400);
    const s = await call('POST', `/api/listings/${listingId}/publish`, owner, { ownerName: 'Vlasnik Testić' });
    expect(s.body).toMatchObject({ status: 'approved', is_live: true, verified_at: null, owner_full_name: 'Vlasnik Testić' });
    const at = await call('GET', `/api/parcels/at?lng=${center.lng}&lat=${center.lat}`);
    expect(at.body.listing).toMatchObject({ id: listingId, verified_at: null });
    expect(JSON.stringify(at.body)).not.toMatch(/Testić|\+385/);
  });

  it('druga osoba ne može oglasiti istu česticu', async () => {
    const r = await call('POST', '/api/listings', buyer, { kind: 'zemljiste', title: 'Tuđe', priceEur: 1000, parcelIds: [9999990001] });
    expect(r.status).toBe(409);
  });

  it('osobna donosi oznaku provjerenog vlasnika, a oglas je cijelo vrijeme javan', async () => {
    expect((await call('GET', '/api/admin/reviews', owner)).status).toBe(403);
    const adminToken = await register('admin');
    await q(`UPDATE app_user SET role = 'admin' WHERE email = $1`, [`admin-${run}@test.hr`]);
    admin = (await call('POST', '/api/auth/login', undefined, { email: `admin-${run}@test.hr`, password: 'tajna1234' })).body.token;
    void adminToken;
    const queue = (await call('GET', '/api/admin/reviews', admin)).body;
    expect(queue.some((l: any) => l.id === listingId)).toBe(true);
    // bez osobne nema oznake; poklapanje imena je zasebna bilješka i miče oglas iz reda
    expect((await call('POST', `/api/admin/listings/${listingId}/decision`, admin, { approve: true })).status).toBe(400);
    expect((await call('POST', `/api/admin/listings/${listingId}/name-match`, owner)).status).toBe(403);
    expect((await call('POST', `/api/admin/listings/${listingId}/name-match`, admin)).body).toMatchObject({ verified_at: null, is_live: true });
    expect((await call('GET', '/api/admin/reviews', admin)).body.some((l: any) => l.id === listingId)).toBe(false);
    await sendId();
    const d = await call('POST', `/api/admin/listings/${listingId}/decision`, admin, { approve: true });
    expect(d.body.status).toBe('approved');
    expect(d.body.verified_at).toBeTruthy();
    expect(d.body.is_live).toBe(true);
    expect((await call('GET', '/api/config')).body.subscriptionsEnabled).toBe(false);
    const at = await call('GET', `/api/parcels/at?lng=${center.lng}&lat=${center.lat}`);
    expect(at.body.listing).toMatchObject({ id: listingId, price_eur: 20000, owner_name: 'vlasnik T.' });
    expect(JSON.stringify(at.body)).not.toContain('@test.hr');
  });

  it('prijavljen oglas se skriva dok vlasnik ne pošalje osobnu', async () => {
    const report = (b: object) => call('POST', `/api/listings/${listingId}/report`, undefined, b);
    expect((await report({ reason: 'vlasnik' })).status).toBe(400); // bez kontakta mu se ne možemo javiti
    expect((await report({ reason: 'vlasnik', contact: '091 000 0000', note: 'To je moja oranica' })).status).toBe(200);
    const queue = (await call('GET', '/api/admin/reviews', admin)).body;
    expect(queue[0]).toMatchObject({ id: listingId, reports: [{ reason: 'vlasnik', contact: '091 000 0000' }] });
    expect((await call('GET', `/api/listings/${listingId}`, owner)).body).not.toHaveProperty('reports');
    expect((await call('POST', `/api/admin/listings/${listingId}/decision`, admin, { approve: false })).status).toBe(400);
    const hid = await call('POST', `/api/admin/listings/${listingId}/decision`, admin, { approve: false, note: 'Ime se ne poklapa' });
    expect(hid.body).toMatchObject({ status: 'rejected', is_live: false, verified_at: null });
    expect((await call('POST', `/api/listings/${listingId}/publish`, owner, { ownerName: 'Vlasnik Testić' })).status).toBe(400);
    expect((await call('PATCH', `/api/listings/${listingId}`, owner, { status: 'approved' })).status).toBe(400);
    expect((await sendId()).body).toMatchObject({ status: 'pending_review', is_live: false });
    const back = await call('POST', `/api/admin/listings/${listingId}/decision`, admin, { approve: true });
    expect(back.body).toMatchObject({ status: 'approved', is_live: true });
    expect((await call('GET', '/api/admin/reviews', admin)).body.some((l: any) => l.id === listingId)).toBe(false);
  });

  it('kupac šalje upit, vlasnik odgovara, nepročitane se broje', async () => {
    expect((await call('POST', `/api/listings/${listingId}/inquiries`, owner, { body: 'sam sebi' })).status).toBe(400);
    const r = await call('POST', `/api/listings/${listingId}/inquiries`, buyer, { body: 'Je li cijena dogovorna?' });
    convId = r.body.conversationId;
    expect((await call('GET', '/api/me', owner)).body.unread).toBe(1);
    const conv = await call('GET', `/api/conversations/${convId}`, owner);
    expect(conv.body).toMatchObject({ i_am_owner: true, other_name: 'kupac T.' });
    expect((await call('GET', '/api/me', owner)).body.unread).toBe(0);
    await call('POST', `/api/conversations/${convId}/messages`, owner, { body: 'Jest.' });
    const list = (await call('GET', '/api/conversations', buyer)).body;
    expect(list[0]).toMatchObject({ id: convId, unread: 1, last_body: 'Jest.' });
    // treća osoba ne vidi razgovor
    const stranger = await register('stranac');
    expect((await call('GET', `/api/conversations/${convId}`, stranger)).status).toBe(403);
  });

  it('kad je pretplata uključena, oglas bez pretplate nije javan', async () => {
    await q(`UPDATE app_setting SET value = 'true' WHERE key = 'require_subscription'`);
    try {
      let at = await call('GET', `/api/parcels/at?lng=${center.lng}&lat=${center.lat}`);
      expect(at.body.listing).toBeNull();
      await call('POST', `/api/listings/${listingId}/subscribe`, owner);
      at = await call('GET', `/api/parcels/at?lng=${center.lng}&lat=${center.lat}`);
      expect(at.body.listing?.id).toBe(listingId);
      await call('POST', `/api/listings/${listingId}/unsubscribe`, owner);
      at = await call('GET', `/api/parcels/at?lng=${center.lng}&lat=${center.lat}`);
      expect(at.body.listing).toBeNull();
    } finally {
      await q(`UPDATE app_setting SET value = 'false' WHERE key = 'require_subscription'`);
    }
  });

  it('vlasnikova rečenica, bilješke rukom i fotografija', async () => {
    const notes = [{ t: 'line', pts: [[100, 100], [200, 150], [300, 120]] }, { t: 'text', x: 400, y: 300, s: 'smokva, 60 god.' }];
    const r = await call('PATCH', `/api/listings/${listingId}`, owner, { ownerQuote: 'Tu je djed posadio prve masline.', notes,
      story: [{ year: '1952.', text: 'Djed je posadio orah.' }], day: { morning: '6:40 sunce u kuhinji', noon: 'hlad pod orahom', evening: 'zalazak iza vrta' } });
    expect(r.status).toBe(200);
    expect((await call('PATCH', `/api/listings/${listingId}`, buyer, { ownerQuote: 'x' })).status).toBe(403);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const boundary = '----foto';
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="z.png"\r\nContent-Type: image/png\r\n\r\n`), png, Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const upload = () => app.inject({ method: 'POST', url: `/api/listings/${listingId}/photos`, payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, authorization: `Bearer ${owner}` } });
    expect((await upload()).statusCode).toBe(200);
    const up2 = await upload();
    expect(up2.statusCode).toBe(200);
    expect(up2.json().photos).toHaveLength(2);
    const at = await call('GET', `/api/parcels/at?lng=${center.lng}&lat=${center.lat}`);
    expect(at.body.listing).toMatchObject({ owner_quote: 'Tu je djed posadio prve masline.' });
    expect(at.body.listing.photos).toHaveLength(2);
    expect(at.body.listing.notes).toHaveLength(2);
    expect(at.body.listing.story).toEqual([{ year: '1952.', text: 'Djed je posadio orah.' }]);
    expect(at.body.listing.day.noon).toBe('hlad pod orahom');
    expect(JSON.stringify(at.body)).not.toContain('photo_path');
    const [p1, p2] = at.body.listing.photos;
    const img = await app.inject({ method: 'GET', url: `/api/listings/${listingId}/photos/${p1}` });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    const del = await call('DELETE', `/api/listings/${listingId}/photos/${p2}`, owner);
    expect(del.body.photos).toEqual([p1]);
  });

  it('vraća vektorsku pločicu sa česticama', async () => {
    const z = 18, n = 2 ** z;
    const x = Math.floor(((center.lng + 180) / 360) * n);
    const y = Math.floor(((1 - Math.asinh(Math.tan((center.lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    const res = await app.inject({ method: 'GET', url: `/tiles/${z}/${x}/${y}.pbf` });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.length).toBeGreaterThan(20);
  });
});

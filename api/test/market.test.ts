/** Tržište: moje zemljište, zahtjevi kupaca, privatni upiti, ponude, blokiranje, potražnja. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { demandRange } from '../src/routes/market.js';

const KO = 999996;
const P = (n: number) => 9999960000 + n;
const run = Date.now();
const X0 = 520000, Y0 = 5080000;
let app: FastifyInstance;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
async function register(name: string) {
  const r = await call('POST', '/api/auth/register', undefined, { email: `${name}-${run}@trziste.hr`, password: 'tajna1234', displayName: `${name[0].toUpperCase()}${name.slice(1)} Testić` });
  return r.body.token as string;
}
const square = (col: number, size = 30) => {
  const x = X0 + col * 100, y = Y0;
  return `ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((${x} ${y}, ${x + size} ${y}, ${x + size} ${y + size}, ${x} ${y + size}, ${x} ${y}))', 3765), 4326))`;
};
let area: [number, number][];

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'TRŽIŠTE')`, [KO]);
  for (const n of [1, 2, 3]) {
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, $3, 900, '[{"name":"VINOGRAD","area_m2":900}]', ${square(n)})`, [P(n), KO, `7${n}/2`]);
  }
  const [b] = await q<{ w: number; s: number; e: number; n: number }>(
    `SELECT ST_XMin(e) AS w, ST_YMin(e) AS s, ST_XMax(e) AS e, ST_YMax(e) AS n FROM (SELECT ST_Expand(ST_Extent(geom), 0.001) AS e FROM parcel WHERE ko_id = $1) x`, [KO]);
  area = [[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n]];
});

afterAll(async () => {
  await q(`DELETE FROM app_user WHERE email LIKE '%-${run}@trziste.hr'`);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await app.close();
  await pool.end();
});

describe('tržište', () => {
  let owner: string, buyer: string, b2: string, b3: string, admin: string;
  let requestId: string, convId: string;

  it('potražnja se pokazuje tek od tri osobe, kao raspon', () => {
    expect(demandRange(2)).toBeNull();
    expect(demandRange(3)).toBe('3–5');
    expect(demandRange(8)).toBe('6–10');
    expect(demandRange(40)).toBe('20+');
  });

  it('vlasnik označi zemljište; najniža cijena ostaje privatna', async () => {
    owner = await register('vl'); buyer = await register('ku'); b2 = await register('k2'); b3 = await register('k3'); admin = await register('adm');
    await q(`UPDATE app_user SET role = 'admin' WHERE email = $1`, [`adm-${run}@trziste.hr`]);
    admin = (await call('POST', '/api/auth/login', undefined, { email: `adm-${run}@trziste.hr`, password: 'tajna1234' })).body.token;
    expect((await call('PUT', `/api/land/${P(1)}`, owner, { mode: 'private', minPriceEur: 30000 })).status).toBe(200);
    expect((await call('PUT', `/api/land/${P(2)}`, owner, { mode: 'public', exchange: true })).status).toBe(200);
    const mine = await call('GET', '/api/land', owner);
    expect(mine.body).toHaveLength(2);
    expect(mine.body.find((x: any) => x.parcel_id === P(1))).toMatchObject({ mode: 'private', min_price_eur: 30000, demand: null });
    // drugi korisnik vidi samo javnu oznaku, bez cijene
    const seen = await call('GET', `/api/parcels/${P(2)}`, buyer);
    expect(seen.body.open_to_sell).toEqual([expect.objectContaining({ name: 'Vl T.', exchange: true })]);
    expect(JSON.stringify(seen.body)).not.toContain('30000');
    expect((await call('GET', `/api/parcels/${P(1)}`, buyer)).body.open_to_sell).toEqual([]);
    expect((await call('GET', `/api/parcels/${P(1)}`, owner)).body.my_land).toMatchObject({ mode: 'private' });
  });

  it('kupac piše vlasniku javne oznake bez oglasa', async () => {
    const landId = (await call('GET', `/api/parcels/${P(2)}`, buyer)).body.open_to_sell[0].id;
    const r = await call('POST', `/api/land/${landId}/contact`, buyer, { body: 'Dobar dan, zanima me vinograd.' });
    expect(r.status).toBe(200);
    const list = await call('GET', '/api/conversations', owner);
    expect(list.body[0]).toMatchObject({ i_am_owner: true, parcel_broj: '72/2', listing_id: null });
    expect(list.body[0].listing_title).toContain('k.č. 72/2');
    expect((await call('GET', '/api/me', owner)).body.unread).toBe(1);
  });

  it('zahtjev kupca vidi privatnu priliku bez broja čestice', async () => {
    const r = await call('POST', '/api/requests', buyer, { name: 'Vinograd do 40.000', area, budgetEur: 40000, landType: 'vinograd', minAreaM2: 500 });
    expect(r.status).toBe(200);
    requestId = r.body.id;
    const m = await call('GET', `/api/requests/${requestId}/matches`, buyer);
    expect(m.body.private).toHaveLength(1);
    expect(m.body.private[0]).toMatchObject({ ko_name: 'TRŽIŠTE', approx_area_m2: 900, land_type: 'vinograd' });
    expect(m.body.private[0].broj).toBeUndefined();
    expect(m.body.marks).toEqual([expect.objectContaining({ broj: '72/2' })]);
    // budžet ispod vlasnikove najniže cijene: privatna prilika se ne pokazuje
    const low = await call('POST', '/api/requests', b2, { name: 'Jeftino', area, budgetEur: 10000 });
    expect((await call('GET', `/api/requests/${low.body.id}/matches`, b2)).body.private).toHaveLength(0);
    expect((await call('POST', '/api/requests', b2, { name: 'Bez područja' })).status).toBe(400);
  });

  it('anonimna potražnja: dvoje je premalo, troje se pokazuje kao raspon', async () => {
    expect((await call('GET', `/api/land/${P(1)}/demand`, owner)).body.requests).toBeNull();
    await call('POST', '/api/requests', b3, { name: 'Bilo što ovdje', area, shareDemand: true });
    const d = await call('GET', `/api/land/${P(1)}/demand`, owner);
    expect(d.body.requests).toBe('3–5');
    // tko ne želi biti u potražnji, ne broji se
    await call('POST', '/api/requests', admin, { name: 'Tajno', area, shareDemand: false });
    expect((await call('GET', `/api/land/${P(1)}/demand`, owner)).body.requests).toBe('3–5');
  });

  it('privatni upit: vlasnik prihvaća i otvara se privatni razgovor', async () => {
    const landId = (await call('GET', `/api/requests/${requestId}/matches`, buyer)).body.private[0].land_id;
    const i = await call('POST', `/api/requests/${requestId}/matches/${landId}/interest`, buyer, { note: 'Tražim vinograd za obitelj.', budgetFrom: 25000, budgetTo: 35000 });
    expect(i.status).toBe(200);
    expect((await call('POST', `/api/requests/${requestId}/matches/${landId}/interest`, buyer, {})).status).toBe(409);
    const inbox = await call('GET', '/api/inquiries', owner);
    expect(inbox.body[0]).toMatchObject({ status: 'pending', broj: '71/2', budget_from: 25000, buyer_name: 'Ku T.' });
    expect((await call('POST', `/api/inquiries/${inbox.body[0].id}/accept`, buyer)).status).toBe(404);
    const a = await call('POST', `/api/inquiries/${inbox.body[0].id}/accept`, owner);
    expect(a.body.status).toBe('accepted');
    convId = a.body.conversationId;
    const conv = await call('GET', `/api/conversations/${convId}`, buyer);
    expect(conv.body).toMatchObject({ private: true, i_am_owner: false });
    expect(conv.body.messages[0].body).toContain('35.000 €');
    expect((await call('GET', `/api/requests/${requestId}/matches`, buyer)).body.private[0]).toMatchObject({ inquiry_status: 'accepted', conversation_id: convId });
  });

  it('ponude i protuponude: jedna otvorena, samo druga strana odgovara', async () => {
    let o = await call('POST', `/api/conversations/${convId}/offers`, buyer, { priceEur: 28000, conditions: 'Plaćanje odjednom', days: 7 });
    expect(o.status).toBe(200);
    const first = o.body[0].id;
    expect((await call('POST', `/api/offers/${first}/accept`, buyer)).status).toBe(403);
    o = await call('POST', `/api/conversations/${convId}/offers`, owner, { priceEur: 33000 });
    expect(o.body.map((x: any) => x.status)).toEqual(['replaced', 'open']);
    const counter = o.body[1].id;
    expect((await call('POST', `/api/offers/${first}/accept`, owner)).status).toBe(400);
    expect((await call('POST', `/api/offers/${counter}/withdraw`, buyer)).status).toBe(403);
    o = await call('POST', `/api/offers/${counter}/accept`, buyer);
    expect(o.body[1]).toMatchObject({ status: 'accepted', mine: false, price_eur: 33000 });
    expect((await call('GET', `/api/conversations/${convId}/offers`, b2)).status).toBe(403);
  });

  it('blokiranje zaustavlja poruke, a prijava nosi dokaze', async () => {
    expect((await call('POST', `/api/conversations/${convId}/block`, owner)).status).toBe(200);
    expect((await call('POST', `/api/conversations/${convId}/messages`, buyer, { body: 'Halo?' })).status).toBe(403);
    expect((await call('GET', `/api/conversations/${convId}`, owner)).body).toMatchObject({ blocked: true, i_blocked: true });
    const r = await call('POST', `/api/conversations/${convId}/report`, owner, { reason: 'Neugodne poruke' });
    expect(r.status).toBe(200);
    const reports = await call('GET', '/api/admin/reports', admin);
    const mine = reports.body.find((x: any) => x.id === r.body.id);
    expect(mine.evidence.messages.length).toBeGreaterThan(0);
    expect(mine.evidence.offers).toHaveLength(2);
    expect((await call('GET', '/api/admin/reports', buyer)).status).toBe(403);
    await call('DELETE', `/api/conversations/${convId}/block`, owner);
    expect((await call('POST', `/api/conversations/${convId}/messages`, buyer, { body: 'Hvala!' })).status).toBe(200);
  });

  it('karta potražnje zbraja javne oznake u ćelijama', async () => {
    await call('PUT', `/api/parcels/${P(3)}/interest`, b2);
    const [c] = await q<{ x: number; y: number }>(`SELECT ST_X(ST_Centroid(geom)) AS x, ST_Y(ST_Centroid(geom)) AS y FROM parcel WHERE id = $1`, [P(2)]);
    const cells = await call('GET', `/api/demand/cells?bbox=${c.x - 0.02},${c.y - 0.02},${c.x + 0.02},${c.y + 0.02}`);
    const sum = (k: 'buy' | 'sell') => cells.body.reduce((s: number, x: any) => s + x[k], 0);
    expect(sum('buy')).toBe(1);
    expect(sum('sell')).toBe(1); // samo javna oznaka; privatno zemljište se ne vidi
  });

  it('uklanjanje zemljišta završava privatne pregovore; povlačenje zahtjeva briše upite', async () => {
    expect((await call('DELETE', `/api/land/${P(1)}`, owner)).status).toBe(200);
    const conv = await call('GET', `/api/conversations/${convId}`, buyer);
    expect(conv.body.ended_at).toBeTruthy();
    expect((await call('POST', `/api/conversations/${convId}/messages`, buyer, { body: 'Još nešto' })).status).toBe(400);
    expect((await call('DELETE', `/api/requests/${requestId}`, buyer)).status).toBe(200);
    expect((await call('GET', '/api/inquiries', owner)).body).toHaveLength(0);
    // razgovor i ponude ostaju u povijesti
    expect((await call('GET', `/api/conversations/${convId}/offers`, buyer)).body).toHaveLength(2);
  });
});

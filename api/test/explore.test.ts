/** Istraživanje karte: krug, susjedne čestice, spajanje, usporedive cijene, izvoz. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { connected } from '../src/routes/explore.js';

const KO = 999997;
const ID = (n: number) => 9999970000 + n;
const run = Date.now();
const X0 = 512000, Y0 = 5091000; // HTRS96/TM, negdje u Hrvatskoj, daleko od ostalih testova
let app: FastifyInstance;

async function call(method: string, url: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
/** Kvadrat 20 × 20 m u stupcu i retku mreže. */
const square = (col: number, row: number) => {
  const x = X0 + col * 20, y = Y0 + row * 20;
  return `ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((${x} ${y}, ${x + 20} ${y}, ${x + 20} ${y + 20}, ${x} ${y + 20}, ${x} ${y}))', 3765), 4326))`;
};

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'ISTRAŽIVANJE')`, [KO]);
  // mreža 3 × 2: čestice 1..6; čestica 7 dodiruje česticu 6 samo u jednom kutu
  const cells: [number, number, number][] = [[1, 0, 0], [2, 1, 0], [3, 2, 0], [4, 0, 1], [5, 1, 1], [6, 2, 1], [7, 3, 2]];
  for (const [n, c, r] of cells) {
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, $3, 400, '[{"name":"VINOGRAD","area_m2":400}]', ${square(c, r)})`, [ID(n), KO, `${n}/1`]);
  }
  const owner = await q<{ id: string }>(`INSERT INTO app_user (email, password_hash, display_name) VALUES ($1, 'x', 'Vlasnik Istraživanja') RETURNING id`, [`ist-${run}@test.hr`]);
  // četiri javna vinograda različitih cijena
  for (const [n, price] of [[1, 20000], [2, 24000], [3, 28000], [4, 32000]]) {
    const [l] = await q<{ id: string }>(
      `INSERT INTO listing (owner_id, kind, title, price_eur, status, verified_at, confirmed_at) VALUES ($1, 'zemljiste', $2, $3, 'approved', now(), now()) RETURNING id`,
      [owner[0].id, `Vinograd ${n}`, price]);
    await q('INSERT INTO listing_parcel (listing_id, parcel_id) VALUES ($1, $2)', [l.id, ID(n)]);
  }
});

afterAll(async () => {
  await q('DELETE FROM listing WHERE id IN (SELECT listing_id FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE p.ko_id = $1)', [KO]);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`DELETE FROM app_user WHERE email = $1`, [`ist-${run}@test.hr`]);
  await app.close();
  await pool.end();
});

describe('istraživanje karte', () => {
  it('krug vraća oglase od najbližeg i ukupan broj', async () => {
    const [c] = await q<{ x: number; y: number }>(`SELECT ST_X(ST_Centroid(geom)) AS x, ST_Y(ST_Centroid(geom)) AS y FROM parcel WHERE id = $1`, [ID(1)]);
    const near = await call('GET', `/api/listings/radius?lng=${c.x}&lat=${c.y}&r=50`);
    expect(near.status).toBe(200);
    expect(near.body.total).toBe(4); // 1 u središtu, 2 i 4 na 20 m, 3 na 40 m
    expect(near.body.items[0]).toMatchObject({ title: 'Vinograd 1', dist_m: 0 });
    expect((await call('GET', `/api/listings/radius?lng=${c.x}&lat=${c.y}&r=50&limit=2`)).body.items).toHaveLength(2);
    const page2 = await call('GET', `/api/listings/radius?lng=${c.x}&lat=${c.y}&r=50&offset=3`);
    expect(page2.body).toMatchObject({ total: 4, items: [{ title: 'Vinograd 3' }] });
    expect((await call('GET', `/api/listings/radius?lng=${c.x}&lat=${c.y}&r=30`)).body.total).toBe(3);
    expect((await call('GET', `/api/listings/radius?lng=${c.x}&lat=${c.y}&r=5`)).status).toBe(400);
  });

  it('susjedne čestice dijele rub, a dodir u jednoj točki se ne računa', async () => {
    const a = await call('GET', `/api/parcels/${ID(5)}/adjacent`);
    expect(a.body.map((x: any) => x.id).sort()).toEqual([ID(2), ID(4), ID(6)]);
    expect(a.body[0].shared_m).toBeCloseTo(20, 0);
    const corner = await call('GET', `/api/parcels/${ID(6)}/adjacent`);
    expect(corner.body.map((x: any) => x.id)).not.toContain(ID(7));
  });

  it('odabir susjednih zbraja površinu i odbija nepovezane', async () => {
    const g = await call('POST', '/api/parcels/group', { ids: [ID(1), ID(2), ID(5)] });
    expect(g.status).toBe(200);
    expect(g.body.area_m2).toBe(1200);
    expect(g.body.geometry.type).toMatch(/Polygon/);
    expect((await call('POST', '/api/parcels/group', { ids: [ID(1), ID(3)] })).status).toBe(400);
    expect((await call('POST', '/api/parcels/group', { ids: [ID(6), ID(7)] })).status).toBe(400);
    expect((await call('POST', '/api/parcels/group', { ids: Array.from({ length: 21 }, (_, i) => ID(i)) })).status).toBe(400);
    expect(connected([1, 2, 3], [[1, 2], [2, 3]])).toBe(true);
    expect(connected([1, 2, 3], [[1, 2]])).toBe(false);
  });

  it('usporedive cijene traže barem tri druga oglasa', async () => {
    const c = await call('GET', `/api/parcels/${ID(1)}/comparables`);
    expect(c.body).toMatchObject({ use: 'VINOGRAD', count: 3, enough: true, median_eur_m2: 70, min_eur_m2: 60, max_eur_m2: 80, this_eur_m2: 50 });
    // čestica bez oglasa: sva četiri oglasa su usporediva
    expect((await call('GET', `/api/parcels/${ID(6)}/comparables`)).body).toMatchObject({ count: 4, median_eur_m2: 65, this_eur_m2: null });
    await q(`UPDATE listing SET status = 'paused' WHERE title IN ('Vinograd 3', 'Vinograd 4') AND owner_id = (SELECT id FROM app_user WHERE email = $1)`, [`ist-${run}@test.hr`]);
    expect((await call('GET', `/api/parcels/${ID(1)}/comparables`)).body).toMatchObject({ count: 1, enough: false, median_eur_m2: null, items: [] });
  });

  it('izvoz daje GeoJSON s brojem čestice i cijenom', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/parcels/export', payload: { ids: [ID(1), ID(6)] } });
    expect(r.headers['content-type']).toContain('geo+json');
    const fc = JSON.parse(r.body);
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].properties).toMatchObject({ broj: '1/1', ko: 'ISTRAŽIVANJE', povrsina_m2: 400, cijena_eur: 20000 });
    expect(fc.features[1].properties.cijena_eur).toBeNull();
  });
});

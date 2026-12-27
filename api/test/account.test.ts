/** Faza 3: javna imovina, adrese, kod za oporavak, lozinka, brisanje računa, sinkronizacija spremljenih. */
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { applyRefs } from '../src/import/public-assets.js';
import { importAddressStream, parseAddress } from '../src/import/addresses.js';
import { parseRef } from '../src/lib/publicAssets.js';

const KO = 999995;
const P = (n: number) => 9999950000 + n;
const run = Date.now();
let app: FastifyInstance;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
const email = (n: string) => `${n}-${run}@racun.hr`;
async function register(name: string) {
  const r = await call('POST', '/api/auth/register', undefined, { email: email(name), password: 'tajna1234', displayName: `${name} Testić` });
  return r.body.token as string;
}
const square = (col: number) => {
  const x = 530000 + col * 100, y = 5070000;
  return `ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((${x} ${y}, ${x + 30} ${y}, ${x + 30} ${y + 30}, ${x} ${y + 30}, ${x} ${y}))', 3765), 4326))`;
};
const member = (id: number, label: string, pos: string) =>
  `<wfs:member><ad:Address gml:id="Address.${id}"><ad:position><gml:Point srsName="http://www.opengis.net/def/crs/EPSG/0/3035"><gml:pos>${pos}</gml:pos></gml:Point></ad:position><ad:alternativeIdentifier>${label}</ad:alternativeIdentifier></ad:Address></wfs:member>`;

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'JAVNA-TEST')`, [KO]);
  for (const n of [1, 2, 3]) {
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, $3, 900, '[{"name":"ORANICA","area_m2":900}]', ${square(n)})`, [P(n), KO, `5${n}/1`]);
  }
});

afterAll(async () => {
  await q(`DELETE FROM app_user WHERE email LIKE '%-${run}@racun.hr'`);
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q('DELETE FROM address WHERE id >= 990000000');
  await app.close();
  await pool.end();
});

describe('javna imovina', () => {
  let owner: string, admin: string;

  it('čita samo broj čestice, uz oznaku "DIO"', () => {
    expect(parseRef('51/1')).toEqual({ broj: '51/1', partial: false });
    expect(parseRef('dio 52/1')).toEqual({ broj: '52/1', partial: true });
    expect(parseRef('Ulica 5, Zagreb')).toBeNull();
  });

  it('čestica iz registra ne može se prodavati ni označiti kao otvorena za prodaju', async () => {
    owner = await register('vlasnik');
    const r = await applyRefs([{ ko: 'Javna - Test', kc: '51/1' }, { ko: 'JAVNA-TEST', kc: 'DIO 52/1' }, { ko: 'NEPOSTOJEĆA', kc: '1' }], '2026-12-20');
    expect(r.matched).toBe(2);
    const p = await call('GET', `/api/parcels/${P(1)}`);
    expect(p.body.public_asset).toMatchObject({ status: 'public_record', partial: false, as_of: '2026-12-20' });
    expect((await call('GET', `/api/parcels/${P(2)}`)).body.public_asset.partial).toBe(true);
    expect((await call('GET', `/api/parcels/${P(3)}`)).body.public_asset.status).toBe('unverified');
    const l = await call('POST', '/api/listings', owner, { kind: 'zemljiste', title: 'Javna oranica', description: 'Opis', priceEur: 1000, parcelIds: [P(1)] });
    expect(l.status).toBe(403);
    expect((await call('PUT', `/api/land/${P(2)}`, owner, { mode: 'public' })).status).toBe(403);
    expect((await call('PUT', `/api/land/${P(2)}`, owner, { mode: 'curious' })).status).toBe(200);
    expect((await call('PUT', `/api/parcels/${P(1)}/interest`, owner)).status).toBe(403);
  });

  it('administrator ručno isključuje česticu', async () => {
    await register('admin');
    await q(`UPDATE app_user SET role = 'admin' WHERE email = $1`, [email('admin')]);
    admin = (await call('POST', '/api/auth/login', undefined, { email: email('admin'), password: 'tajna1234' })).body.token;
    expect((await call('POST', '/api/admin/public-parcels', owner, { koId: KO, broj: '53/1' })).status).toBe(403);
    expect((await call('POST', '/api/admin/public-parcels', admin, { koId: KO, broj: '53/1', note: 'put' })).status).toBe(200);
    expect((await call('GET', `/api/parcels/${P(3)}`)).body.public_asset.status).toBe('public');
    await call('DELETE', `/api/admin/public-parcels/${P(3)}`, admin);
    expect((await call('GET', `/api/parcels/${P(3)}`)).body.public_asset.status).toBe('unverified');
  });
});

describe('adrese', () => {
  it('uvoz iz INSPIRE GML-a i traženje bez kvačica, u bilo kojem redu', async () => {
    const row = parseAddress(member(990000001, 'Ulica Pavleka Miškine 12, Varaždin', '2569000 4813000'));
    expect(row).toMatchObject({ srid: 3035, x: 4813000, y: 2569000, town: 'Varaždin' });
    const xml = '<wfs:FeatureCollection>' + [
      member(990000001, 'Ulica Pavleka Miškine 12, Varaždin', '2569000 4813000'),
      member(990000002, 'Ulica Pavleka Miškine 120, Varaždin', '2569010 4813010'),
      member(990000003, 'Školska ulica 5A, Ledinec', '2570000 4814000'),
    ].join('') + '</wfs:FeatureCollection>';
    expect(await importAddressStream(Readable.from([xml.slice(0, 300), xml.slice(300)]))).toBe(3);
    const a = await call('GET', '/api/addresses?q=' + encodeURIComponent('varazdin miskine 12'));
    expect(a.body.map((x: any) => x.label)).toEqual(['Ulica Pavleka Miškine 12, Varaždin']);
    expect(a.body[0].lng).toBeGreaterThan(16); expect(a.body[0].lat).toBeGreaterThan(46);
    expect((await call('GET', '/api/addresses?q=' + encodeURIComponent('Školska 5a'))).body[0].label).toBe('Školska ulica 5A, Ledinec');
    expect((await call('GET', '/api/addresses?q=12')).body).toEqual([]);
  });
});

describe('račun', () => {
  it('kod za oporavak vrijedi jednom i odjavljuje stare prijave', async () => {
    const t = await register('oporavak');
    expect((await call('POST', '/api/auth/recovery/issue', t, { password: 'kriva' })).status).toBe(400);
    const { code } = (await call('POST', '/api/auth/recovery/issue', t, { password: 'tajna1234' })).body;
    expect(code).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect((await call('GET', '/api/me', t)).body.has_recovery).toBe(true);
    const r = await call('POST', '/api/auth/recover', undefined, { email: email('oporavak'), code: code.toLowerCase(), password: 'novaLozinka1' });
    expect(r.status).toBe(200);
    expect((await call('GET', '/api/me', t)).status).toBe(401);
    expect((await call('GET', '/api/me', r.body.token)).status).toBe(200);
    expect((await call('POST', '/api/auth/recover', undefined, { email: email('oporavak'), code, password: 'josJedna12' })).status).toBe(400);
  });

  it('promjena lozinke i brisanje računa', async () => {
    const t = await register('lozinka');
    const c = await call('POST', '/api/auth/password', t, { old: 'tajna1234', password: 'druga12345' });
    expect(c.status).toBe(200);
    expect((await call('GET', '/api/me', t)).status).toBe(401);
    expect((await call('POST', '/api/auth/login', undefined, { email: email('lozinka'), password: 'druga12345' })).status).toBe(200);
    expect((await call('DELETE', '/api/me', c.body.token, { password: 'kriva' })).status).toBe(400);
    expect((await call('DELETE', '/api/me', c.body.token, { password: 'druga12345' })).status).toBe(200);
    expect((await call('POST', '/api/auth/login', undefined, { email: email('lozinka'), password: 'druga12345' })).status).toBe(401);
  });

  it('spremljeno u pregledniku spaja se s računom', async () => {
    const t = await register('spremljeno');
    await call('PUT', `/api/favorites/${P(3)}`, t);
    const r = await call('POST', '/api/favorites/sync', t, { ids: [P(1), P(2), 123] });
    expect(r.body.ids.sort()).toEqual([P(1), P(2), P(3)].sort());
  });
});

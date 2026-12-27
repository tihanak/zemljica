/** Faza 5: privatna karta (oglasi s drugih stranica, jednokratna poveznica za prodavatelja) i pregled Slovenije. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { gursUrl, inSlovenia, parseGursParcels } from '../src/lib/slovenia.js';
import { toFeatures } from '../src/routes/slovenia.js';

const KO = 999993;
const P = (n: number) => 9999930000 + n;
const run = Date.now();
let app: FastifyInstance;

async function call(method: string, url: string, token?: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body };
}
async function register(name: string) {
  const r = await call('POST', '/api/auth/register', undefined, { email: `${name}-${run}@karta.hr`, password: 'tajna1234', displayName: `${name} Testić` });
  return r.body.token as string;
}
// kvadrat 30 × 30 m u HTRS96/TM; točka ulaza računa se iz istih koordinata
const X = 531000, Y = 5071000;
const square = `ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((${X} ${Y}, ${X + 30} ${Y}, ${X + 30} ${Y + 30}, ${X} ${Y + 30}, ${X} ${Y}))', 3765), 4326))`;
const pointAt = async (dx: number) =>
  (await q<{ lng: number; lat: number }>(`SELECT ST_X(p) AS lng, ST_Y(p) AS lat FROM ST_Transform(ST_SetSRID(ST_MakePoint(${X + dx}, ${Y + 15}), 3765), 4326) p`))[0];

let buyer: string, other: string;
beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'KARTA-TEST')`, [KO]);
  await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, '77/1', 900, '[]', ${square})`, [P(1), KO]);
  buyer = await register('kupac');
  other = await register('drugi');
});
afterAll(async () => {
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await app.close();
  await pool.end();
});

describe('privatna karta', () => {
  let id: string, token: string;
  it('sprema oglas samo za vlasnika', async () => {
    const r = await call('POST', '/api/leads', buyer, { title: 'Građevinsko zemljište 900 m²', place: 'Biškupec', url: 'https://oglasnik.example/oglas-1', area_m2: 900, price_eur: 45000, lng: 16.3, lat: 46.3 });
    expect(r.status).toBe(200);
    id = r.body.id;
    expect(r.body.link_active).toBe(false);
    expect((await call('GET', '/api/leads', other)).body.leads).toHaveLength(0);
    expect((await call('GET', '/api/leads', buyer)).body.leads[0].title).toContain('900');
    expect((await call('PATCH', `/api/leads/${id}`, other, { note: 'x' })).status).toBe(404);
    expect((await call('POST', '/api/leads', buyer, { title: 'Loše', url: 'javascript:alert(1)' })).status).toBe(400);
  });

  it('nova poveznica poništava staru; prodavatelj vidi samo osnovno', async () => {
    const old = (await call('POST', `/api/leads/${id}/link`, buyer)).body.token;
    const r = await call('POST', `/api/leads/${id}/link`, buyer);
    token = r.body.token;
    expect(r.body.path).toBe(`/odgovor/${token}`);
    expect((await call('GET', `/api/lead-link/${old}`)).status).toBe(404);
    const pre = await call('GET', `/api/lead-link/${token}`);
    expect(pre.status).toBe(200);
    expect(pre.body).toMatchObject({ place: 'Biškupec', area_m2: 900, near_m: 120 });
    expect(pre.body.price_eur).toBeUndefined();
    expect(pre.body.url).toBeUndefined();
    const stored = await q(`SELECT token_hash FROM lead WHERE id = $1`, [id]);
    expect(stored[0].token_hash).not.toBe(token);
    expect(stored[0].token_hash).toHaveLength(64);
  });

  it('ulaz mora biti blizu čestice, odgovor je jednokratan', async () => {
    const far = await pointAt(400);
    expect((await call('POST', `/api/lead-link/${token}`, undefined, { parcel_id: P(1), entrance: far })).status).toBe(400);
    const near = await pointAt(40);
    expect((await call('POST', `/api/lead-link/${token}`, undefined, { parcel_id: P(1), entrance: near })).status).toBe(200);
    expect((await call('POST', `/api/lead-link/${token}`, undefined, { parcel_id: P(1), entrance: near })).status).toBe(404);
    const list = (await call('GET', '/api/leads', buyer)).body;
    expect(list.unread).toBe(1);
    expect(list.leads[0]).toMatchObject({ parcel_id: P(1), broj: '77/1', ko_name: 'KARTA-TEST', link_active: false });
    expect(list.leads[0].parcel_geom.type).toBe('MultiPolygon');
    await call('POST', `/api/leads/${id}/seen`, buyer, { seen: true });
    expect((await call('GET', '/api/leads', buyer)).body.unread).toBe(0);
  });

  it('nakon odgovora se ne mijenja što je oglas, ali cijena i bilješka da', async () => {
    expect((await call('PATCH', `/api/leads/${id}`, buyer, { place: 'Drugdje' })).status).toBe(409);
    const ok = await call('PATCH', `/api/leads/${id}`, buyer, { price_eur: 42000, note: 'Pogledati u proljeće' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ price_eur: 42000, note: 'Pogledati u proljeće', place: 'Biškupec' });
    expect((await call('POST', `/api/leads/${id}/link`, buyer)).status).toBe(409);
  });

  it('povučena poveznica više ne radi; brisanje', async () => {
    const l = (await call('POST', '/api/leads', buyer, { title: 'Drugi oglas' })).body;
    const t = (await call('POST', `/api/leads/${l.id}/link`, buyer)).body.token;
    await call('POST', `/api/leads/${l.id}/revoke`, buyer);
    expect((await call('GET', `/api/lead-link/${t}`)).status).toBe(410);
    expect((await call('DELETE', `/api/leads/${l.id}`, buyer)).status).toBe(200);
    expect((await call('GET', '/api/leads', buyer)).body.leads).toHaveLength(1);
  });
});

const GML = `<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:SI.GURS.KN="x">
<wfs:member><SI.GURS.KN:PARCELE gml:id="P1"><SI.GURS.KN:KO_ID>2605</SI.GURS.KN:KO_ID><SI.GURS.KN:ST_PARCELE>1234/5</SI.GURS.KN:ST_PARCELE><SI.GURS.KN:POVRSINA>650</SI.GURS.KN:POVRSINA><SI.GURS.KN:NAZIV>BREŽICE</SI.GURS.KN:NAZIV>
<SI.GURS.KN:GEOM><gml:Polygon srsName="urn:ogc:def:crs:EPSG::3794"><gml:exterior><gml:LinearRing><gml:posList>540000 85000 540030 85000 540030 85020 540000 85020 540000 85000</gml:posList></gml:LinearRing></gml:exterior>
<gml:interior><gml:LinearRing><gml:posList>540010 85005 540012 85005 540012 85007 540010 85005</gml:posList></gml:LinearRing></gml:interior></gml:Polygon></SI.GURS.KN:GEOM></SI.GURS.KN:PARCELE></wfs:member>
<wfs:member><SI.GURS.KN:PARCELE gml:id="P2"><SI.GURS.KN:KO_ID>2605</SI.GURS.KN:KO_ID><SI.GURS.KN:ST_PARCELE>9</SI.GURS.KN:ST_PARCELE></SI.GURS.KN:PARCELE></wfs:member>
</wfs:FeatureCollection>`;

describe('Slovenija (GURS)', () => {
  it('čita GML i pretvara u WGS84', async () => {
    const rows = parseGursParcels(GML);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ko_id: '2605', broj: '1234/5', area_m2: 650, ko_name: 'BREŽICE' });
    const [f] = await toFeatures(GML);
    expect(f.id).toBe('SI2605:1234/5');
    expect(f.geometry.type).toBe('MultiPolygon');
    expect(f.geometry.coordinates[0]).toHaveLength(2); // vanjski prsten + rupa
    const [lng, lat] = f.geometry.coordinates[0][0][0];
    expect(lng).toBeGreaterThan(15.4); expect(lng).toBeLessThan(15.7);
    expect(lat).toBeGreaterThan(45.8); expect(lat).toBeLessThan(46.1);
  });
  it('okvir i adresa upita', async () => {
    expect(inSlovenia(540000, 85000)).toBe(true);
    expect(inSlovenia(700000, 85000)).toBe(false);
    expect(gursUrl(540000, 85000)).toContain('bbox=539580.0,84580.0,540420.0,85420.0,urn:ogc:def:crs:EPSG::3794');
    expect((await call('GET', '/api/si/parcels?lng=16.3&lat=45.0')).status).toBe(400);
  });
});

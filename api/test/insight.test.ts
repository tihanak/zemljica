/** Faza 4: slični oblici, vrijeme vožnje, sadržaji, prostorni planovi, pametna pretraga. */
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { importOsm } from '../src/import/osm.js';
import { reverseDijkstra } from '../src/lib/roads.js';
import { maskOf, similarity, variants } from '../src/lib/shape.js';
import { plansAt } from '../src/routes/insight.js';

const KO = 999994;
const P = (n: number) => 9999940000 + n;
const X0 = 600000, Y0 = 5000000; // EPSG:3765, daleko od pravih podataka
let app: FastifyInstance;
let hadOsm = 0;

async function call(method: string, url: string, payload?: any) {
  const res = await app.inject({ method: method as any, url, payload });
  return { status: res.statusCode, body: res.json() };
}
const poly = (pts: number[][]) => `ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((${[...pts, pts[0]].map((p) => p.join(' ')).join(', ')}))', 3765), 4326))`;
const rect = (x: number, y: number, w: number, h: number) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const lonlat = async (x: number, y: number) =>
  (await q<{ lng: number; lat: number }>(`SELECT ST_X(g) AS lng, ST_Y(g) AS lat FROM (SELECT ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), 3765), 4326) AS g) s`, [x, y]))[0];

beforeAll(async () => {
  await migrate(() => {});
  app = await buildApp();
  hadOsm = (await q<{ n: number }>('SELECT count(*)::int AS n FROM road_edge'))[0].n;
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'POKUS')`, [KO]);
  const parcels: [number, string, string, string][] = [
    [1, '1/1', rect(X0, Y0, 20, 60), 'ORANICA'],          // 1.200 m², izduženo
    [2, '2/1', rect(X0 + 100, Y0, 21, 58), 'ORANICA'],    // sličan oblik i površina
    [3, '3/1', poly([[X0 + 200, Y0], [X0 + 260, Y0], [X0 + 260, Y0 + 10], [X0 + 210, Y0 + 10], [X0 + 210, Y0 + 30], [X0 + 200, Y0 + 30]]), 'ORANICA'], // L oblik
    [4, '4/1', rect(X0, Y0 + 2000, 30, 30), 'LIVADA'],    // 900 m², 2 km sjevernije
    [5, '5/1', rect(X0 + 50, Y0, 5, 300), 'PUT'],         // put: pametna pretraga ga preskače
  ];
  for (const [n, broj, g, use] of parcels) {
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, land_use, geom) VALUES ($1, $2, $3, ST_Area(ST_Transform(${g}, 3765)), $4, ${g})`, [P(n), KO, broj, JSON.stringify([{ name: use, area_m2: 0 }])]);
  }
  await q(`INSERT INTO parcel_terrain (parcel_id, slope_pct, aspect_deg, elev_min, elev_max) VALUES ($1, 1.5, NULL, 100, 101), ($2, 12, 180, 100, 108), ($3, 3, 90, 100, 102), ($4, 2, 170, 120, 121)`, [P(1), P(2), P(3), P(4)]);
});

afterAll(async () => {
  await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
  if (!hadOsm) await q('TRUNCATE poi, road_node, road_edge, osm_snapshot');
  await app.close();
  await pool.end();
});

describe('oblici', () => {
  it('pravokutnik je sličan zakrenutom pravokutniku, a ne L obliku', () => {
    const r = (w: number, h: number) => [[[[0, 0], [w, 0], [w, h], [0, h], [0, 0]]]] as [number, number][][][];
    const a = variants(maskOf(r(20, 60)));
    const turned = [[[[0, 0], [60, 20], [53, 39], [-7, 19], [0, 0]]]] as [number, number][][][];
    expect(similarity(a, maskOf(turned))).toBeGreaterThan(0.85);
    const l = [[[[0, 0], [60, 0], [60, 10], [10, 10], [10, 30], [0, 30], [0, 0]]]] as [number, number][][][];
    expect(similarity(a, maskOf(l))).toBeLessThan(0.6);
  });

  it('slični oblici u krugu oko čestice', async () => {
    const r = await call('POST', `/api/parcels/${P(1)}/similar`, { radiusM: 1000, tolerance: 25, threshold: 0.7 });
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: any) => x.id)).toEqual([P(2)]);
    expect(r.body.items[0].score).toBeGreaterThanOrEqual(85);
  });

  it('nacrtani oblik (pikseli, y prema dolje) nalazi L česticu', async () => {
    const c = await lonlat(X0 + 100, Y0 + 30);
    const L = [[10, 10], [250, 10], [250, 50], [50, 50], [50, 130], [10, 130]];
    const r = await call('POST', '/api/parcels/find', { near: { ...c, radiusM: 800 }, shape: L, shapeThreshold: 0.75 });
    expect(r.status).toBe(200);
    expect(r.body.items[0].id).toBe(P(3));
    expect(r.body.items.map((x: any) => x.id)).not.toContain(P(1));
  });
});

describe('Ivanovi filtri pretrage', () => {
  it('širina, duljina, smjer dulje osi, put, javna imovina, more, nacrtano područje', async () => {
    const c = await lonlat(X0 + 100, Y0 + 30);
    const near = { ...c, radiusM: 800 };
    const ids = async (b: any) => { const r = await call('POST', '/api/parcels/find', { near, ...b }); expect(r.status).toBe(200); return r.body.items.map((x: any) => x.id).sort(); };
    expect(await ids({ minWidth: 19, minLength: 55 })).toEqual([P(1), P(2), P(3)].sort());
    expect(await ids({ minWidth: 25 })).toEqual([P(3)]);
    expect(await ids({ axis: 'NS' })).toEqual([P(1), P(2)].sort());
    expect(await ids({ axis: 'EW' })).toEqual([P(3)]);
    expect(await ids({ maxRoadM: 40 })).toEqual([P(1)]);
    const one = (await call('POST', '/api/parcels/find', { near, minWidth: 19, axis: 'NS', sort: 'small' })).body.items[0];
    expect(one).toMatchObject({ id: P(1), axis: 'NS' });
    expect(one.width_m).toBeCloseTo(20, 0); expect(one.length_m).toBeCloseTo(60, 0);
    await q(`INSERT INTO public_parcel (parcel_id, source) VALUES ($1, 'operator') ON CONFLICT DO NOTHING`, [P(2)]);
    expect(await ids({ axis: 'NS' })).toEqual([P(1)]);
    expect(await ids({ axis: 'NS', includePublic: true })).toEqual([P(1), P(2)].sort());
    await q('DELETE FROM public_parcel WHERE parcel_id = $1', [P(2)]);
    expect(await ids({ maxCoastKm: 5 })).toEqual([]);
    expect((await ids({ maxCoastKm: 250 })).length).toBeGreaterThan(0);
    const a = [await lonlat(X0 - 10, Y0 - 10), await lonlat(X0 + 40, Y0 - 10), await lonlat(X0 + 40, Y0 + 80), await lonlat(X0 - 10, Y0 + 80)].map((p) => [p.lng, p.lat]);
    const r = await call('POST', '/api/parcels/find', { area: a });
    expect(r.body.items.map((x: any) => x.id)).toEqual([P(1)]);
  });
});

describe('pametna pretraga', () => {
  it('traži mjesto i filtrira površinu, vrstu, nagib i stranu; put preskače', async () => {
    const c = await lonlat(X0 + 100, Y0 + 30);
    expect((await call('POST', '/api/parcels/find', { minArea: 100 })).status).toBe(400);
    const all = await call('POST', '/api/parcels/find', { near: { ...c, radiusM: 500 } });
    expect(all.body.items.map((x: any) => x.id).sort()).toEqual([P(1), P(2), P(3)].sort());
    const flat = await call('POST', '/api/parcels/find', { koIds: [KO], maxSlope: 5, landTypes: ['oranica'], minArea: 1000 });
    expect(flat.body.items.map((x: any) => x.id)).toEqual([P(1)]);
    const south = await call('POST', '/api/parcels/find', { koIds: [KO], aspect: 'S', minArea: 1000, landTypes: ['oranica'] });
    expect(south.body.items.map((x: any) => x.id).sort()).toEqual([P(1), P(2)].sort()); // ravna (bez strane) ne ispada
    const meadow = await call('POST', '/api/parcels/find', { koIds: [KO], landTypes: ['livada'], sort: 'large' });
    expect(meadow.body.items.map((x: any) => x.id)).toEqual([P(4)]);
  });
});

describe('ceste, sadržaji, planovi', () => {
  it('Dijkstra unatrag poštuje jednosmjerne ulice', () => {
    const e = [{ source: 1, target: 2, seconds: 10, oneway: true }, { source: 2, target: 3, seconds: 5, oneway: false }];
    const t = reverseDijkstra(e, 3, 100);
    expect(t.get(1)).toBe(15);
    expect(reverseDijkstra(e, 1, 100).has(2)).toBe(false); // s 2 se ne može natrag na 1
  });

  it('uvoz OSM-a, najbliži sadržaji i vrijeme vožnje u pretrazi', async () => {
    if (hadOsm) return; // ne diraj pravu mrežu u razvojnoj bazi
    const a = await lonlat(X0 + 10, Y0 + 30), b = await lonlat(X0 + 10, Y0 + 2015), s = await lonlat(X0 + 120, Y0 + 40);
    const lines = [
      { type: 'Feature', id: 'w1', properties: { highway: 'secondary' }, geometry: { type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] } },
      { type: 'Feature', id: 'n2', properties: { amenity: 'school', name: 'OŠ Pokus' }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } },
      { type: 'Feature', id: 'w3', properties: { shop: 'supermarket', name: 'Trgovina' }, geometry: { type: 'Polygon', coordinates: [[[b.lng, b.lat], [b.lng + 0.0001, b.lat], [b.lng, b.lat + 0.0001], [b.lng, b.lat]]] } },
    ].map((f) => '\x1e' + JSON.stringify(f)).join('\n');
    const r = await importOsm(Readable.from([lines]), '2026-12-11');
    expect(r).toMatchObject({ pois: 2, edges: 1 });
    const near = await call('GET', `/api/parcels/${P(1)}/nearby`);
    expect(near.body.as_of).toBe('2026-12-11');
    expect(near.body.items[0]).toMatchObject({ kind: 'school', name: 'OŠ Pokus' });
    expect(near.body.items[0].distance_m).toBeLessThan(150);
    // 2 km sekundarnom cestom (53 km/h) ≈ 3 minute
    const d = await call('GET', `/api/parcels/${P(1)}/drive?lng=${b.lng}&lat=${b.lat}`);
    expect(d.body.minutes).toBe(3);
    const f = await call('POST', '/api/parcels/find', { drive: { ...b, minutes: 5 }, amenities: { school: 0.5 } });
    expect(f.status, JSON.stringify(f.body)).toBe(200);
    expect(f.body.items.map((x: any) => x.id)).toContain(P(1));
    expect(f.body.items.every((x: any) => x.minutes <= 5)).toBe(true);
  });

  it('prostorni planovi po obuhvatu, prvo s imenom mjesta', () => {
    const list = plansAt(430000, 5054250, 'Čeglje');
    expect(list.length).toBeGreaterThan(0);
    expect(list[0].title).toMatch(/Čeglje/);
    expect(list[0].wms).toBe('https://gis1.mgipu.hr/srv1/PPRasterZ01_Public/wms');
    expect(plansAt(0, 0)).toEqual([]);
  });
});

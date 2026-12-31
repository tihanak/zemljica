/** Klima: izračun iz datoteke, more, požar, poplava i pretraga po klimi. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { floodAt } from '../src/lib/flood.js';
import { byClimate, parseIntent } from '../../web/src/lib/intent.js';
import { climateAt, coverAt, fireLevel, fitsClimate, seaAt } from '../src/lib/weather.js';

const KO = 999989, ID = 9999890001, COAST = 9999890002;

describe('klima', () => {
  it('Varaždin odgovara mjerenjima postaje (1991.–2020.: 11,7 °C, 866 mm, 116 kišnih dana)', () => {
    const c = climateAt(46.3, 16.33, 172)!;
    expect(Math.abs(c.year.mean - 11.7)).toBeLessThan(0.5);
    expect(Math.abs(c.year.rain_mm - 866)).toBeLessThan(60);
    expect(Math.abs(c.year.rain_days - 116)).toBeLessThan(8);
    expect(c.months).toHaveLength(12);
    expect(c.months[6].mean).toBeGreaterThan(c.months[0].mean + 15);
    expect(c.coastal).toBe(false);
  });
  it('viša čestica je hladnija i ima više mraza', () => {
    const low = climateAt(46.3, 16.33, 170)!, high = climateAt(46.3, 16.33, 570)!;
    expect(low.year.mean - high.year.mean).toBeCloseTo(2.6, 1);
    expect(high.year.frost_days).toBeGreaterThan(low.year.frost_days);
    expect(high.frost.last!).toBeGreaterThan(low.frost.last!);
  });
  it('otok bez svoje kopnene ćelije dobiva najbližu, bez vrućih dana koje model uz more podcjenjuje', () => {
    const vis = climateAt(43.05, 16.15, 30)!;
    expect(vis.coastal).toBe(true);
    expect(vis.year.hot_days).toBeNull();
    expect(vis.frost.last).toBeNull();
  });
  it('izvan Hrvatske nema podataka', () => expect(climateAt(52.5, 13.4, 40)).toBeNull());
});

describe('požar, more i poplava', () => {
  it('ocjena požara traži i vrijeme i raslinje, a uz Jadran je stroža', () => {
    expect([fireLevel(60, 5, 5, true), fireLevel(5, 90, 5, true), fireLevel(20, 60, 0, true), fireLevel(20, 60, 0, false), fireLevel(45, 60, 0, false)]).toEqual([0, 0, 2, 1, 2]);
    expect(climateAt(43.74, 15.9, 50)!.fire.high).toBeGreaterThan(climateAt(46.3, 16.33, 172)!.fire.high * 3);
  });
  it('raslinje: šuma na Papuku, malo šume u Zagrebu, izvan mreže ništa', () => {
    expect(coverAt(45.51, 17.66).wood).toBeGreaterThan(80);
    expect(coverAt(45.813, 15.977).wood).toBeLessThan(30);
    expect(coverAt(52, 13)).toEqual({ wood: 0, grass: 0 });
  });
  it('more je ljeti toplije nego zimi, a u unutrašnjosti ga nema', () => {
    const m = seaAt(43.5, 16.44)!.months;
    expect(m[7]).toBeGreaterThan(24); expect(m[1]).toBeLessThan(16);
    expect(seaAt(46.3, 16.33)).toBeNull();
  });
  it('poplava uzima najčešći razred i najveću dubinu ispod međe', () => {
    const g = { lat1: 46, lon0: 16, n: 10, ny: 2, nx: 3, cells: new Uint8Array([0, 4 | (6 << 3), 2 | (2 << 3), 0, 0, 0]) };
    expect(floodAt([[16.05, 45.95]], g)).toEqual({ years: null, depth_m: null });
    expect(floodAt([[16.15, 45.95], [16.25, 45.95]], g)).toEqual({ years: 20, depth_m: 1.5 });
    expect(floodAt([[20, 40]], g)).toBeNull();
    expect(floodAt([[16.05, 45.95]], null)).toBeNull();
  });
});

describe('pretraga po klimi', () => {
  it('riječi postaju pragovi', () => {
    expect(parseIntent('puno sunca, malo mraza', [])).toMatchObject({ minSunHours: 2500, maxFrostDays: 20 });
    expect(parseIntent('oranica bez mraza i malo kiše', [])).toMatchObject({ landTypes: ['oranica'], maxFrostDays: 5, maxRainDays: 110 });
    expect(parseIntent('lots of sun, little frost, cool summers', [])).toMatchObject({ minSunHours: 2500, maxFrostDays: 20, maxHotDays: 10 });
    expect(parseIntent('najviše sunca', []).sort).toBe('sunny');
    expect(byClimate(parseIntent('sunčana strana, do 50.000 €', []))).toBe(false);
  });
  it('nepoznat broj vrućih dana ne prolazi uvjet o vrućini', () => {
    const y = climateAt(43.05, 16.15, 30)!.year;
    expect(fitsClimate(y, { minSunHours: 2500, maxFrostDays: 20 })).toBe(true);
    expect(fitsClimate(y, { maxHotDays: 30 })).toBe(false);
  });
});

describe('API', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    await migrate(() => {});
    app = await buildApp();
    await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
    await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'POKUS VRIJEME')`, [KO]);
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, geom, land_use) VALUES ($1, $2, '1/1', 1000, ST_Multi(ST_MakeEnvelope(16.33, 46.3, 16.3305, 46.3003, 4326)), '[{"name":"ORANICA"}]'), ($3, $2, '1/2', 1000, ST_Multi(ST_MakeEnvelope(16.44, 43.53, 16.4405, 43.5303, 4326)), '[{"name":"MASLINIK"}]')`, [ID, KO, COAST]);
    const u = await q<{ id: string }>(`INSERT INTO app_user (email, display_name, password_hash) VALUES ('klima@pokus.hr', 'Klima', 'x') RETURNING id`);
    for (const id of [ID, COAST]) {
      const l = await q<{ id: string }>(`INSERT INTO listing (owner_id, kind, title, price_eur, status, verified_at, confirmed_at) VALUES ($1, 'zemljiste', 'POKUS KLIMA', 1000, 'approved', now(), now()) RETURNING id`, [u[0].id]);
      await q('INSERT INTO listing_parcel (listing_id, parcel_id) VALUES ($1, $2)', [l[0].id, id]);
    }
  });
  afterAll(async () => {
    await q(`DELETE FROM listing WHERE title = 'POKUS KLIMA'`); await q(`DELETE FROM app_user WHERE email = 'klima@pokus.hr'`);
    await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
    await app.close(); await pool.end();
  });
  it('klima čestice', async () => {
    const r = await app.inject(`/api/parcels/${ID}/climate`);
    expect(r.statusCode).toBe(200);
    expect(r.json().climate.year.sunny).toBeGreaterThan(100);
  });
  it('more se vraća samo uz obalu', async () => {
    expect((await app.inject(`/api/parcels/${ID}/climate`)).json().sea).toBeNull();
    const { sea } = (await app.inject(`/api/parcels/${COAST}/climate`)).json();
    expect(sea.months).toHaveLength(12); expect(sea.distance_m).toBeLessThan(15000);
  });
  it('cijela Hrvatska: klima odvaja kontinent od obale, a bez mjesta se traži samo uz izričit odabir', async () => {
    const find = async (payload: object) => (await app.inject({ method: 'POST', url: '/api/parcels/find', payload })).json();
    const mine = async (payload: object) => (await find({ everywhere: true, limit: 50, ...payload })).items.filter((x: any) => [ID, COAST].includes(Number(x.id))).map((x: any) => Number(x.id));
    expect((await mine({})).sort()).toEqual([ID, COAST]);
    expect(await mine({ minSunHours: 2500, maxFrostDays: 40 })).toEqual([COAST]);
    expect(await mine({ maxHotDays: 30 })).toEqual([ID]);
    expect(await mine({ sort: 'sunny' })).toEqual([COAST, ID]);
    const r = await find({ near: { lng: 16.33, lat: 46.3, radiusM: 1000 }, maxRainDays: 130 });
    expect(r.items.find((x: any) => Number(x.id) === ID).climate).toMatchObject({ rain_days: expect.any(Number) });
    expect((await app.inject({ method: 'POST', url: '/api/parcels/find', payload: { minSunHours: 2000 } })).statusCode).toBe(400);
  });
  it('nepoznata čestica', async () => expect((await app.inject('/api/parcels/1/climate')).statusCode).toBe(404));
});

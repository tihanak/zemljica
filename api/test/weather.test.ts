/** Vrijeme i klima: izračun iz datoteke klime, dani prognoze, indeks zraka i ponašanje kad izvor ne radi. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { pool, q } from '../src/db.js';
import { airIndex, climateAt, daysOf, gaussCell, localHour, skyOf, type HourRow } from '../src/lib/weather.js';

const KO = 999989, ID = 9999890001;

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

describe('prognoza', () => {
  const row = (h: number, x: Partial<HourRow> = {}): HourRow => ({ h, t: 5, mm: 0, snow: 0, cloud: 10, u: 0, v: -5, gust: 10, ...x });
  const start = Date.UTC(2026, 11, 30, 23) / 3600000; // ponoć 31. 12. u Zagrebu
  it('dan počinje u ponoć po hrvatskom vremenu, zimi i ljeti', () => {
    expect(localHour(start)).toEqual({ date: '2026-12-31', hour: 0 });
    expect(localHour(Date.UTC(2027, 6, 1, 22) / 3600000)).toEqual({ date: '2027-07-02', hour: 0 });
  });
  it('zbraja sate u dane i izostavlja nepotpun dan', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(start + i, { t: i % 24, mm: i < 4 ? 1 : 0 }));
    const d = daysOf(rows);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ date: '2026-12-31', min: 0, max: 23, rain_mm: 4, sky: 'rain', wind_kmh: 18, gust_kmh: 36, wind_from: 0 });
  });
  it('oznaka neba', () => {
    expect([skyOf(10, 0, 0), skyOf(50, 0.4, 0), skyOf(90, 0, 0), skyOf(90, 5, 1), skyOf(90, 5, 4)]).toEqual(['sun', 'partly', 'cloud', 'rain', 'snow']);
  });
  it('ćelija mreže O1280 za Varaždin', () => expect(gaussCell(46.3, 16.33)).toBe(782574));
});

it('indeks zraka uzima najlošiji sastojak', () => {
  const ok = { pm2_5: 5, pm10: 10, no2: 8, o3: 50, so2: 2 };
  expect(airIndex(ok).level).toBe(0);
  expect(airIndex({ ...ok, pm2_5: 5.4 }).level).toBe(0);
  expect(airIndex({ ...ok, pm2_5: 60, no2: 30 })).toEqual({ level: 3, worst: 'pm2_5' });
  expect(airIndex({ ...ok, o3: 200 })).toEqual({ level: 5, worst: 'o3' });
});

describe('API', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    await migrate(() => {});
    app = await buildApp();
    await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
    await q(`INSERT INTO cadastral_municipality (id, name) VALUES ($1, 'POKUS VRIJEME')`, [KO]);
    await q(`INSERT INTO parcel (id, ko_id, broj, area_m2, geom, land_use) VALUES ($1, $2, '1/1', 1000, ST_Multi(ST_MakeEnvelope(16.33, 46.3, 16.3305, 46.3003, 4326)), '[{"name":"ORANICA"}]')`, [ID, KO]);
    vi.stubGlobal('fetch', async () => { throw new Error('nema mreže'); });
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await q('DELETE FROM cadastral_municipality WHERE id = $1', [KO]);
    await app.close(); await pool.end();
  });
  it('klima radi i bez mreže, a prognoza i zrak javljaju da ih nema', async () => {
    const climate = await app.inject(`/api/parcels/${ID}/climate`);
    expect(climate.statusCode).toBe(200);
    expect(climate.json().climate.year.sunny).toBeGreaterThan(100);
    const weather = await app.inject(`/api/parcels/${ID}/weather`);
    expect(weather.statusCode).toBe(200);
    expect(weather.json()).toEqual({ forecast: null, air: null });
  });
  it('nepoznata čestica', async () => expect((await app.inject('/api/parcels/1/climate')).statusCode).toBe(404));
});

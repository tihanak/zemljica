/**
 * Vrijeme i klima čestice.
 *  - klima: api/data/climate-hr.json, unaprijed izračunato iz ERA5-Land i ERA5 (Copernicus), vidi tools/klima
 *  - prognoza: ECMWF IFS (mreža 9 km), kvaliteta zraka i pelud: CAMS Europe (11 km), oboje iz javnog spremišta (omfile.ts)
 * Temperatura se s visine ćelije modela preračunava na visinu čestice (0,65 °C na 100 m).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hourly, modelMeta, readOm, type ModelMeta } from './omfile.js';

const LAPSE = 0.0065;
const HOUR = 3600;
const round = (x: number, d = 0) => Math.round(x * 10 ** d) / 10 ** d;

// ---------- klima ----------
/** e visina, c uz more, m/x/n srednja/najviša/najniža temperatura ×10; ostalo ovisi o pomaku temperature (offsets). */
interface LandCell { e: number; c: 0 | 1; m: number[]; x: number[]; n: number[]; f: number[]; h: number[]; g: number[]; l: (number | null)[]; z: (number | null)[]; a: (number | null)[]; w: number }
/** p oborina mm, r kišni dani ×10, u sati sunca, q sunčani dani ×10, v vjetar m/s ×10, o udio smjerova % (S, SI, I ...) */
interface SkyCell { p: number[]; r: number[]; u: number[]; q: number[]; v: number[]; o: number[] }
interface Grid<T> { res: number; lat0: number; lon0: number; cells: Record<string, T> }
interface ClimateFile { period: [number, number]; ref: [number, number]; offsets: number[]; land: Grid<LandCell>; sky: Grid<SkyCell>; dust: Grid<[number, number, number]>; dustPeriod: [number, number] }

let file: ClimateFile | null = null;
const climateFile = () => (file ??= JSON.parse(readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/climate-hr.json'), 'utf8')) as ClimateFile);

/** Najbliža ćelija; uz more i na otocima najbliža ima more pa se traži malo dalje (najviše 0,45°). */
function nearest<T>(g: Grid<T>, lat: number, lng: number): T | null {
  const y = (lat - g.lat0) / g.res, x = (lng - g.lon0) / g.res, reach = Math.ceil(0.45 / g.res);
  const shrink = Math.cos((lat * Math.PI) / 180);
  let best: T | null = null, bd = (0.45 / g.res) ** 2;
  for (let i = Math.round(y) - reach; i <= Math.round(y) + reach; i++) for (let j = Math.round(x) - reach; j <= Math.round(x) + reach; j++) {
    const c = g.cells[`${i},${j}`];
    const d = (i - y) ** 2 + ((j - x) * shrink) ** 2;
    if (c && d <= bd) { best = c; bd = d; }
  }
  return best;
}

/** Vrijednost za pomak temperature između izračunatih pomaka; bez mraza (null) preuzima stranu koja je bliže. */
function at(values: (number | null)[], offsets: number[], shift: number): number | null {
  const s = Math.max(offsets[0], Math.min(offsets[offsets.length - 1], shift));
  const k = Math.min(offsets.length - 2, offsets.filter((o) => o <= s).length - 1);
  const f = (s - offsets[k]) / (offsets[k + 1] - offsets[k]);
  const [a, b] = [values[k], values[k + 1]];
  if (a == null || b == null) return f < 0.5 ? a : b;
  return a + (b - a) * f;
}

export interface Climate {
  period: [number, number]; ref: [number, number]; elevation: number; coastal: boolean;
  months: { mean: number; max: number; min: number; sunny: number; sun_hours: number; rain_days: number; rain_mm: number }[];
  year: { mean: number; sunny: number; sun_hours: number; rain_days: number; rain_mm: number; frost_days: number; hot_days: number | null; growing_heat: number; warming: number };
  /** dan u godini (1–365); null = u većini godina nema mraza */
  frost: { last: number | null; last_late: number | null; first: number | null };
  wind: { speed: number; from: number[] };
  air: { period: [number, number]; pm2_5: number; pm10: number; no2: number } | null;
}

/** Klima u točki; `elevation` je visina čestice (null = visina modela). */
export function climateAt(lat: number, lng: number, elevation: number | null): Climate | null {
  const c = climateFile();
  const land = nearest(c.land, lat, lng), sky = nearest(c.sky, lat, lng), dust = nearest(c.dust, lat, lng);
  if (!land || !sky) return null;
  const h = elevation ?? land.e, shift = (land.e - h) * LAPSE;
  const v = (a: (number | null)[]) => at(a, c.offsets, shift);
  const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
  const t = (x: number) => round(x / 10 + shift, 1);
  const day = (a: (number | null)[]) => { const d = v(a); return d == null ? null : Math.round(d) + 1; };
  return {
    period: c.period, ref: c.ref, elevation: Math.round(h), coastal: land.c === 1,
    months: land.m.map((m, i) => ({ mean: t(m), max: t(land.x[i]), min: t(land.n[i]), sunny: Math.round(sky.q[i] / 10), sun_hours: sky.u[i], rain_days: Math.round(sky.r[i] / 10), rain_mm: sky.p[i] })),
    year: {
      mean: t(sum(land.m) / 12), sunny: Math.round(sum(sky.q) / 10), sun_hours: round(sum(sky.u), -1), rain_days: Math.round(sum(sky.r) / 10), rain_mm: round(sum(sky.p), -1),
      frost_days: Math.round(v(land.f)!),
      // uz more model miješa more i kopno pa vrućih dana pokaže premalo
      hot_days: land.c ? null : Math.round(v(land.h)!),
      growing_heat: round(v(land.g)!, -1), warming: land.w / 10,
    },
    frost: { last: day(land.l), last_late: day(land.z), first: day(land.a) },
    wind: { speed: round(sum(sky.v) / 120, 1), from: sky.o },
    air: dust && { period: c.dustPeriod, pm2_5: dust[0] / 10, pm10: dust[1] / 10, no2: dust[2] / 10 },
  };
}

// ---------- pamćenje odgovora ----------
/** Isti upit unutar roka dijeli jedan odgovor; neuspjeli se ne pamti. */
function remember<T>(ttlMs: number, max: number) {
  const m = new Map<string, { t: number; v: Promise<T> }>();
  return (key: string, make: () => Promise<T>) => {
    const hit = m.get(key);
    if (hit && Date.now() - hit.t < ttlMs) return hit.v;
    m.delete(key);
    if (m.size >= max) m.delete(m.keys().next().value!);
    const e = { t: Date.now(), v: make() };
    m.set(key, e);
    e.v.catch(() => { if (m.get(key) === e) m.delete(key); });
    return e.v;
  };
}
const metaOnce = remember<ModelMeta>(10 * 60_000, 10);
/** Javno spremište može stati bez najave, pa stara prognoza ne smije izgledati kao nova. */
async function fresh(model: string, maxAgeH: number) {
  const m = await metaOnce(model, () => modelMeta(model));
  if (Date.now() / 1000 - m.run > maxAgeH * HOUR) throw new Error(`${model}: zadnji izračun je prestar`);
  return m;
}

const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
/** Sat od 1970. → datum i sat u Hrvatskoj. */
export function localHour(h: number) {
  const p = Object.fromEntries(local.formatToParts(new Date(h * HOUR * 1000)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

// ---------- prognoza ----------
export type Sky = 'sun' | 'partly' | 'cloud' | 'rain' | 'snow';
export interface ForecastDay { date: string; min: number; max: number; rain_mm: number; sky: Sky; wind_kmh: number; gust_kmh: number; wind_from: number }
export interface Forecast { run: string; now: { temp: number; sky: Sky; wind_kmh: number }; days: ForecastDay[] }
const IFS = 'ecmwf_ifs';

/** Redak i redni broj ćelije u reduciranoj Gaussovoj mreži O1280 (samo sjeverna polutka). */
export function gaussCell(lat: number, lng: number) {
  const N = 1280, dy = 180 / (2 * N + 0.5);
  const y = Math.round(N - 1 - (lat - dy / 2) / dy), nx = 20 + 4 * y;
  return 2 * y * y + 18 * y + (((Math.round((lng * nx) / 360) % nx) + nx) % nx);
}

export const skyOf = (cloud: number, mm: number, snow: number): Sky => (mm >= 1 ? (snow >= mm / 2 ? 'snow' : 'rain') : cloud < 25 ? 'sun' : cloud < 65 ? 'partly' : 'cloud');

export interface HourRow { h: number; t: number; mm: number; snow: number; cloud: number; u: number; v: number; gust: number }
/** Satni redci → dani po hrvatskom vremenu; dan bez svih sati se izostavlja. */
export function daysOf(rows: HourRow[]): ForecastDay[] {
  const by = new Map<string, (HourRow & { hour: number })[]>();
  for (const r of rows) {
    if (![r.t, r.mm, r.cloud, r.u, r.v, r.gust].every(Number.isFinite)) continue;
    const { date, hour } = localHour(r.h);
    by.set(date, [...(by.get(date) ?? []), { ...r, hour }]);
  }
  return [...by].filter(([, d]) => d.length >= 23).map(([date, d]) => {
    const light = d.filter((r) => r.hour >= 7 && r.hour <= 19), sum = (k: 'mm' | 'snow') => d.reduce((s, r) => s + (r[k] || 0), 0);
    const U = d.reduce((s, r) => s + r.u, 0), V = d.reduce((s, r) => s + r.v, 0), mm = sum('mm');
    return {
      date, min: Math.round(Math.min(...d.map((r) => r.t))), max: Math.round(Math.max(...d.map((r) => r.t))), rain_mm: round(mm, 1),
      sky: skyOf(light.reduce((s, r) => s + r.cloud, 0) / light.length, mm, sum('snow')),
      wind_kmh: Math.round(Math.max(...d.map((r) => Math.hypot(r.u, r.v))) * 3.6), gust_kmh: Math.round(Math.max(...d.map((r) => r.gust)) * 3.6),
      wind_from: Math.round(((Math.atan2(-U, -V) * 180) / Math.PI + 360) / 45) % 8,
    };
  });
}

const forecastOnce = remember<{ meta: ModelMeta; rows: HourRow[]; elev: number }>(60 * 60_000, 500);
export async function forecastAt(lat: number, lng: number, elevation: number | null): Promise<Forecast> {
  const i = gaussCell(lat, lng), nowH = Math.floor(Date.now() / 1000 / HOUR);
  const start = nowH - localHour(nowH).hour;
  const { meta, rows, elev } = await forecastOnce(`${i}:${start}`, async () => {
    const meta = await fresh(IFS, 36);
    const end = Math.min(start + 7 * 24 + 1, Math.floor(meta.end / HOUR));
    const cell: [number, number][] = [[0, 1], [i, i + 1]];
    const get = (v: string) => hourly(IFS, v, cell, start, end, meta.chunk);
    const [t, mm, snow, cloud, u, v, gust, hs] = await Promise.all([get('temperature_2m'), get('precipitation'), get('snowfall_water_equivalent'), get('cloud_cover'),
      get('wind_u_component_10m'), get('wind_v_component_10m'), get('wind_gusts_10m'), readOm(`${IFS}/static/HSURF.om`, cell)]);
    return { meta, elev: Math.max(0, hs[0]), rows: t.map((x, k) => ({ h: start + k, t: x, mm: mm[k], snow: snow[k], cloud: cloud[k], u: u[k], v: v[k], gust: gust[k] })) };
  });
  const shift = elevation == null ? 0 : (elev - elevation) * LAPSE;
  const mine = rows.map((r) => ({ ...r, t: r.t + shift }));
  const n = mine.find((r) => r.h === nowH), days = daysOf(mine).slice(0, 7);
  if (!n || !Number.isFinite(n.t) || !days.length) throw new Error('Prognoza nema podatke za ovu točku');
  return { run: new Date(meta.run * 1000).toISOString(), now: { temp: Math.round(n.t), sky: skyOf(n.cloud, n.mm >= 0.2 ? 1 : 0, n.snow >= n.mm / 2 ? 1 : 0), wind_kmh: Math.round(Math.hypot(n.u, n.v) * 3.6) }, days };
}

// ---------- zrak i pelud ----------
/** Gornje granice razreda europskog indeksa kvalitete zraka (EEA), µg/m³, satne vrijednosti. */
const EAQI = { pm2_5: [5, 15, 50, 90, 140], pm10: [15, 45, 120, 195, 270], no2: [10, 25, 60, 100, 150], o3: [60, 100, 120, 160, 180], so2: [20, 40, 125, 190, 275] } as const;
export type Pollutant = keyof typeof EAQI;
/** Razred 0 (dobro) do 5 (izuzetno loše) po najlošijem sastojku. */
export function airIndex(x: Record<Pollutant, number>) {
  let level = 0, worst: Pollutant = 'pm2_5';
  for (const k of Object.keys(EAQI) as Pollutant[]) {
    const n = EAQI[k].filter((lim) => Math.round(x[k]) > lim).length;
    if (n > level) { level = n; worst = k; }
  }
  return { level, worst };
}
const POLLEN = ['alder', 'birch', 'grass', 'olive', 'mugwort', 'ragweed'] as const;
export interface AirNow { run: string; level: number; worst: Pollutant; values: Record<Pollutant, number>; pollen: { kind: (typeof POLLEN)[number]; grains: number }[] }
const CAMS = 'cams_europe';
const airOnce = remember<AirNow>(60 * 60_000, 500);
export function airAt(lat: number, lng: number): Promise<AirNow> {
  const y = Math.round((71.95 - lat) * 10), x = Math.round((lng + 24.95) * 10), h = Math.floor(Date.now() / 1000 / HOUR);
  return airOnce(`${y},${x}:${h}`, async () => {
    const meta = await fresh(CAMS, 60);
    const get = (v: string, hours: number) => hourly(CAMS, v, [[y, y + 1], [x, x + 1]], h, h + hours, meta.chunk);
    const [pm2_5, pm10, no2, o3, so2, ...pollen] = await Promise.all([...['pm2_5', 'pm10', 'nitrogen_dioxide', 'ozone', 'sulphur_dioxide'].map((v) => get(v, 1)), ...POLLEN.map((k) => get(`${k}_pollen`, 24))]);
    const values = { pm2_5: round(pm2_5[0], 1), pm10: round(pm10[0], 1), no2: round(no2[0], 1), o3: round(o3[0], 1), so2: round(so2[0], 1) };
    if (!Object.values(values).every(Number.isFinite)) throw new Error('Nema podataka o zraku za ovu točku');
    return {
      run: new Date(meta.run * 1000).toISOString(), ...airIndex(values), values,
      pollen: POLLEN.map((kind, i) => ({ kind, grains: Math.round(Math.max(0, ...pollen[i].filter(Number.isFinite))) })).filter((p) => p.grains >= 1).sort((a, b) => b.grains - a.grains),
    };
  });
}

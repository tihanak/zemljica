/**
 * Vrijeme i klima čestice.
 *  - klima: api/data/climate-hr.json, unaprijed izračunato iz ERA5-Land i ERA5 (Copernicus), vidi tools/klima
 * Kupcu trebaju prosjeci, pa prognoze i trenutačnih mjerenja nema i poslužitelj ništa ne dohvaća izvana.
 * Temperatura se s visine ćelije modela preračunava na visinu čestice (0,65 °C na 100 m).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const LAPSE = 0.0065;
const round = (x: number, d = 0) => Math.round(x * 10 ** d) / 10 ** d;

// ---------- klima ----------
/** e visina, c uz more, m/x/n srednja/najviša/najniža temperatura ×10; f, h, g, l, z, a ovise o pomaku temperature (offsets); d dani s visokom opasnosti od požara ×10 po mjesecima, t dani s vrlo visokom. */
interface LandCell { e: number; c: 0 | 1; m: number[]; x: number[]; n: number[]; f: number[]; h: number[]; g: number[]; l: (number | null)[]; z: (number | null)[]; a: (number | null)[]; w: number; d: number[]; t: number }
/** p oborina mm, r kišni dani ×10, u sati sunca, q sunčani dani ×10, v vjetar m/s ×10, o udio smjerova % (S, SI, I ...), s sunčevo zračenje kWh/m² */
interface SkyCell { p: number[]; r: number[]; u: number[]; q: number[]; v: number[]; o: number[]; s: number[] }
interface Grid<T> { res: number; lat0: number; lon0: number; cells: Record<string, T> }
interface ClimateFile { period: [number, number]; ref: [number, number]; offsets: number[]; land: Grid<LandCell>; sky: Grid<SkyCell>; dust: Grid<[number, number, number]>; dustPeriod: [number, number]; sea: Grid<number[]>; seaPeriod: [number, number] }

let file: ClimateFile | null = null;
const dataFile = (name: string) => path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data', name);
const climateFile = () => (file ??= JSON.parse(readFileSync(dataFile('climate-hr.json'), 'utf8')) as ClimateFile);

/** Najbliža ćelija; uz more i na otocima najbliža ima more pa se traži malo dalje (najviše 0,45°). */
function nearest<T>(g: Grid<T>, lat: number, lng: number): T | null {
  const k = nearestKey(g, lat, lng);
  return k ? g.cells[k] : null;
}
function nearestKey<T>(g: Grid<T>, lat: number, lng: number, max = 0.45): string | null {
  const y = (lat - g.lat0) / g.res, x = (lng - g.lon0) / g.res, reach = Math.ceil(max / g.res);
  const shrink = Math.cos((lat * Math.PI) / 180);
  let best: string | null = null, bd = (max / g.res) ** 2;
  for (let i = Math.round(y) - reach; i <= Math.round(y) + reach; i++) for (let j = Math.round(x) - reach; j <= Math.round(x) + reach; j++) {
    const d = (i - y) ** 2 + ((j - x) * shrink) ** 2;
    if (d <= bd && g.cells[`${i},${j}`]) { best = `${i},${j}`; bd = d; }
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
  /** sunčevo zračenje na vodoravnu plohu po mjesecima, kWh/m² (za solarne panele) */
  radiation: number[];
  fire: Fire;
}
/** Dani u godini s visokom i vrlo visokom opasnosti po vremenu (indeks FWI) i raslinje u krugu od oko 500 m, u %. */
export interface Fire { level: 0 | 1 | 2; high: number; very: number; months: number[]; wood: number; grass: number }

// ---------- raslinje oko čestice (ESA WorldCover, tools/klima/cover.py) ----------
const COVER = { lat0: 42.25, lon0: 13.25, res: 0.005, ny: 900, nx: 1300 };
let cover: Buffer | null = null;
/** Udio šume i grmlja te trave u okolici, ponderirano iz četiri najbliže ćelije. */
export function coverAt(lat: number, lng: number) {
  cover ??= gunzipSync(readFileSync(dataFile('cover-hr.bin.gz')));
  const { lat0, lon0, res, ny, nx } = COVER, y = (lat - lat0) / res - 0.5, x = (lng - lon0) / res - 0.5, i = Math.floor(y), j = Math.floor(x), fy = y - i, fx = x - j;
  if (i < 0 || j < 0 || i + 1 >= ny || j + 1 >= nx) return { wood: 0, grass: 0 };
  const layer = (k: number) => {
    const v = (a: number, b: number) => cover![k * ny * nx + a * nx + b] * 5;
    return Math.round((v(i, j) * (1 - fx) + v(i, j + 1) * fx) * (1 - fy) + (v(i + 1, j) * (1 - fx) + v(i + 1, j + 1) * fx) * fy);
  };
  return { wood: layer(0), grass: layer(1) };
}
/**
 * Naša ocjena, od 0 (mala) do 2 (velika). Vrijeme koje pogoduje požaru vrijedi samo ako oko čestice ima što gorjeti,
 * a uz Jadran makija i borovina planu lakše nego listopadna šuma u unutrašnjosti pa je prag niži.
 */
export function fireLevel(high: number, wood: number, grass: number, adriatic: boolean): 0 | 1 | 2 {
  const fuel = wood + grass / 2;
  if (high < 10 || fuel < 15) return 0;
  return fuel >= 40 && high >= (adriatic ? 15 : 40) ? 2 : 1;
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
    radiation: sky.s,
    fire: fireOf(land, coverAt(lat, lng), nearestKey(c.sea, lat, lng, 0.3) != null),
    air: dust && { period: c.dustPeriod, pm2_5: dust[0] / 10, pm10: dust[1] / 10, no2: dust[2] / 10 },
  };
}

function fireOf(land: LandCell, { wood, grass }: { wood: number; grass: number }, adriatic: boolean): Fire {
  const months = land.d.map((x) => Math.round(x / 10)), high = Math.round(land.d.reduce((s, x) => s + x, 0) / 10);
  return { level: fireLevel(high, wood, grass, adriatic), high, very: land.t, months, wood, grass };
}

// ---------- more ----------
export interface Sea { period: [number, number]; months: number[] }
/** Prosječna temperatura površine mora po mjesecima u najbližoj ćeliji (oko 9 km). */
export function seaAt(lat: number, lng: number): Sea | null {
  const c = climateFile(), m = nearest(c.sea, lat, lng);
  return m && { period: c.seaPeriod, months: m.map((x) => x / 10) };
}

// ---------- pretraga po klimi ----------
export interface ClimateWish { minSunHours?: number; maxFrostDays?: number; maxRainDays?: number; maxHotDays?: number }
export const wantsClimate = (w: ClimateWish) => [w.minSunHours, w.maxFrostDays, w.maxRainDays, w.maxHotDays].some((x) => x != null);
/** Uz more vrući dani nisu poznati, pa takva čestica ne prolazi uvjet o vrućini. */
export function fitsClimate(y: Climate['year'], w: ClimateWish) {
  return (w.minSunHours == null || y.sun_hours >= w.minSunHours) && (w.maxFrostDays == null || y.frost_days <= w.maxFrostDays)
    && (w.maxRainDays == null || y.rain_days <= w.maxRainDays) && (w.maxHotDays == null || (y.hot_days != null && y.hot_days <= w.maxHotDays));
}

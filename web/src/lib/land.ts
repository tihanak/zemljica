/**
 * Zemlja kao dizajn: vrsta (boja), uzorak na čestici (redovi loze, krošnje, brazde),
 * smjer cijene na karti i strane međe za "Obiđi među". Sve se računa iz geometrije
 * katastra, u metrima, s osi y prema dolje (kao na ekranu).
 */
import type { CSSProperties } from 'react';
import { brand } from '../brand';
import { inRing } from './geo';

export type LandType = keyof typeof brand.land;
export type Pt = [number, number];
/** Prvi prsten je vanjski, ostali su rupe. */
export type Rings = Pt[][];

/** Vrste koje vlasnik može odabrati, redom kao na karti: zemljišta, pa nekretnine. */
export const LAND_TYPES: LandType[] = ['maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma'];
export const REALTY_TYPES: LandType[] = ['kuca', 'stan', 'vikendica', 'stara', 'imanje', 'poslovni', 'hala', 'turizam', 'zgrada', 'garaza'];
export const ALL_TYPES: LandType[] = [...LAND_TYPES, ...REALTY_TYPES];
export const isLand = (t: LandType) => LAND_TYPES.includes(t);
/** Dio zgrade (poseban dio nekretnine): na jednoj čestici ih može biti više, a oglas ne zauzima cijelu česticu. */
export const UNIT_TYPES: LandType[] = ['stan', 'poslovni', 'garaza'];
export const isUnit = (t: LandType) => UNIT_TYPES.includes(t);
export const kindOf = (t: LandType) => (isLand(t) ? 'zemljiste' : t === 'kuca' ? 'kuca' : 'nekretnina') as 'zemljiste' | 'kuca' | 'nekretnina';

/** Pločice filtra na karti: maslinik i voćnjak dijele boju, pa dijele i pločicu. */
export const LAND_GROUPS: { key: LandType; types: LandType[] }[] = [
  { key: 'maslinik', types: ['maslinik', 'vocnjak'] },
  { key: 'vinograd', types: ['vinograd'] },
  { key: 'oranica', types: ['oranica'] },
  { key: 'livada', types: ['livada'] },
  { key: 'suma', types: ['suma'] },
];
/** Drugi red pločica: nekretnine. */
export const REALTY_GROUPS: { key: LandType; types: LandType[] }[] = [
  { key: 'kuca', types: ['kuca', 'vikendica', 'stara', 'imanje'] },
  { key: 'stan', types: ['stan'] },
  { key: 'poslovni', types: ['poslovni', 'hala', 'turizam', 'zgrada'] },
  { key: 'garaza', types: ['garaza'] },
];
export const GROUPS = [...LAND_GROUPS, ...REALTY_GROUPS];
/** Ista pravila kao land_matches() u api/migrations/013_property_types.sql. */
export const landMatches = (wanted: LandType, actual: LandType) =>
  wanted === actual || !!GROUPS.find((g) => g.key === wanted)?.types.includes(actual) || (wanted === 'vocnjak' && actual === 'maslinik');

/** CSS varijable --c (ploha) i --t (tekst na njoj). Bez vrste: bijelo i tinta. */
export const landStyle = (t?: LandType | null): CSSProperties =>
  ({ '--c': t ? brand.land[t].color : brand.colors.white, '--t': t ? brand.land[t].text : brand.colors.ink }) as CSSProperties;

/** Ista pravila kao land_type_for() u api/migrations/007_polja.sql. */
export function landTypeFor(kind: string, use: string | null | undefined): LandType {
  const u = use ?? '';
  if (kind === 'kuca') return 'kuca';
  if (u.startsWith('MASLIN')) return 'maslinik';
  if (u.startsWith('VOĆNJAK')) return 'vocnjak';
  if (u.startsWith('VINOGRAD')) return 'vinograd';
  if (u.startsWith('ORANICA') || u.startsWith('VRT')) return 'oranica';
  if (u.startsWith('ŠUMA')) return 'suma';
  return 'livada';
}

// ---------- projekcija ----------
export interface Frame { to: (c: number[]) => Pt; from: (p: Pt) => [number, number] }

/** Lokalna projekcija u metre oko zadane točke (dovoljno točna za jednu česticu i susjede). */
export function frameAt(lng: number, lat: number): Frame {
  const f = (lat * Math.PI) / 180;
  const kx = 111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f), ky = 111132.92 - 559.82 * Math.cos(2 * f);
  return { to: ([x, y]) => [(x - lng) * kx, (lat - y) * ky], from: ([x, y]) => [lng + x / kx, lat - y / ky] };
}

const open = (r: number[][]) => {
  const n = r.length;
  return n > 1 && r[0][0] === r[n - 1][0] && r[0][1] === r[n - 1][1] ? r.slice(0, -1) : r;
};
const area2 = (r: number[][]) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
export const polygonsOf = (g: GeoJSON.Geometry): number[][][][] => (g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : []);

/** Najveći dio zemljice u metrima. `parts` kaže od koliko se odvojenih dijelova sastoji. */
export function plan(g: GeoJSON.Geometry): { rings: Rings; frame: Frame; parts: number } {
  const ps = polygonsOf(g).filter((p) => p[0]?.length > 3);
  if (!ps.length) return { rings: [], frame: frameAt(0, 0), parts: 0 };
  const big = [...ps].sort((a, b) => Math.abs(area2(b[0])) - Math.abs(area2(a[0])))[0];
  const frame = frameAt(big[0][0][0], big[0][0][1]);
  return { rings: big.map((r) => open(r).map(frame.to)), frame, parts: ps.length };
}

// ---------- mjere ----------
export const pathOf = (r: Pt[], close = true) => 'M' + r.map((p) => `${r1(p[0])} ${r1(p[1])}`).join('L') + (close ? 'Z' : '');
export const ringsPath = (rs: Rings) => rs.map((r) => pathOf(r)).join('');
export const r1 = (n: number) => Math.round(n * 10) / 10;
export function box(r: Pt[]): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
}
export function centroid(r: Pt[]): Pt {
  let a = 0, x = 0, y = 0;
  r.forEach((p, i) => { const q = r[(i + 1) % r.length], k = p[0] * q[1] - q[0] * p[1]; a += k; x += (p[0] + q[0]) * k; y += (p[1] + q[1]) * k; });
  return a ? [x / 3 / a, y / 3 / a] : r[0];
}
/** Smjer čestice (radijani): u tom smjeru idu redovi loze, brazde i cijena. */
export function axis(r: Pt[]): number {
  const [cx, cy] = centroid(r);
  let a = 0, b = 0, c = 0;
  r.forEach((p, i) => {
    const q = r[(i + 1) % r.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const x = (p[0] + q[0]) / 2 - cx, y = (p[1] + q[1]) / 2 - cy;
    a += l * x * x; b += l * x * y; c += l * y * y;
  });
  return Math.atan2(2 * b, a - c) / 2;
}
const turn = ([x, y]: Pt, a: number): Pt => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const insideAll = (rs: Rings, x: number, y: number) => inRing(x, y, rs[0]) && !rs.slice(1).some((h) => inRing(x, y, h));

/** Mjesto, nagib (stupnjevi) i najveća visina slova (u metrima) za cijenu upisanu u česticu. */
export function labelFit(rings: Rings, chars: number): { at: Pt; angle: number; size: number } {
  const r = rings[0], a = axis(r), [x0, y0, x1, y1] = box(r.map((p) => turn(p, -a)));
  let angle = (a * 180) / Math.PI;
  if (angle > 75) angle -= 180;
  if (angle < -90) angle += 180;
  let at = centroid(r);
  if (!insideAll(rings, at[0], at[1])) {
    // savijena čestica: sredina najdužeg presjeka
    const q = rings.map((s) => s.map((p) => turn(p, -a)));
    let best = 0;
    for (let k = 1; k < 8; k++) for (const [u, v] of spans(q, y0 + ((y1 - y0) * k) / 8)) if (v - u > best) { best = v - u; at = turn([(u + v) / 2, y0 + ((y1 - y0) * k) / 8], a); }
  }
  return { at, angle, size: Math.min(19, ((x1 - x0) * 0.78) / (chars * 0.42), (y1 - y0) * 0.5) };
}

// ---------- uzorak zemlje ----------
/** Dijelovi vodoravne crte unutar prstenova. */
function spans(rs: Rings, y: number): [number, number][] {
  const h: number[] = [];
  for (const r of rs) r.forEach((u, i) => { const v = r[(i + 1) % r.length]; if (u[1] > y !== v[1] > y) h.push(u[0] + ((y - u[1]) * (v[0] - u[0])) / (v[1] - u[1])); });
  h.sort((m, n) => m - n);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < h.length; i += 2) out.push([h[i], h[i + 1]]);
  return out;
}

export interface Marks { lines: [Pt, Pt][]; dots: Pt[]; tris: Pt[][]; scale: number }
const NONE: Marks = { lines: [], dots: [], tris: [], scale: 1 };
const MAX_MARKS = 420;

/** `unit` = koliko jedinica crteža ima jedan metar. Velike čestice dobivaju rjeđi i krupniji uzorak. */
export function marksOf(rings: Rings, type: LandType, unit = 1): Marks {
  if (!rings.length || !isLand(type)) return NONE;
  const a = axis(rings[0]), q = rings.map((r) => r.map((p) => turn(p, -a))), [x0, y0, x1, y1] = box(q[0]);
  const rows = type === 'vinograd' || type === 'oranica';
  const base = type === 'vinograd' ? 5 : type === 'suma' ? 8 : 9;
  const n = Math.abs(area2(rings[0])) / 2 / (base * unit) ** 2;
  const scale = rows ? Math.max(1, (y1 - y0) / (base * unit) / 60) : Math.max(1, Math.sqrt(n / MAX_MARKS));
  const m = unit * scale, s = base * m;
  const out: Marks = { lines: [], dots: [], tris: [], scale };
  const P = (x: number, y: number) => turn([x, y], a);
  if (rows) {
    for (let y = y0 + s / 2; y < y1; y += s) for (const [u, v] of spans(q, y)) if (v - u > 5 * m) out.lines.push([P(u + 2 * m, y), P(v - 2 * m, y)]);
    return out;
  }
  let k = 0;
  for (let y = y0 + s / 2; y < y1; y += s, k++) for (let x = x0 + s / 2 + ((k % 2) * s) / 2; x < x1; x += s) {
    const e = 2.6 * m;
    if (![[x - e, y], [x + e, y], [x, y - e], [x, y + e]].every(([i, j]) => insideAll(q, i, j))) continue;
    const [u, v] = P(x, y);
    if (type === 'suma') out.tris.push([[u, v - 2.8 * m], [u + 2.3 * m, v + 2 * m], [u - 2.3 * m, v + 2 * m]]);
    else if (type === 'livada') out.lines.push([[u - 1.5 * m, v + m], [u - 0.7 * m, v - 1.6 * m]], [[u + m, v + 1.3 * m], [u + 1.7 * m, v - 1.2 * m]]);
    else out.dots.push([u, v]);
  }
  return out;
}
/** Debljina crte i polumjer krošnje u metrima. */
export const markWidth = (t: LandType) => (t === 'vinograd' ? 1.4 : 1.6);
export const DOT_RADIUS = 1.9;

// ---------- međa ----------
export interface Side { pts: Pt[]; len: number; dir: number }

/** Strane međe: četiri ugla koja čine najveći četverokut, sa stvarnom duljinom po granici. */
export function sidesOf(ring: Pt[]): Side[] {
  const n = ring.length;
  if (n < 3) return [];
  const a = axis(ring), q = ring.map((p) => turn(p, -a));
  const pick = (f: (p: Pt) => number) => q.reduce((b, p, i) => (f(p) > f(q[b]) ? i : b), 0);
  const corners = [...new Set([pick((v) => v[0] + v[1]), pick((v) => v[0] - v[1]), pick((v) => -v[0] - v[1]), pick((v) => v[1] - v[0])])].sort((i, j) => i - j);
  const [cx, cy] = centroid(ring);
  return corners.map((i, k) => {
    const j = corners[(k + 1) % corners.length], pts: Pt[] = [ring[i]];
    let len = 0;
    for (let m = i; m !== j;) { const next = (m + 1) % n; len += Math.hypot(ring[next][0] - ring[m][0], ring[next][1] - ring[m][1]); m = next; pts.push(ring[m]); }
    const u = ring[i], v = ring[j];
    let nx = v[1] - u[1], ny = u[0] - v[0];
    if (nx * ((u[0] + v[0]) / 2 - cx) + ny * ((u[1] + v[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
    const deg = ((Math.atan2(nx, -ny) * 180) / Math.PI + 360) % 360;
    return { pts, len: Math.round(len), dir: Math.round(deg / 45) % 8 };
  });
}
export const perimeter = (s: Side[]) => s.reduce((a, x) => a + x.len, 0);
/** Lagan hod po neravnom: 75 m u minuti. */
export const walkMinutes = (m: number) => Math.max(1, Math.round(m / 75));

export interface SideNote { dir: number; text: string }
/** Opis strane po redu; ako je katastar u međuvremenu promijenio obris, po strani svijeta. */
export const noteFor = (notes: SideNote[], sides: Side[], i: number): string =>
  (notes[i]?.dir === sides[i].dir ? notes[i] : notes.find((x) => x.dir === sides[i].dir && !sides.some((s, j) => j !== i && s.dir === x.dir)))?.text ?? '';

/** Rukometno igralište, 40 × 20 m. */
export const COURT_M2 = 800;

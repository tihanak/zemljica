import { locale } from '../i18n';
import { DEMO } from './api';
import type { Deal } from './deal';
/**
 * Istraživanje karte (prema Ivanovoj Zemljici): krug pretrage, zračne snimke DGU-a,
 * susjedne čestice i izvoz. Geometriju dijele sučelje i pregled bez poslužitelja.
 */
import { polys, type Poly } from './geo';

// ---------- tipovi odgovora poslužitelja ----------
export interface RadiusItem { id: string; title: string; kind: 'zemljiste' | 'kuca' | 'nekretnina'; land_type: string; deal: Deal; price_eur: number; area_m2: number | null; parcel_id: number; use: string | null; lng: number; lat: number; dist_m: number }
export interface RadiusResult { total: number; items: RadiusItem[] }
export interface Neighbour { id: number; broj: string; area_m2: number; use: string | null; shared_m: number; geometry: Poly }
export interface ParcelGroup { parcels: { id: number; broj: string; area_m2: number; ko_name: string }[]; area_m2: number; geometry: Poly }
export interface Comparables {
  use: string | null; deal: Deal; land_type: string | null; count: number; enough: boolean;
  median_eur_m2: number | null; min_eur_m2: number | null; max_eur_m2: number | null; this_eur_m2: number | null;
  items: { id: string; title: string; price_eur: number; area_m2: number; dist_m: number; parcel_id: number }[];
}

/** Ista pravila kao na poslužitelju. */
export const MIN_SHARED_M = 0.2;
export const MAX_GROUP = 20;
export const COMPARABLE = { radiusM: 10_000, minRatio: 0.5, maxRatio: 2, minCount: 3 };
/** Koraci polumjera kruga (u metrima), od susjedstva do cijelog kraja. */
export const RADIUS_STEPS = [100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10000];

// ---------- mjerenje ----------
const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;
/** Udaljenost dviju točaka (lng, lat) u metrima. */
export function distance(a: [number, number], b: [number, number]) {
  const dLat = rad(b[1] - a[1]), dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** Lokalna projekcija u metre oko točke (dovoljno točno za susjedne čestice). */
export function toMetres(origin: [number, number]) {
  const kx = 111320 * Math.cos(rad(origin[1])), ky = 110574;
  return ([x, y]: number[]): [number, number] => [(x - origin[0]) * kx, (y - origin[1]) * ky];
}
/** Krug kao mnogokut, za prikaz na karti. */
export function circle(center: [number, number], radiusM: number, steps = 72): GeoJSON.Polygon {
  const kx = 111320 * Math.cos(rad(center[1])), ky = 110574;
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    ring.push([center[0] + (Math.cos(a) * radiusM) / kx, center[1] + (Math.sin(a) * radiusM) / ky]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}
export const fmtDistance = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })} km`);

/** Duljina zajedničkog ruba dviju čestica u metrima (preklapanje kolinearnih stranica). */
export function sharedEdge(a: Poly, b: Poly): number {
  const first = polys(a)[0]?.[0]?.[0];
  if (!first) return 0;
  const m = toMetres(first as [number, number]);
  const segs = (g: Poly) => polys(g).flatMap((p) => p.flatMap((ring) => ring.slice(1).map((pt, i) => [m(ring[i]), m(pt)] as const)));
  const sa = segs(a), sb = segs(b);
  const tol = 0.05;
  let total = 0;
  for (const [p, q] of sa) {
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len, uy = dy / len;
    for (const [r, s] of sb) {
      // obje točke druge stranice moraju ležati na pravcu ove
      const off = (pt: readonly [number, number]) => Math.abs((pt[0] - p[0]) * uy - (pt[1] - p[1]) * ux);
      if (off(r) > tol || off(s) > tol) continue;
      const t1 = (r[0] - p[0]) * ux + (r[1] - p[1]) * uy, t2 = (s[0] - p[0]) * ux + (s[1] - p[1]) * uy;
      const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(len, Math.max(t1, t2));
      if (hi > lo) total += hi - lo;
    }
  }
  return total;
}

/** Jesu li sve čestice povezane zajedničkim rubovima. */
export function connected(ids: number[], edges: [number, number][]) {
  if (ids.length <= 1) return true;
  const next = new Map(ids.map((id) => [id, [] as number[]]));
  for (const [a, b] of edges) { next.get(a)?.push(b); next.get(b)?.push(a); }
  const seen = new Set([ids[0]]), todo = [ids[0]];
  while (todo.length) for (const n of next.get(todo.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  return seen.size === ids.length;
}

export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};

// ---------- zračne snimke DGU-a (DOF) ----------
export interface Edition { key: string; label: string; layer: string }
/** Javne WMS usluge Geoportala DGU-a; starije generacije imaju drukčije ime sloja. */
export const EDITIONS: Edition[] = [
  { key: '2011', label: '2011.', layer: 'OrthoImagery' },
  { key: '2014-2016', label: '2014.–2016.', layer: 'OI.OrthoImagery' },
  { key: '2017_2018', label: '2017./18.', layer: 'OI.OrthoimageCoverage' },
  { key: '2019_2020', label: '2019./20.', layer: 'OI.OrthoimageCoverage' },
  { key: '2021_2022', label: '2021./22.', layer: 'OI.OrthoimageCoverage' },
  { key: '2023_2024', label: '2023./24.', layer: 'OI.OrthoimageCoverage' },
  { key: '2025_2026', label: '2025./26.', layer: 'OI.OrthoimageCoverage' },
];
export const CURRENT_EDITION = '2023_2024';
/**
 * Jedna DOF slika u izvornoj projekciji DGU-a (EPSG:3765), kao u Ivanovoj Zemljici: WMS je pouzdan u 3765,
 * a karta sliku postavlja na četiri kuta. `box` je [minE, minN, maxE, maxN] u metrima.
 */
export function dofImage(key: string, box: [number, number, number, number], px = 1600) {
  const e = EDITIONS.find((x) => x.key === key) ?? EDITIONS.find((x) => x.key === CURRENT_EDITION)!;
  const bb = box.map((v) => v.toFixed(1)).join(',');
  // preko našeg poslužitelja (predmemorija i CORS); pregled bez poslužitelja ide izravno DGU-u
  if (!DEMO) return `${location.origin}/api/imagery/dof?e=${e.key}&bbox=${bb}`;
  return `https://geoportal.dgu.hr/services/inspire/orthophoto_${e.key}/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${e.layer}&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3765&WIDTH=${px}&HEIGHT=${px}&BBOX=${bb}`;
}

/** Karta prostornog plana (ISPU, Ministarstvo) za isti okvir u EPSG:3765. */
export function planImage(wms: string, layer: string, box: [number, number, number, number], px = 1400) {
  return `${wms}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${encodeURIComponent(layer)}&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:3765&WIDTH=${px}&HEIGHT=${px}&BBOX=${box.map((v) => v.toFixed(2)).join(',')}`;
}

// ---------- izvoz ----------
/** Preuzmi GeoJSON kao datoteku na uređaj. */
export function downloadGeoJSON(fc: unknown, name = 'zemljica-spremljeno.geojson') {
  const url = URL.createObjectURL(new Blob([typeof fc === 'string' ? fc : JSON.stringify(fc)], { type: 'application/geo+json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

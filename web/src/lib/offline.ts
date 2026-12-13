/**
 * 10. Karta bez signala: jedna katastarska općina spremljena na uređaj (Cache Storage,
 * a gdje nije dostupan, u memoriji). Dodir na kartu tada pronalazi česticu lokalno.
 */
import { api, type Parcel } from './api';
import { featureAt, labelPoint } from './geo';

type F = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { id: number; broj: string; a: number; ko: number; use: string }>;
export interface OfflineKo { id: number; name: string; count: number; saved_at: string; bytes: number }

const CACHE = 'zemljica-offline-v1';
const LIST_KEY = 'zemljica.offline';
const mem = new Map<number, GeoJSON.FeatureCollection>();
const keyUrl = (id: number) => `/offline/ko-${id}.json`;

export function offlineList(): OfflineKo[] {
  try { return JSON.parse(localStorage.getItem(LIST_KEY) ?? '[]'); } catch { return memList; }
}
let memList: OfflineKo[] = [];
function setList(l: OfflineKo[]) { memList = l; try { localStorage.setItem(LIST_KEY, JSON.stringify(l)); } catch { /* samo memorija */ } }

export async function saveOffline(ko: { id: number; name: string }): Promise<OfflineKo> {
  const fc = await api<GeoJSON.FeatureCollection>(`/api/ko/${ko.id}/parcels.geojson`);
  const body = JSON.stringify(fc);
  mem.set(ko.id, fc);
  try { const c = await caches.open(CACHE); await c.put(keyUrl(ko.id), new Response(body, { headers: { 'content-type': 'application/json' } })); } catch { /* bez Cache Storage */ }
  const entry: OfflineKo = { id: ko.id, name: ko.name, count: fc.features.length, saved_at: new Date().toISOString(), bytes: body.length };
  setList([entry, ...offlineList().filter((x) => x.id !== ko.id)]);
  return entry;
}

export async function removeOffline(id: number) {
  mem.delete(id);
  try { const c = await caches.open(CACHE); await c.delete(keyUrl(id)); } catch { /* */ }
  setList(offlineList().filter((x) => x.id !== id));
}

export async function offlineData(id: number): Promise<GeoJSON.FeatureCollection | null> {
  if (mem.has(id)) return mem.get(id)!;
  try {
    const r = await (await caches.open(CACHE)).match(keyUrl(id));
    if (r) { const fc = await r.json(); mem.set(id, fc); return fc; }
  } catch { /* */ }
  return null;
}

/** Čestica na točki iz spremljenih k.o. (osnovni podaci, bez oglasa). */
export async function offlineParcelAt(lng: number, lat: number): Promise<Parcel | null> {
  for (const k of offlineList()) {
    const fc = await offlineData(k.id);
    if (!fc) continue;
    const f = featureAt(fc.features as F[], lng, lat) as F | null;
    if (!f) continue;
    const p = f.properties;
    const [x, y] = labelPoint(f.geometry);
    return {
      id: p.id, broj: p.broj, area_m2: p.a, land_use: p.use ? [{ name: p.use, area_m2: p.a }] : [], ko_id: k.id, ko_name: k.name, data_updated: null,
      geometry: f.geometry.type === 'Polygon' ? { type: 'MultiPolygon', coordinates: [f.geometry.coordinates] } : f.geometry,
      lng: x, lat: y, buildings: [], listing: null, interest_count: 0, i_am_interested: false, offline: true,
    } as Parcel;
  }
  return null;
}

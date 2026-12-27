/**
 * Vrijeme vožnje do odredišta po cestovnoj mreži iz OpenStreetMapa (prema Ivanovom neighbourhood.py):
 * Dijkstra unatrag od odredišta, poštuje jednosmjerne ulice. Bez prometa, zabrana skretanja
 * i pristupa izvan mreže. Rezultat za zadnjih nekoliko odredišta čuva se u memoriji.
 */
import { one, q } from '../db.js';

/** Brzine po vrsti ceste (km/h), iste kao u Ivanovom build_mobility.py. */
export const SPEEDS: Record<string, number> = {
  motorway: 105, trunk: 79, primary: 58, secondary: 53, tertiary: 45, unclassified: 35, residential: 27,
  living_street: 12, service: 16, motorway_link: 45, trunk_link: 45, primary_link: 37, secondary_link: 32, tertiary_link: 30,
};

class Heap {
  private a: [number, number][] = [];
  get size() { return this.a.length; }
  push(v: [number, number]) {
    const a = this.a; a.push(v);
    for (let i = a.length - 1; i > 0;) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop(): [number, number] {
    const a = this.a, top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

/** Najkraća vremena (s) od svakog čvora do odredišta, do granice `limit` sekundi. */
export function reverseDijkstra(edges: { source: number; target: number; seconds: number; oneway: boolean }[], start: number, limit: number) {
  // obrnuti graf: tko vozi source→target, do odredišta stiže preko targeta
  const into = new Map<number, [number, number][]>();
  const add = (to: number, from: number, s: number) => { let l = into.get(to); if (!l) into.set(to, (l = [])); l.push([from, s]); };
  for (const e of edges) { add(e.target, e.source, e.seconds); if (!e.oneway) add(e.source, e.target, e.seconds); }
  const best = new Map<number, number>([[start, 0]]);
  const h = new Heap(); h.push([0, start]);
  while (h.size) {
    const [d, v] = h.pop();
    if (d > (best.get(v) ?? Infinity)) continue;
    for (const [u, s] of into.get(v) ?? []) {
      const nd = d + s;
      if (nd <= limit && nd < (best.get(u) ?? Infinity)) { best.set(u, nd); h.push([nd, u]); }
    }
  }
  return best;
}

const cache = new Map<string, Promise<Map<number, number>>>();

/** Vremena vožnje do točke [lng, lat], najviše 60 minuta. Null ako u blizini nema ceste ili mreže. */
export async function driveTimes(lng: number, lat: number): Promise<Map<number, number> | null> {
  const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const start = await one<{ id: number; d: number }>(
        `SELECT id, ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS d
         FROM road_node ORDER BY geom <-> ST_SetSRID(ST_MakePoint($1, $2), 4326) LIMIT 1`, [lng, lat]);
      if (!start || start.d > 1500) return new Map();
      // 60 min pri 105 km/h je najviše ~105 km: učitaj samo taj dio mreže
      const edges = await q<{ source: number; target: number; seconds: number; oneway: boolean }>(
        `SELECT e.source, e.target, e.seconds, e.oneway FROM road_edge e JOIN road_node n ON n.id = e.source
         WHERE n.geom && ST_Expand(ST_SetSRID(ST_MakePoint($1, $2), 4326), 1.4)`, [lng, lat]);
      return reverseDijkstra(edges, start.id, 3600);
    })());
    if (cache.size > 5) cache.delete(cache.keys().next().value!);
  }
  const m = await cache.get(key)!;
  return m.size ? m : null;
}

/** Minute vožnje od čestice (najbliži čvor do 350 m) do odredišta; null ako čestica nije uz cestu. */
export async function minutesFor(parcelIds: number[], times: Map<number, number>) {
  if (!parcelIds.length) return new Map<number, number | null>();
  const rows = await q<{ id: number; node: number | null }>(
    `SELECT p.id, (SELECT n.id FROM road_node n WHERE ST_DWithin(n.geom::geography, ST_PointOnSurface(p.geom)::geography, 350)
                   ORDER BY n.geom <-> ST_PointOnSurface(p.geom) LIMIT 1) AS node
     FROM parcel p WHERE p.id = ANY($1::bigint[])`, [parcelIds]);
  return new Map(rows.map((r) => {
    const s = r.node != null ? times.get(r.node) : undefined;
    return [r.id, s == null ? null : Math.ceil(s / 60)];
  }));
}

export async function osmAvailable() {
  const r = await one<{ as_of: string }>(`SELECT to_char(as_of, 'YYYY-MM-DD') AS as_of FROM osm_snapshot ORDER BY id DESC LIMIT 1`);
  return r?.as_of ?? null;
}

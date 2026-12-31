/**
 * Poplave rijeka: europska karta opasnosti od poplava (JRC, Copernicus EMS, mreža oko 90 m), sažeta u api/data/flood-hr.bin.gz (tools/klima/flood.py).
 * Bajt: donja 3 bita su razred učestalosti (0 = ne plavi ni u 500 godina), a gornjih 5 dubina stogodišnje vode u koracima od 0,25 m.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

/** Jednom u koliko godina voda dođe do čestice, po razredima 1, 2, 3 ... */
export const RETURN_YEARS = [10, 20, 50, 100, 200, 500];
export interface FloodGrid { lat1: number; lon0: number; n: number; ny: number; nx: number; cells: Uint8Array }
export interface Flood { years: number | null; depth_m: number | null }
let grid: FloodGrid | null | undefined;

/** Zaglavlje: red JSON-a do prvog prelaska u novi red, zatim ćelije od sjevera prema jugu. */
export function readFlood(raw: Buffer): FloodGrid {
  const cut = raw.indexOf(10);
  return { ...JSON.parse(raw.subarray(0, cut).toString('utf8')), cells: raw.subarray(cut + 1) };
}
function floodGrid() {
  if (grid === undefined) {
    const f = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/flood-hr.bin.gz');
    grid = existsSync(f) ? readFlood(gunzipSync(readFileSync(f))) : null;
  }
  return grid;
}
/** Najlošija ćelija ispod zadanih točaka (sredina i vrhovi međe); null kad karte nema ili je točka izvan nje. */
export function floodAt(points: [number, number][], g: FloodGrid | null = floodGrid()): Flood | null {
  if (!g) return null;
  let cls = 0, depth = 0, inside = false;
  for (const [lng, lat] of points) {
    const i = Math.floor((g.lat1 - lat) * g.n), j = Math.floor((lng - g.lon0) * g.n);
    if (i < 0 || j < 0 || i >= g.ny || j >= g.nx) continue;
    inside = true;
    const v = g.cells[i * g.nx + j], c = v & 7;
    if (c && (!cls || c < cls)) cls = c;
    depth = Math.max(depth, (v >> 3) / 4);
  }
  return inside ? { years: cls ? RETURN_YEARS[cls - 1] : null, depth_m: depth || null } : null;
}

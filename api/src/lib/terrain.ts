/**
 * Nagib, ekspozicija i visina čestice iz otvorenih visinskih pločica (Terrarium, Mapzen / AWS Open Data:
 * EU-DEM, SRTM), kao u Ivanovoj Zemljici (build_heights.py, mreža oko 20 m). Pločice se spremaju na disk.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

export const TERRAIN_SOURCE = 'Mapzen Terrain Tiles (EU-DEM, SRTM) · AWS Open Data';
const Z = 13;
const URL = (x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
const cacheDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.cache/terrain');

type Ring = [number, number][];
type Tile = Float32Array; // 256 × 256 visina u metrima
const tiles = new Map<string, Promise<Tile | null>>();

async function loadTile(x: number, y: number): Promise<Tile | null> {
  const key = `${x}-${y}`;
  if (!tiles.has(key)) {
    tiles.set(key, (async () => {
      const file = path.join(cacheDir, `${Z}-${key}.png`);
      let buf: Buffer;
      try { buf = await readFile(file); } catch {
        const res = await fetch(URL(x, y));
        if (!res.ok) return null;
        buf = Buffer.from(await res.arrayBuffer());
        await mkdir(cacheDir, { recursive: true });
        await writeFile(file, buf);
      }
      const png = PNG.sync.read(buf);
      const out = new Float32Array(256 * 256);
      for (let i = 0; i < out.length; i++) out[i] = png.data[i * 4] * 256 + png.data[i * 4 + 1] + png.data[i * 4 + 2] / 256 - 32768;
      return out;
    })());
    if (tiles.size > 400) tiles.delete(tiles.keys().next().value!);
  }
  return tiles.get(key)!;
}

/** Piksel pločice (decimalno) za [lng, lat] na razini Z. */
function pixel([lng, lat]: [number, number]) {
  const n = 2 ** Z;
  const x = ((lng + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { x: x * 256, y: y * 256 };
}

/** Visina u točki (bilinearna interpolacija). */
export async function heightAt(p: [number, number]): Promise<number | null> {
  const { x, y } = pixel(p);
  const sample = async (px: number, py: number) => {
    const t = await loadTile(Math.floor(px / 256), Math.floor(py / 256));
    return t ? t[(py % 256) * 256 + (px % 256)] : null;
  };
  const x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5), fx = x - 0.5 - x0, fy = y - 0.5 - y0;
  const [a, b, c, d] = await Promise.all([sample(x0, y0), sample(x0 + 1, y0), sample(x0, y0 + 1), sample(x0 + 1, y0 + 1)]);
  if (a == null || b == null || c == null || d == null) return null;
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

function inside([x, y]: [number, number], rings: Ring[]) {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export interface Terrain { slope_pct: number; aspect_deg: number | null; elev_min: number; elev_max: number; samples: number }

/**
 * Ravnina kroz visine u točkama unutar čestice (najmanji kvadrati): nagib u postocima i strana
 * prema kojoj se teren spušta (0 = sjever, 90 = istok). Mala čestica uzima i okolicu (do 30 m).
 */
export async function terrainOf(polys: Ring[][]): Promise<Terrain | null> {
  const all = polys.flat(2);
  const lat0 = all.reduce((t, p) => t + p[1], 0) / all.length;
  const mx = 111320 * Math.cos((lat0 * Math.PI) / 180), my = 110540;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [w, s, e, n] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const span = Math.max((e - w) * mx, (n - s) * my);
  const step = Math.max(8, span / 14); // najviše ~200 točaka
  const grid = (pad: number, onlyInside: boolean) => {
    const pts: [number, number][] = [];
    for (let y = s * my - pad; y <= n * my + pad; y += step) for (let x = w * mx - pad; x <= e * mx + pad; x += step) {
      const p: [number, number] = [x / mx, y / my];
      if (!onlyInside || polys.some((rings) => inside(p, rings))) pts.push(p);
    }
    return pts;
  };
  const fit = async (pts: [number, number][]) => {
    const hs = await Promise.all(pts.map(heightAt));
    const ok = pts.map((p, i) => [p[0] * mx, p[1] * my, hs[i]] as const).filter((r): r is readonly [number, number, number] => r[2] != null);
    if (ok.length < 3) return null;
    // z = a·x + b·y + c, koordinate centrirane radi stabilnosti
    const cx = ok.reduce((t, r) => t + r[0], 0) / ok.length, cy = ok.reduce((t, r) => t + r[1], 0) / ok.length, cz = ok.reduce((t, r) => t + r[2], 0) / ok.length;
    let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
    for (const [x, y, z] of ok) { const dx = x - cx, dy = y - cy, dz = z - cz; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; sxz += dx * dz; syz += dy * dz; }
    const det = sxx * syy - sxy * sxy;
    // točke gotovo na pravcu (uska čestica): ravnina nije određena
    if (ok.length < 8 || det < 0.1 * sxx * syy) return { ok, a: 0, b: 0, degenerate: true };
    return { ok, a: (sxz * syy - syz * sxy) / det, b: (syz * sxx - sxz * sxy) / det, degenerate: false };
  };
  // uska ili mala čestica: uzmi i okolicu do 30 m (visinska mreža je oko 20 m)
  let r = span < 60 ? null : await fit(grid(0, true));
  if (!r || r.degenerate) r = await fit(grid(30, false));
  if (!r || r.degenerate) return null;
  const { ok, a, b } = r;
  const slope = Math.hypot(a, b) * 100;
  const zs = ok.map((q) => q[2]);
  return {
    slope_pct: Math.round(slope * 10) / 10,
    aspect_deg: slope < 1 ? null : Math.round(((Math.atan2(-a, -b) * 180) / Math.PI + 360) % 360),
    elev_min: Math.round(Math.min(...zs)),
    elev_max: Math.round(Math.max(...zs)),
    samples: ok.length,
  };
}

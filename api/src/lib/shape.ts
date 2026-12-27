/**
 * Sličnost oblika (prema Ivanovom ranking.py i engine.target): oblik se okrene uz glavnu os,
 * razvuče na mrežu 24 × 24 i usporedi preklapanjem (Jaccard) uz zrcaljenja. Površina se filtrira zasebno.
 */
export const GRID = 24;
type Ring = [number, number][];
export type Mask = Uint8Array; // GRID × GRID, 1 = unutra

function inside(x: number, y: number, rings: Ring[]) {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Maska oblika (koordinate u metrima, npr. EPSG:3765). Glavna os ide vodoravno, duža strana ispuni mrežu. */
export function maskOf(polys: Ring[][]): Mask {
  const pts = polys.flatMap((rings) => rings[0]);
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  // glavna os iz kovarijance točaka ruba (rubovi se uzorkuju gusto da dugi rubovi ne izgube težinu)
  let sxx = 0, syy = 0, sxy = 0;
  for (const rings of polys) {
    const r = rings[0];
    for (let i = 1; i < r.length; i++) {
      const [x1, y1] = r[i - 1], [x2, y2] = r[i];
      const len = Math.hypot(x2 - x1, y2 - y1);
      const mx = (x1 + x2) / 2 - cx, my = (y1 + y2) / 2 - cy;
      sxx += len * mx * mx; syy += len * my * my; sxy += len * mx * my;
    }
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(-angle), s = Math.sin(-angle);
  const rot = polys.map((rings) => rings.map((r) => r.map(([x, y]) => [(x - cx) * c - (y - cy) * s, (x - cx) * s + (y - cy) * c] as [number, number])));
  const all = rot.flatMap((rings) => rings[0]);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [minx, maxx, miny, maxy] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(maxx - minx, maxy - miny) || 1;
  const ox = (minx + maxx) / 2 - size / 2, oy = (miny + maxy) / 2 - size / 2;
  const m = new Uint8Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const x = ox + ((i + 0.5) / GRID) * size, y = oy + ((j + 0.5) / GRID) * size;
    if (rot.some((rings) => inside(x, y, rings))) m[j * GRID + i] = 1;
  }
  return m;
}

/** Četiri položaja maske: izvorno, zrcaljeno vodoravno, okomito i oboje (= okret za 180°). */
export function variants(m: Mask): Mask[] {
  const out = [m, new Uint8Array(m.length), new Uint8Array(m.length), new Uint8Array(m.length)];
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const v = m[j * GRID + i];
    out[1][j * GRID + (GRID - 1 - i)] = v;
    out[2][(GRID - 1 - j) * GRID + i] = v;
    out[3][(GRID - 1 - j) * GRID + (GRID - 1 - i)] = v;
  }
  return out;
}

const count = (m: Mask) => m.reduce((s, v) => s + v, 0);

/** Najveće preklapanje (0–1) između kandidata i bilo kojeg položaja cilja. */
export function similarity(target: Mask[], m: Mask) {
  const a = count(target[0]), b = count(m);
  let best = 0;
  for (const t of target) {
    let inter = 0;
    for (let i = 0; i < m.length; i++) inter += t[i] & m[i];
    best = Math.max(best, inter / Math.max(1, a + b - inter));
  }
  return best;
}

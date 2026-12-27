/**
 * HTRS96/TM (EPSG:3765) ⇄ WGS84 bez vanjskih biblioteka: poprečna Mercatorova projekcija,
 * Krügerove formule (točnost ispod milimetra unutar Hrvatske).
 * Služi za WMS slike u izvornoj projekciji DGU-a i Ministarstva (kao u Ivanovoj Zemljici),
 * koje karta postavlja kao sliku s četiri kuta.
 */
const a = 6378137, f = 1 / 298.257222101; // GRS80
const k0 = 0.9999, lon0 = (16.5 * Math.PI) / 180, FE = 500000;
const n = f / (2 - f);
const A = (a / (1 + n)) * (1 + n * n / 4 + n ** 4 / 64);
const alpha = [n / 2 - (2 / 3) * n * n + (5 / 16) * n ** 3, (13 / 48) * n * n - (3 / 5) * n ** 3, (61 / 240) * n ** 3];
const beta = [n / 2 - (2 / 3) * n * n + (37 / 96) * n ** 3, (1 / 48) * n * n + (1 / 15) * n ** 3, (17 / 480) * n ** 3];
const delta = [2 * n - (2 / 3) * n * n - 2 * n ** 3, (7 / 3) * n * n - (8 / 5) * n ** 3, (56 / 15) * n ** 3];
const e = Math.sqrt(f * (2 - f));

/** [lng, lat] → [E, N] u metrima (EPSG:3765). */
export function toHtrs([lng, lat]: [number, number]): [number, number] {
  const phi = (lat * Math.PI) / 180, lam = (lng * Math.PI) / 180 - lon0;
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lam)), eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let E = eta, N = xi;
  for (let j = 1; j <= 3; j++) {
    E += alpha[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    N += alpha[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
  }
  return [FE + k0 * A * E, k0 * A * N];
}

/** [E, N] (EPSG:3765) → [lng, lat]. */
export function fromHtrs([x, y]: [number, number]): [number, number] {
  const xi = y / (k0 * A), eta = (x - FE) / (k0 * A);
  let xp = xi, ep = eta;
  for (let j = 1; j <= 3; j++) {
    xp -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    ep -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
  let phi = chi;
  for (let j = 1; j <= 3; j++) phi += delta[j - 1] * Math.sin(2 * j * chi);
  const lam = lon0 + Math.atan2(Math.sinh(ep), Math.cos(xp));
  return [(lam * 180) / Math.PI, (phi * 180) / Math.PI];
}

/**
 * Okvir u EPSG:3765 oko obuhvata [w, s, e, n] (WGS84), kvadratan, s rubom `pad` metara,
 * i četiri kuta slike u redu koji traži MapLibre (gore lijevo, gore desno, dolje desno, dolje lijevo).
 */
export function htrsFrame(bounds: [number, number, number, number], pad: number) {
  const [w, s, e, nn] = bounds;
  const pts = [toHtrs([w, s]), toHtrs([e, s]), toHtrs([e, nn]), toHtrs([w, nn])];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + pad;
  const box: [number, number, number, number] = [cx - half, cy - half, cx + half, cy + half];
  const corners = [fromHtrs([box[0], box[3]]), fromHtrs([box[2], box[3]]), fromHtrs([box[2], box[1]]), fromHtrs([box[0], box[1]])] as [[number, number], [number, number], [number, number], [number, number]];
  return { box, corners };
}

/** Geometrija u pregledniku: točka u čestici, okvir, točka za oznaku (pregled i rad bez signala). */
export type Poly = GeoJSON.Polygon | GeoJSON.MultiPolygon;
export const polys = (g: Poly): number[][][][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

export function inRing(x: number, y: number, r: number[][]) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
}
export const contains = (g: Poly, x: number, y: number) => polys(g).some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)));

export function bbox(g: Poly) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of polys(g)) for (const [x, y] of p[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return [w, s, e, n];
}

/** Točka sigurno unutar čestice: središte okvira ili prva točka prema njemu. */
export function labelPoint(g: Poly): [number, number] {
  const [w, s, e, n] = bbox(g);
  const cx = (w + e) / 2, cy = (s + n) / 2;
  if (contains(g, cx, cy)) return [cx, cy];
  const ring = polys(g)[0][0];
  for (let k = 0.1; k < 1; k += 0.1) for (const [x, y] of ring) {
    const px = x + (cx - x) * k, py = y + (cy - y) * k;
    if (contains(g, px, py)) return [px, py];
  }
  return [ring[0][0], ring[0][1]];
}

/** Čestica pod točkom u popisu GeoJSON čestica. */
export function featureAt<F extends GeoJSON.Feature<Poly>>(list: F[], x: number, y: number): F | undefined {
  return list.find((f) => { const [w, s, e, n] = bbox(f.geometry); return x >= w && x <= e && y >= s && y <= n && contains(f.geometry, x, y); });
}

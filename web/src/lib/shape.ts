/**
 * Oblik čestice za crtanje: geometrija (lng/lat) -> točke u kvadratu 0..1000.
 * Isti okvir koriste fotografija izrezana u obliku čestice i vlasnikove bilješke,
 * pa se bilješke uvijek poklapaju s oblikom, na karti i u oglasu.
 */
export type Pt = [number, number];
export const BOX = 1000;

function ringArea(r: number[][]) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}

/** Najveći vanjski prsten (MultiPolygon/Polygon), projiciran i upisan u kvadrat s rubom `pad`. */
export function shapeOf(geom: GeoJSON.Geometry, pad = 70): { pts: Pt[]; path: string } {
  const polys: number[][][][] = geom.type === 'MultiPolygon' ? (geom.coordinates as any) : geom.type === 'Polygon' ? [geom.coordinates as any] : [];
  if (!polys.length) return { pts: [], path: '' };
  const outer = polys.map((p) => p[0]).sort((a, b) => ringArea(b) - ringArea(a))[0];
  const lat0 = (outer.reduce((s, c) => s + c[1], 0) / outer.length) * (Math.PI / 180);
  const proj = outer.map(([x, y]) => [x * Math.cos(lat0), -y]);
  const xs = proj.map((p) => p[0]), ys = proj.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const k = (BOX - 2 * pad) / span;
  const offX = (BOX - (maxX - minX) * k) / 2, offY = (BOX - (maxY - minY) * k) / 2;
  const pts = proj.map(([x, y]) => [Math.round((x - minX) * k + offX), Math.round((y - minY) * k + offY)] as Pt);
  return { pts, path: 'M' + pts.map((p) => p.join(',')).join('L') + 'Z' };
}

/** Rukom nacrtan krug oko okvira (iz dizajna), skaliran na w×h. */
export function handRing(w: number, h: number) {
  const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
  const P = (ax: number, ay: number) => `${(cx + ax * rx).toFixed(1)},${(cy + ay * ry).toFixed(1)}`;
  return `M${P(-0.95, -0.1)} C${P(-0.92, -0.95)} ${P(0.6, -1.15)} ${P(1, -0.5)} C${P(1.3, 0.1)} ${P(0.75, 1.05)} ${P(-0.08, 1.02)} C${P(-0.9, 1)} ${P(-1.18, 0.33)} ${P(-0.9, -0.33)} C${P(-0.77, -0.64)} ${P(-0.46, -0.85)} ${P(-0.15, -0.92)}`;
}

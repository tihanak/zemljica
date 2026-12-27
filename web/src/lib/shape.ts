/**
 * Oblik čestice za crtanje: geometrija (lng/lat) -> točke u kvadratu 0..1000.
 * U istom su okviru spremljene vlasnikove bilješke, pa se uvijek poklapaju s oblikom.
 */
export type Pt = [number, number];
export const BOX = 1000;

function ringArea(r: number[][]) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}

/** `unit` = jedinica okvira po metru. Najveći vanjski prsten (MultiPolygon/Polygon), projiciran i upisan u kvadrat s rubom `pad`. */
export function shapeOf(geom: GeoJSON.Geometry, pad = 70): { pts: Pt[]; path: string; unit: number } {
  const polys: number[][][][] = geom.type === 'MultiPolygon' ? (geom.coordinates as any) : geom.type === 'Polygon' ? [geom.coordinates as any] : [];
  if (!polys.length) return { pts: [], path: '', unit: 1 };
  const outer = polys.map((p) => p[0]).sort((a, b) => ringArea(b) - ringArea(a))[0];
  const lat0 = (outer.reduce((s, c) => s + c[1], 0) / outer.length) * (Math.PI / 180);
  const proj = outer.map(([x, y]) => [x * Math.cos(lat0), -y]);
  const xs = proj.map((p) => p[0]), ys = proj.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const k = (BOX - 2 * pad) / span;
  const offX = (BOX - (maxX - minX) * k) / 2, offY = (BOX - (maxY - minY) * k) / 2;
  // zatvoren prsten: zadnja točka ponavlja prvu
  const last = proj.length - 1;
  if (proj[0][0] === proj[last][0] && proj[0][1] === proj[last][1]) proj.pop();
  const pts = proj.map(([x, y]) => [Math.round((x - minX) * k + offX), Math.round((y - minY) * k + offY)] as Pt);
  return { pts, path: 'M' + pts.map((p) => p.join(',')).join('L') + 'Z', unit: k / 111320 };
}

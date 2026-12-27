import { useMemo } from 'react';
import { brand } from '../brand';
import { box, DOT_RADIUS, marksOf, markWidth, pathOf, plan, r1, ringsPath, type LandType, type Rings } from '../lib/land';

/** Uzorak zemlje preko čestice. `unit` = jedinica crteža po metru. */
export function LandMarks({ rings, type, unit = 1 }: { rings: Rings; type: LandType; unit?: number }) {
  const d = useMemo(() => {
    const m = marksOf(rings, type, unit), r = DOT_RADIUS * m.scale * unit;
    return {
      lines: m.lines.map((l) => pathOf(l, false)).join(''),
      fill: m.dots.map(([x, y]) => `M${r1(x - r)} ${r1(y)}a${r1(r)} ${r1(r)} 0 1 0 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 0 ${r1(-2 * r)} 0Z`).join('') + m.tris.map((t) => pathOf(t)).join(''),
      width: markWidth(type) * m.scale * unit,
    };
  }, [rings, type, unit]);
  const c = brand.land[type].mark;
  return <>{d.lines && <path d={d.lines} fill="none" stroke={c} strokeWidth={d.width} />}{d.fill && <path d={d.fill} fill={c} />}</>;
}

/** Čestica u boji svoje zemlje, u pravom obliku iz katastra. */
export function LandShape({ geometry, type, height }: { geometry: GeoJSON.Geometry; type: LandType; height?: number }) {
  const { rings } = useMemo(() => plan(geometry), [geometry]);
  if (!rings.length) return null;
  const [a, b, c, d] = box(rings[0]), p = Math.max(c - a, d - b) * 0.05;
  return (
    <svg viewBox={`${r1(a - p)} ${r1(b - p)} ${r1(c - a + 2 * p)} ${r1(d - b + 2 * p)}`} style={{ display: 'block', width: '100%', height: height ?? 'auto' }} aria-hidden="true">
      <path d={ringsPath(rings)} fill={brand.land[type].color} fillRule="evenodd" />
      <LandMarks rings={rings} type={type} />
    </svg>
  );
}

/** Mali obris čestice (gumb "Obiđi među", poslana poruka). */
export function LandOutline({ geometry, size }: { geometry: GeoJSON.Geometry; size: number }) {
  const { rings } = useMemo(() => plan(geometry), [geometry]);
  if (!rings.length) return null;
  const [a, b, c, d] = box(rings[0]), m = Math.max(c - a, d - b) || 1, w = (m / size) * 4;
  return (
    <svg width={size} height={size} viewBox={`${r1(a - (m - c + a) / 2 - w)} ${r1(b - (m - d + b) / 2 - w)} ${r1(m + 2 * w)} ${r1(m + 2 * w)}`} style={{ flex: 'none' }} aria-hidden="true">
      <path d={pathOf(rings[0])} fill="none" stroke="currentColor" strokeWidth={w} strokeLinejoin="round" />
    </svg>
  );
}

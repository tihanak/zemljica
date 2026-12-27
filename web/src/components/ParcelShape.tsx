import { useMemo } from 'react';
import { BOX, shapeOf } from '../lib/shape';
import type { Note } from '../lib/api';
import type { LandType, Rings } from '../lib/land';
import { brand } from '../brand';
import { LandMarks } from './LandShape';

const C = brand.colors;

/** Bilješke vlasnika (crte i kratki tekst) preko čestice, s bijelim rubom da se čitaju na svakoj boji. */
export function NotesLayer({ notes }: { notes: Note[] }) {
  return (
    <g>
      {notes.map((n, i) => {
        if (n.t === 'line') {
          const d = 'M' + n.pts.map((p) => p.join(',')).join('L');
          return (
            <g key={i} fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d={d} stroke={C.white} strokeWidth={24} /><path d={d} stroke={C.ink} strokeWidth={11} />
            </g>
          );
        }
        return (
          <text key={i} x={n.x} y={n.y} fontFamily={brand.fonts.display} fontWeight={800} fontSize={76} fill={C.ink}
            stroke={C.white} strokeWidth={16} paintOrder="stroke" strokeLinejoin="round">{n.s}</text>
        );
      })}
    </g>
  );
}

/** Čestica u okviru 0..1000 s vlasnikovim bilješkama, u boji svoje zemlje. */
export function ParcelShape({ geometry, type, notes = [], alt }: { geometry: GeoJSON.Geometry; type: LandType; notes?: Note[]; alt?: string }) {
  const s = useMemo(() => shapeOf(geometry), [geometry]);
  const rings = useMemo<Rings>(() => (s.pts.length ? [s.pts] : []), [s]);
  return (
    <svg viewBox={`0 0 ${BOX} ${BOX}`} role={alt ? 'img' : undefined} aria-label={alt} aria-hidden={alt ? undefined : true} style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}>
      <path d={s.path} fill={brand.land[type].color} />
      <LandMarks rings={rings} type={type} unit={s.unit} />
      <path d={s.path} fill="none" stroke={C.ink} strokeWidth={10} strokeLinejoin="round" />
      <NotesLayer notes={notes} />
    </svg>
  );
}

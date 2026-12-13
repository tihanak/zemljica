import { useId, useMemo, type ReactNode } from 'react';
import { BOX, shapeOf } from '../lib/shape';
import type { Note } from '../lib/api';
import { brand } from '../brand';

const C = brand.colors;

/** Bilješke vlasnika (crte žarom, tekst rukopisom). */
export function NotesLayer({ notes, dim }: { notes: Note[]; dim?: boolean }) {
  return (
    <g opacity={dim ? 0.5 : 1}>
      {notes.map((n, i) =>
        n.t === 'line' ? (
          <path key={i} d={'M' + n.pts.map((p) => p.join(',')).join('L')} fill="none" stroke={C.ember} strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <text key={i} x={n.x} y={n.y} fontFamily={brand.fonts.hand} fontWeight={700} fontSize={62} fill={C.white}
            stroke={C.night} strokeWidth={14} paintOrder="stroke" strokeLinejoin="round">{n.s}</text>
        ),
      )}
    </g>
  );
}

/**
 * Fotografija izrezana u stvarnom obliku čestice iz katastra, s obrubom i bilješkama.
 * Bez fotografije: oblik u breskvi s rukom crtanim šrafom.
 */
export function ParcelShape({ geometry, photoUrl, notes = [], label, outline = true, ring = false, glow = false, children, alt }: {
  geometry: GeoJSON.Geometry; photoUrl?: string | null; notes?: Note[]; label?: string; outline?: boolean; ring?: boolean; glow?: boolean;
  children?: ReactNode; alt?: string;
}) {
  const id = useId().replace(/:/g, '');
  const { path } = useMemo(() => shapeOf(geometry), [geometry]);
  return (
    <svg viewBox={`0 0 ${BOX} ${BOX}`} role={alt ? 'img' : undefined} aria-label={alt} aria-hidden={alt ? undefined : true} style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}>
      <defs>
        <clipPath id={`c${id}`}><path d={path} /></clipPath>
        <pattern id={`h${id}`} width="36" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="36" height="36" fill={C.peach} />
          <line x1="0" y1="0" x2="0" y2="36" stroke={C.ember} strokeOpacity="0.35" strokeWidth="6" />
        </pattern>
        <filter id={`g${id}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="28" /></filter>
      </defs>
      {glow && <path d={path} fill={C.ember} opacity={0.55} filter={`url(#g${id})`} />}
      {photoUrl ? (
        <image href={photoUrl} x="0" y="0" width={BOX} height={BOX} preserveAspectRatio="xMidYMid slice" clipPath={`url(#c${id})`} />
      ) : (
        <path d={path} fill={`url(#h${id})`} />
      )}
      {outline && <path d={path} fill="none" stroke={C.night} strokeWidth={6} strokeLinejoin="round" />}
      {ring && (
        <path d="M60,470 C70,90 880,20 960,300 C1040,580 800,960 470,960 C140,960 10,760 60,520 C90,380 200,270 330,220"
          fill="none" stroke={C.ember} strokeWidth={16} strokeLinecap="round" />
      )}
      {label && <text x={40} y={50} fontFamily={brand.fonts.mono} fontSize={30} fill={C.night}>{label}</text>}
      <NotesLayer notes={notes} />
      {children}
    </svg>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { plural, useContactLabel, useT } from '../i18n';
import { api, type ParcelListing } from '../lib/api';
import { box, noteFor, pathOf, perimeter, plan, polygonsOf, r1, ringsPath, sidesOf, walkMinutes, type Pt } from '../lib/land';
import { bbox, type Poly } from '../lib/geo';
import type { MessageKey } from '../i18n/hr';
import { brand } from '../brand';
import { Icon } from './Icon';
import { LandMarks } from './LandShape';

interface Around { parcels: GeoJSON.Geometry[]; buildings: GeoJSON.Geometry[] }
const INK = brand.colors.ink;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** "Obiđi među": hodaš granicom čestice, a vlasnik za svaku stranu kaže što je ondje. */
export function Walk({ listing: l, onBack, onContact }: { listing: ParcelListing; onBack: () => void; onContact: () => void }) {
  const t = useT();
  const contact = useContactLabel();
  const [step, setStep] = useState(0);
  const [around, setAround] = useState<Around | null>(null);
  const { rings, frame, parts } = useMemo(() => plan(l.geometry), [l.geometry]);
  const sides = useMemo(() => (rings.length ? sidesOf(rings[0]) : []), [rings]);
  const line = useRef<SVGPathElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const first = l.owner_name.split(' ')[0];
  const total = perimeter(sides), min = walkMinutes(total);
  const end = step >= sides.length;
  const side = sides[Math.min(step, sides.length - 1)];

  useEffect(() => {
    const [w, s, e, n] = bbox(l.geometry as Poly), d = Math.min(0.012, Math.max(e - w, n - s) * 0.8);
    api<Around>(`/api/around?bbox=${[w - d, s - d, e + d, n + d].map((x) => x.toFixed(5)).join(',')}`).then(setAround).catch(() => {});
  }, [l.geometry]);

  // točka hoda stranom na kojoj smo
  useEffect(() => {
    const p = line.current, c = dot.current;
    if (!p || !c || calm()) return;
    const n = p.getTotalLength(), t0 = performance.now();
    let raf = 0;
    p.style.strokeDasharray = String(n);
    const tick = (now: number) => {
      let u = Math.min(1, (now - t0) / 1300);
      u = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
      const q = p.getPointAtLength(n * u);
      p.style.strokeDashoffset = String(n * (1 - u));
      c.setAttribute('cx', String(q.x)); c.setAttribute('cy', String(q.y));
      if (u < 1) raf = requestAnimationFrame(tick);
    };
    tick(t0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  const near = useMemo(() => {
    const d = (gs: GeoJSON.Geometry[]) => gs.flatMap(polygonsOf).map((p) => ringsPath(p.map((r) => r.map(frame.to)))).join('');
    return around && { parcels: d(around.parcels), buildings: d(around.buildings) };
  }, [around, frame]);

  if (!side) return null;
  const [a, b, c, d] = box(rings[0]);
  const m = Math.max(c - a, (d - b) * 0.8), pad = m * 0.16, w = m / 50;
  const last: Pt = side.pts[side.pts.length - 1];
  const thick = { fill: 'none', stroke: INK, strokeWidth: r1(w), strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  const note = noteFor(l.sides, sides, Math.min(step, sides.length - 1));

  return (
    <div className="walk">
      <button className="sq back" aria-label={t('common.back')} onClick={onBack}><Icon name="back" /></button>
      <div className="walk-plan">
        <svg viewBox={`${r1(a - pad)} ${r1(b - pad * 1.5)} ${r1(c - a + 2 * pad)} ${r1(d - b + pad * 2.4)}`} role="img" aria-label={t('walk.plan')}>
          {near && <path d={near.parcels} fill="none" stroke="var(--t)" strokeOpacity=".28" strokeWidth={r1(m / 260)} />}
          <path d={ringsPath(rings)} fill="#fff" fillRule="evenodd" />
          <LandMarks rings={rings} type={l.land_type} />
          {near && <path d={near.buildings} fill={INK} fillOpacity=".45" />}
          <path d={pathOf(rings[0])} fill="none" stroke={INK} strokeOpacity=".3" strokeWidth={r1(w * 0.35)} />
          {sides.slice(0, step).map((s, i) => <path key={i} d={pathOf(s.pts, false)} {...thick} />)}
          {!end && <path key={`cur${step}`} ref={line} d={pathOf(side.pts, false)} {...thick} />}
          <circle key={`dot${step}`} ref={dot} cx={last[0]} cy={last[1]} r={r1(w * 1.7)} fill="#fff" stroke={INK} strokeWidth={r1(w * 0.9)} />
        </svg>
      </div>
      <div className="walk-text">
        <div className="walk-sides" role="group" aria-label={t('walk.sides')}>
          {sides.map((s, i) => (
            <button key={i} className={i <= step ? 'on' : ''} style={{ flex: Math.max(1, s.len) }} aria-label={t('walk.side', { dir: t(`dir.${s.dir}` as MessageKey), n: s.len })} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}><i /></button>
          ))}
        </div>
        <div aria-live="polite">
          {end ? (
            <><h1>{t('walk.done')}</h1><p>{t(plural(min, 'walk.total.one', 'walk.total.few', 'walk.total.many'), { m: total, n: min })}{parts > 1 && ` ${t('walk.parts')}`}</p></>
          ) : (
            <><h1>{t('walk.side', { dir: t(`dir.${side.dir}` as MessageKey), n: side.len })}</h1><p>{note || t('walk.noNote', { name: first })}</p></>
          )}
        </div>
        {end ? (
          <div className="row pair">
            <button className="btn" onClick={onContact}>{contact(first)}</button>
            <button className="btn alt" onClick={() => setStep(0)}>{t('walk.again')}</button>
          </div>
        ) : (
          <button className="btn btn-block" onClick={() => setStep(step + 1)}>{t(step === sides.length - 1 ? 'walk.finish' : 'walk.next')}</button>
        )}
      </div>
    </div>
  );
}

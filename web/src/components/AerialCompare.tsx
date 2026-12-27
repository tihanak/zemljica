import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { brand } from '../brand';
import { useT } from '../i18n';
import { DEMO } from '../lib/api';
import { bbox, type Poly } from '../lib/geo';
import { CURRENT_EDITION, dofImage, EDITIONS } from '../lib/explore';
import { htrsFrame } from '../lib/htrs';
import { Icon } from './Icon';

const C = brand.colors;
/** Koliko okolice (m) oko čestice prikazuje snimka. */
const FRAME_PAD = 220;
type Side = 'plan' | string; // 'plan' ili oznaka DOF snimke

/** Stil jedne strane: katastarski plan (bijele čestice) ili DOF snimka, uvijek s obrisom odabrane čestice. */
function styleFor(side: Side, outline: Poly, attribution: string): maplibregl.StyleSpecification {
  const base = DEMO ? import.meta.env.BASE_URL : '/';
  const sources: Record<string, maplibregl.SourceSpecification> = { sel: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: outline } } };
  const layers: maplibregl.LayerSpecification[] = [{ id: 'bg', type: 'background', paint: { 'background-color': side === 'plan' ? C.road : '#3a3f36' } }];
  if (side === 'plan') {
    const src = DEMO ? { source: 'cad' } : { source: 'cad', 'source-layer': 'parcels' };
    sources.cad = DEMO
      ? { type: 'geojson', data: `${base}demo/cestice.json`, attribution }
      : { type: 'vector', tiles: [`${location.origin}/tiles/{z}/{x}/{y}.pbf`], minzoom: 14, maxzoom: 18, attribution };
    layers.push(
      { id: 'cad-fill', type: 'fill', ...src, paint: { 'fill-color': C.white } } as any,
      { id: 'cad-line', type: 'line', ...src, paint: { 'line-color': C.hedge, 'line-width': 1.2 } } as any,
    );
  } else {
    // jedna slika oko čestice u EPSG:3765 (DGU), postavljena na četiri kuta
    const { box, corners } = htrsFrame(bbox(outline) as [number, number, number, number], FRAME_PAD);
    sources.dof = { type: 'image', url: dofImage(side, box), coordinates: corners } as any;
    layers.push({ id: 'dof', type: 'raster', source: 'dof', paint: { 'raster-fade-duration': 0 } });
  }
  layers.push({ id: 'sel-line', type: 'line', source: 'sel', layout: { 'line-join': 'round' }, paint: { 'line-color': side === 'plan' ? C.ink : '#ffd84d', 'line-width': 3.5 } });
  return { version: 8, sources, layers };
}

/**
 * Usporedba s razdjelnikom: lijevo i desno ista karta, povuci crtu između njih.
 * "aerial" = katastarski plan i današnja snimka; "time" = dvije DGU snimke iz različitih godina.
 */
export function AerialCompare({ geometry, title, mode, onClose }: { geometry: Poly; title: string; mode: 'aerial' | 'time'; onClose: () => void }) {
  const t = useT();
  const wrap = useRef<HTMLDivElement>(null);
  const boxA = useRef<HTMLDivElement>(null), boxB = useRef<HTMLDivElement>(null);
  const maps = useRef<{ a?: maplibregl.Map; b?: maplibregl.Map }>({});
  const [left, setLeft] = useState<Side>(mode === 'aerial' ? 'plan' : '2014-2016');
  const [right, setRight] = useState<Side>(CURRENT_EDITION);
  const [pct, setPct] = useState(50);
  const [failed, setFailed] = useState(false);
  const attribution = t('aerial.source');

  useEffect(() => {
    if (!boxA.current || !boxB.current) return;
    const [w, s, e, n] = bbox(geometry);
    const frame = htrsFrame([w, s, e, n], FRAME_PAD).corners;
    const lngs = frame.map((c) => c[0]), lats = frame.map((c) => c[1]);
    const maxBounds: [[number, number], [number, number]] = [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
    const opts = { bounds: [[w, s], [e, n]] as [[number, number], [number, number]], fitBoundsOptions: { padding: 60, maxZoom: 19 }, maxZoom: 20, minZoom: 14, maxBounds, attributionControl: false as const, dragRotate: false, pitchWithRotate: false };
    let a: maplibregl.Map, b: maplibregl.Map;
    try {
      a = new maplibregl.Map({ container: boxA.current, style: styleFor(left, geometry, attribution), ...opts });
      b = new maplibregl.Map({ container: boxB.current, style: styleFor(right, geometry, attribution), interactive: false, ...opts });
    } catch { setFailed(true); return; }
    a.touchZoomRotate.disableRotation();
    a.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    a.on('move', () => b.jumpTo({ center: a.getCenter(), zoom: a.getZoom() }));
    b.on('error', (ev: any) => { if (ev?.sourceId === 'dof') setFailed(true); });
    a.on('error', (ev: any) => { if (ev?.sourceId === 'dof') setFailed(true); });
    maps.current = { a, b };
    return () => { a.remove(); b.remove(); maps.current = {}; };
    // stil se mijenja zasebno (setStyle), karte se rade samo jednom
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry]);
  useEffect(() => { setFailed(false); maps.current.a?.setStyle(styleFor(left, geometry, attribution)); }, [left, geometry, attribution]);
  useEffect(() => { setFailed(false); maps.current.b?.setStyle(styleFor(right, geometry, attribution)); }, [right, geometry, attribution]);

  // razdjelnik: povlačenje prstom ili mišem, strelice na tipkovnici
  const drag = (ev: React.PointerEvent) => {
    const el = wrap.current;
    if (!el) return;
    (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      setPct(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const name = (side: Side) => (side === 'plan' ? t('aerial.plan') : t('aerial.photo', { year: EDITIONS.find((e) => e.key === side)?.label ?? side }));
  const picker = (value: Side, set: (v: Side) => void, label: string) => (
    <label className="aerial-pick">{label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {mode === 'aerial' && <option value="plan">{t('aerial.plan')}</option>}
        {EDITIONS.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
      </select>
    </label>
  );

  return (
    <section className="overlay aerial" role="dialog" aria-modal="true" aria-label={mode === 'aerial' ? t('aerial.title') : t('aerial.timeTitle')}>
      <div className="aerial-head">
        <button className="sq" aria-label={t('common.back')} onClick={onClose}><Icon name="back" /></button>
        <div className="grow"><h1>{mode === 'aerial' ? t('aerial.title') : t('aerial.timeTitle')}</h1><p>{title}</p></div>
      </div>
      <div className="aerial-stage" ref={wrap}>
        <div ref={boxA} className="aerial-map" />
        <div ref={boxB} className="aerial-map top" style={{ clipPath: `inset(0 0 0 ${pct}%)` }} />
        <span className="aerial-tag l">{name(left)}</span>
        <span className="aerial-tag r">{name(right)}</span>
        <div className="aerial-divider" style={{ left: `${pct}%` }}>
          <button role="slider" aria-label={t('aerial.divider')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
            onPointerDown={drag} onKeyDown={(e) => { if (e.key === 'ArrowLeft') setPct((p) => Math.max(0, p - 5)); if (e.key === 'ArrowRight') setPct((p) => Math.min(100, p + 5)); }}>
            <Icon name="back" size={16} /><Icon name="back" size={16} />
          </button>
        </div>
        {(failed || DEMO) && <div className="aerial-note" role="status">{DEMO ? t('aerial.demo') : t('aerial.unavailable')}</div>}
      </div>
      <div className="aerial-foot">
        <div className="row pair">
          {picker(left, setLeft, t('aerial.left'))}
          {picker(right, setRight, t('aerial.right'))}
        </div>
        <p className="hint">{mode === 'aerial' ? t('aerial.hint') : t('aerial.timeHint')}</p>
      </div>
    </section>
  );
}

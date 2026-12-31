/**
 * Faza 4 Ivanove Zemljice na kartici čestice: teren i sunce, okolica (sadržaji), prostorni plan, slični oblici.
 */
import { MiniMap } from './MiniMap';
import { DemoNote } from './DemoNote';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { fmtArea, useT, landUseName, locale } from '../i18n';
import { api, type Parcel } from '../lib/api';
import { bbox, type Poly } from '../lib/geo';
import { htrsFrame, toHtrs } from '../lib/htrs';
import { planImage, toMetres } from '../lib/explore';
import { DEMO } from '../lib/api';
import { dateOfDay, dayOfYear, sunDay } from '../lib/sun';
import { Icon } from './Icon';
import { propertyLine, type Property } from '../lib/property';
import { priceOf, type Deal } from '../lib/deal';
import { landStyle, REALTY_TYPES, type LandType } from '../lib/land';
import type { MessageKey } from '../i18n/hr';

export interface Terrain { slope_pct: number; aspect_deg: number | null; elev_min: number; elev_max: number }
export interface NearbyItem { kind: string; name: string | null; distance_m: number }
export interface PlanLayer { county: string; id: string; title: string; wms: string }
export interface FoundParcel {
  id: number; broj: string; area_m2: number; ko_name: string; use: string | null; land_type: string; lng: number; lat: number;
  slope_pct: number | null; aspect_deg: number | null; distance_m: number | null; minutes?: number | null; score?: number;
  climate?: { sun_hours: number; frost_days: number; rain_days: number; hot_days: number | null };
  listing: { id: string; title: string; deal: Deal; price_eur: number; property?: Property; more?: number } | null;
}

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export const aspectKey = (deg: number) => DIRS[Math.round(deg / 45) % 8];
const time = (d: Date | null) => (d ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '–');
const km = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })} km`);

export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <section className="overlay sheet-panel" role="dialog" aria-modal="true" aria-label={title}>
      <div className="row between"><h1>{title}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
      {children}
    </section>
  );
}

/** Nagib, strana, visina i dnevno svjetlo kroz godinu. */
export function TerrainSun({ parcel: p, onClose }: { parcel: Parcel; onClose: () => void }) {
  const t = useT();
  const [terrain, setTerrain] = useState<Terrain | null | undefined>(undefined);
  const [day, setDay] = useState(dayOfYear());
  useEffect(() => { api<{ terrain: Terrain | null }>(`/api/parcels/${p.id}/terrain`).then((r) => setTerrain(r.terrain)).catch(() => setTerrain(null)); }, [p.id]);
  const sun = sunDay(p.lat, p.lng, dateOfDay(day));
  const year = useMemo(() => Array.from({ length: 24 }, (_, i) => sunDay(p.lat, p.lng, dateOfDay(1 + Math.round(i * 15.2))).hours), [p.lat, p.lng]);
  const word = (s: number) => (s < 3 ? t('terrain.flat') : s < 8 ? t('terrain.gentle') : s < 15 ? t('terrain.moderate') : t('terrain.steep'));
  return (
    <Panel title={t('terrain.title')} onClose={onClose}>
      <section className="card quiet">
        {terrain === undefined && <p>{t('common.loading')}</p>}
        {terrain === null && <p className="hint">{t('terrain.none')}</p>}
        {terrain && <>
          <p className="big-fact"><b>{word(terrain.slope_pct)}</b>, {t('terrain.slope', { n: terrain.slope_pct.toLocaleString(locale()) })}</p>
          <p>{terrain.aspect_deg == null ? t('terrain.noAspect') : t('terrain.aspect', { dir: t(`dir.${aspectKey(terrain.aspect_deg)}`) })}</p>
          <p>{terrain.elev_min === terrain.elev_max ? t('terrain.height', { n: terrain.elev_min }) : t('terrain.heights', { a: terrain.elev_min, b: terrain.elev_max })}</p>
          <span className="hint">{t('terrain.source')}</span>
        </>}
      </section>
      <section className="daylight">
        <div className="row between"><h2>{t('sun.title')}</h2><b>{t('sun.hours', { h: Math.floor(sun.hours), m: Math.round((sun.hours % 1) * 60) })}</b></div>
        <svg viewBox="0 0 240 60" className="sun-year" aria-hidden="true">
          {year.map((h, i) => <rect key={i} x={i * 10} y={60 - (h / 16) * 60} width={8} height={(h / 16) * 60} rx={1} className={Math.abs(i - (day - 1) / 15.2) < 0.6 ? 'on' : ''} />)}
        </svg>
        <input type="range" min={1} max={365} value={day} aria-label={t('sun.day')} onChange={(e) => setDay(Number(e.target.value))} />
        <div className="row between"><small>{t('sun.jan')}</small><b>{dateOfDay(day).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}</b><small>{t('sun.dec')}</small></div>
        <p>{t('sun.times', { rise: time(sun.sunrise), set: time(sun.sunset), alt: Math.round(sun.noonAltitude) })}</p>
        <span className="hint">{t('sun.note')}</span>
      </section>
    </Panel>
  );
}

/** Najbliža škola, vrtić, trgovina, ljekarna, bolnica i čvor autoceste (zračna udaljenost). */
export function Surroundings({ parcel: p, onClose }: { parcel: Parcel; onClose: () => void }) {
  const t = useT();
  const [r, setR] = useState<{ as_of: string | null; items: NearbyItem[] } | null>(null);
  useEffect(() => { api<typeof r>(`/api/parcels/${p.id}/nearby`).then(setR).catch(() => setR({ as_of: null, items: [] })); }, [p.id]);
  return (
    <Panel title={t('nearby.title')} onClose={onClose}>
      {!r && <p>{t('common.loading')}</p>}
      {DEMO && <p className="demo-note"><b>{t('demo.sample')}</b> {t('demo.sample.osm')}</p>}
      {r && !r.as_of && !DEMO && <p className="hint">{t('nearby.none')}</p>}
      {r?.as_of && <>
        <div className="lines">
          {r.items.map((x) => (
            <div key={x.kind}><span className="grow"><b>{t(`poi.${x.kind}` as any)}</b><small>{x.name ?? t('nearby.unnamed')}</small></span><b>{km(x.distance_m)}</b></div>
          ))}
        </div>
        {!DEMO && <span className="hint">{t('nearby.source', { date: r.as_of })}</span>}
      </>}
    </Panel>
  );
}

/** Prostorni plan: list ISPU-a za okvir oko čestice u EPSG:3765, s približnim obrisom čestice. */
export function PlanMap({ parcel: p, geometry, onClose }: { parcel: Parcel; geometry: Poly; onClose: () => void }) {
  const t = useT();
  const [plans, setPlans] = useState<PlanLayer[] | null>(null);
  const [pick, setPick] = useState(0);
  const [pad, setPad] = useState(180);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api<{ plans: PlanLayer[] }>(`/api/parcels/${p.id}/plans`).then((r) => setPlans(r.plans)).catch(() => setPlans([])); }, [p.id]);
  const { box } = htrsFrame(bbox(geometry) as [number, number, number, number], pad);
  const size = box[2] - box[0];
  const outline = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flatMap((poly) => poly.map((ring) =>
    ring.map((c) => { const [x, y] = toHtrs(c as [number, number]); return `${((x - box[0]) / size) * 1000},${((box[3] - y) / size) * 1000}`; }).join(' ')));
  const layer = plans?.[pick];
  useEffect(() => setFailed(false), [pick, pad]);
  return (
    <Panel title={t('plan.title')} onClose={onClose}>
      <DemoNote k="demo.no.plan" />
      {!plans && <p>{t('common.loading')}</p>}
      {plans?.length === 0 && <p className="hint">{t('plan.none')}</p>}
      {layer && <>
        <select aria-label={t('plan.pick')} value={pick} onChange={(e) => setPick(Number(e.target.value))}>
          {plans!.map((x, i) => <option key={x.id} value={i}>{x.title}</option>)}
        </select>
        <div className="plan-frame">
          {!failed && <img src={planImage(layer.wms, layer.id, box)} alt={layer.title} onError={() => setFailed(true)} />}
          <svg viewBox="0 0 1000 1000" aria-hidden="true">{outline.map((pts, i) => <polygon key={i} points={pts} />)}</svg>
          {failed && <p className="aerial-note">{t('plan.failed')}</p>}
        </div>
        <div className="row between">
          <div className="row">
            <button className="ib" aria-label={t('plan.zoomIn')} disabled={pad <= 60} onClick={() => setPad((x) => Math.max(60, x / 2))}><Icon name="plus" /></button>
            <button className="ib" aria-label={t('plan.zoomOut')} disabled={pad >= 1440} onClick={() => setPad((x) => Math.min(1440, x * 2))}><span aria-hidden="true" className="minus">−</span></button>
          </div>
          <a className="hint" href="https://ispu.mgipu.hr/" target="_blank" rel="noreferrer">© MPGI · ISPU ↗</a>
        </div>
        <span className="hint">{t('plan.note')}</span>
      </>}
    </Panel>
  );
}

/** Čestice sličnog oblika u krugu od 3 km, površina ±20 %. */
export function SimilarShapes({ parcel: p, onClose, onOpen }: { parcel: Parcel; onClose: () => void; onOpen: (id: number) => void }) {
  const t = useT();
  const [r, setR] = useState<{ items: FoundParcel[]; total: number } | null>(null);
  const [radius, setRadius] = useState(3000);
  useEffect(() => {
    setR(null);
    api<{ items: FoundParcel[]; total: number }>(`/api/parcels/${p.id}/similar`, { body: { radiusM: radius, tolerance: 20, threshold: 0.75, limit: 20 } }).then(setR).catch(() => setR({ items: [], total: 0 }));
  }, [p.id, radius]);
  return (
    <Panel title={t('similar.title')} onClose={onClose}>
      <span className="hint">{t('similar.text', { area: fmtArea(p.area_m2) })}</span>
      <div className="chips" role="group" aria-label={t('similar.radius')}>
        {[1000, 3000, 10000].map((m) => <button key={m} aria-pressed={radius === m} onClick={() => setRadius(m)}>{km(m)}</button>)}
      </div>
      {!r && <p>{t('common.loading')}</p>}
      {r?.items.length === 0 && <p className="hint">{t('similar.none')}</p>}
      <FoundList items={r?.items ?? []} onOpen={onOpen} />
    </Panel>
  );
}

/** Popis nađenih: ono što je u ponudi ima boju svoje vrste i cijenu kao na karti, ostale čestice su bijele. */
export function FoundList({ items, onOpen }: { items: FoundParcel[]; onOpen: (id: number, listingId?: string) => void }) {
  const t = useT();
  return (
    <div className="lines found">
      {items.map((x) => (
        <button key={x.id} className={'row between' + (x.listing ? ' offer' : '')} style={x.listing ? landStyle(x.land_type as LandType) : undefined} onClick={() => onOpen(x.id, x.listing?.id)}>
          <span className="grow"><b>{x.listing ? x.listing.title : t('parcel.no', { broj: x.broj })}</b>
            <small>{[propertyLine(x.listing?.property, t) || fmtArea(x.area_m2), (REALTY_TYPES as string[]).includes(x.land_type) && x.listing ? t(`land.${x.land_type}` as MessageKey) : x.use && landUseName(x.use), t('parcel.ko', { ko: x.ko_name.charAt(0) + x.ko_name.slice(1).toLowerCase() }),
              x.slope_pct != null && t('terrain.slopeShort', { n: x.slope_pct.toLocaleString(locale()) }), x.minutes != null && t('find.minutes', { n: x.minutes }),
              x.distance_m != null && km(x.distance_m), !!x.listing?.more && t('units.more', { n: x.listing.more })].filter(Boolean).join(' · ')}</small>
            {x.climate && <small>{t('climate.line', { sun: x.climate.sun_hours.toLocaleString(locale()), frost: x.climate.frost_days, rain: x.climate.rain_days })}</small>}</span>
          {x.score != null ? <b>{x.score} %</b> : x.listing ? <b className="found-price">{priceOf(x.listing.price_eur, { deal: x.listing.deal, land_type: x.land_type }, t)}</b> : null}
        </button>
      ))}
    </div>
  );
}

/** 3D pogled (Ivanov context3d): teren iz otvorenih visinskih podataka, zgrade po načinu uporabe, obris čestice. */
export function ThreeD({ parcel: p, geometry, onClose }: { parcel: Parcel; geometry: GeoJSON.Geometry; onClose: () => void }) {
  const t = useT();
  return (
    <Panel title={t('threeD.title')} onClose={onClose}>
      <DemoNote k="demo.no.terrain3d" />
      <MiniMap className="tall" threeD center={[p.lng, p.lat]} zoom={16.6} highlight={geometry} label={t('threeD.title')} />
      <span className="hint">{t('threeD.note')}</span>
    </Panel>
  );
}

/** Vrhovi u kojima se međa stvarno lomi (više od 7°), kao u Ivanovom field.js. */
function turningCorners(g: GeoJSON.Geometry, toM: (c: number[]) => [number, number]) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const out: { ll: [number, number]; m: [number, number] }[] = [];
  const edges: [number, number][][] = [];
  for (const poly of polys) for (const ring of poly) {
    const pts = ring.slice(0, -1).map((c) => ({ ll: c as [number, number], m: toM(c) }));
    pts.forEach((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length].m, b = pts[(i + 1) % pts.length].m;
      const u = [p.m[0] - a[0], p.m[1] - a[1]], v = [b[0] - p.m[0], b[1] - p.m[1]];
      const turn = Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])) * 180 / Math.PI;
      if (turn > 7) out.push(p);
      edges.push([p.m, b]);
    });
  }
  return { corners: out, edges };
}
const segDist = (p: number[], a: number[], b: number[]) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const s = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - s * dx, p[1] - a[1] - s * dy);
};

/** Mjerenje na terenu (Ivanov field.js): od dodirnute ceste ili moje lokacije do najbližeg kuta i međe. */
export function FieldMeasure({ parcel: p, geometry, onClose }: { parcel: Parcel; geometry: GeoJSON.Geometry; onClose: () => void }) {
  const t = useT();
  const [from, setFrom] = useState<{ ll: [number, number]; acc?: number } | null>(null);
  const [gpsError, setGpsError] = useState(false);
  const toM = useMemo(() => toMetres([p.lng, p.lat]), [p.lng, p.lat]);
  const shape = useMemo(() => turningCorners(geometry, toM), [geometry, toM]);
  const res = useMemo(() => {
    if (!from) return null;
    const q = toM(from.ll);
    const corner = shape.corners.map((c) => ({ ...c, d: Math.hypot(c.m[0] - q[0], c.m[1] - q[1]) })).sort((a, b) => a.d - b.d)[0];
    const edge = Math.min(...shape.edges.map(([a, b]) => segDist(q, a, b)));
    return { corner, edge };
  }, [from, shape, toM]);
  const here = () => {
    setGpsError(false);
    if (DEMO) { setFrom({ ll: [p.lng + 0.0004, p.lat - 0.0002], acc: 8 }); return; }
    navigator.geolocation?.getCurrentPosition((pos) => setFrom({ ll: [pos.coords.longitude, pos.coords.latitude], acc: pos.coords.accuracy }), () => setGpsError(true), { enableHighAccuracy: true, timeout: 15000 });
  };
  const m = (d: number) => `≈ ${d.toLocaleString(locale(), { maximumFractionDigits: d < 10 ? 1 : 0 })} m`;
  return (
    <Panel title={t('field.title')} onClose={onClose}>
      <p className="hint">{t('field.tap')}</p>
      <MiniMap center={[p.lng, p.lat]} zoom={17.5} highlight={geometry} onClick={(c) => setFrom({ ll: c })} label={t('field.title')}
        points={from ? [from.ll] : []} lines={res?.corner ? [[from!.ll, res.corner.ll]] : []} className="tall" />
      <button className="btn alt" onClick={here}><Icon name="gps" size={20} />{t('map.myLocation')}</button>
      <DemoNote k="demo.no.gps" />
      {gpsError && <span className="hint">{t('map.gpsDenied')}</span>}
      {res && (
        <div className="big-facts">
          <span>{from?.acc ? t('field.fromGps', { m: Math.ceil(from.acc) }) : t('field.fromPoint')}</span>
          {res.corner && <span>{t('field.corner')} <b>{m(res.corner.d)}</b></span>}
          <span>{t('field.edge')} <b>{m(res.edge)}</b></span>
        </div>
      )}
      <span className="hint">{t('field.note')}</span>
    </Panel>
  );
}

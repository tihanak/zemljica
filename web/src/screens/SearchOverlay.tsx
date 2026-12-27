import { useEffect, useState } from 'react';
import { fmtArea, useT } from '../i18n';
import { api, type AddressHit, type Ko } from '../lib/api';
import { Icon } from '../components/Icon';
import { DemoNote } from '../components/DemoNote';
import { FoundList, type FoundParcel } from '../components/ParcelInsights';
import { isEmpty, parseIntent, type Intent, type Place } from '../lib/intent';

interface Hit { id: number; broj: string; area_m2: number; ko_name: string }

export function ParcelFinder({ kos, onPick, actionLabel }: { kos: Ko[]; onPick: (h: Hit) => void; actionLabel?: string }) {
  const t = useT();
  const [ko, setKo] = useState<number>(kos.length === 1 ? kos[0].id : 0);
  const [koText, setKoText] = useState(kos.length === 1 ? kos[0].name : '');
  // ~3.500 k.o. u cijeloj Hrvatskoj: tražimo po imenu ili matičnom broju umjesto dugog padajućeg popisa
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const koHits = koText && !ko ? kos.filter((k) => norm(k.name).startsWith(norm(koText)) || String(k.id).startsWith(koText)).slice(0, 8) : [];
  const [broj, setBroj] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broj.trim() || !ko) return;
    setHits(await api<Hit[]>(`/api/parcels/search?ko=${ko}&broj=${encodeURIComponent(broj.trim())}`).catch(() => []));
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <form onSubmit={go} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="field">
          <label htmlFor="ko">{t('search.ko')}</label>
          <input id="ko" autoComplete="off" placeholder={t('search.koPh')} value={koText} onChange={(e) => { setKoText(e.target.value); setKo(0); setHits(null); }} />
          {koHits.length > 0 && (
            <div className="choices">
              {koHits.map((k) => <button type="button" key={k.id} onClick={() => { setKo(k.id); setKoText(k.name); }}>{k.name} <span className="muted">{k.id}</span></button>)}
            </div>
          )}
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="broj">{t('search.broj')}</label>
            <input id="broj" inputMode="text" placeholder="npr. 769/1" value={broj} onChange={(e) => setBroj(e.target.value)} />
          </div>
          <button className="btn" type="submit" disabled={!ko}>{t('search.go')}</button>
        </div>
      </form>
      {hits && hits.length === 0 && <span className="hint">{t('search.none')}</span>}
      {hits && hits.map((h) => (
        <button key={h.id} type="button" className="btn alt between" onClick={() => onPick(h)}>
          <span>k.č. {h.broj}</span>
          <span className="muted">{fmtArea(h.area_m2)}</span>
          {actionLabel && <span>{actionLabel}</span>}
        </button>
      ))}
    </div>
  );
}

/** Traženje po adresi (DGU INSPIRE adrese): "Ilica 1, Zagreb", "Školska 5a Ledinec". */
function AddressFinder({ near, onPick }: { near?: [number, number]; onPick: (h: AddressHit) => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const [hits, setHits] = useState<AddressHit[] | null>(null);
  useEffect(() => {
    const q = text.trim();
    if (q.length < 3) { setHits(null); return; }
    const timer = setTimeout(() => {
      const at = near ? `&lng=${near[0]}&lat=${near[1]}` : '';
      api<AddressHit[]>(`/api/addresses?q=${encodeURIComponent(q)}${at}`).then(setHits).catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [text, near]);
  return (
    <div className="field">
      <label htmlFor="addr">{t('address.label')}</label>
      <input id="addr" type="search" autoComplete="off" placeholder={t('address.ph')} value={text} onChange={(e) => setText(e.target.value)} />
      <DemoNote k="demo.no.address" />
      {hits && hits.length === 0 && <span className="hint">{t('address.none')}</span>}
      {hits && hits.length > 0 && (
        <div className="choices">
          {hits.map((h) => <button type="button" key={h.id} onClick={() => onPick(h)}><Icon name="gps" size={18} />{h.label}</button>)}
        </div>
      )}
    </div>
  );
}

/** Kriteriji iz opisa → upit za /api/parcels/find. Bez mjesta traži se 10 km oko središta karte. */
export function intentQuery(i: Intent, near?: [number, number]) {
  const where = i.place
    ? (i.driveMinutes ? { drive: { lng: i.place.lng, lat: i.place.lat, minutes: i.driveMinutes } } : { near: { lng: i.place.lng, lat: i.place.lat, radiusM: (i.radiusKm ?? 5) * 1000 } })
    : near ? { near: { lng: near[0], lat: near[1], radiusM: 10_000 } } : {};
  return { ...where, minArea: i.minArea, maxArea: i.maxArea, maxPrice: i.maxPrice, landTypes: i.landTypes, built: i.built, maxSlope: i.maxSlope,
    aspect: i.aspect, amenities: i.amenities, listedOnly: i.listedOnly, sort: i.sort ?? 'best', limit: 30 };
}

/** Opis kriterija riječima (oznake ispod polja), da se vidi što je pretraga razumjela. */
function useIntentChips() {
  const t = useT();
  const n = (v: number) => v.toLocaleString('hr-HR', { maximumFractionDigits: 0 });
  return (i: Intent) => [
    i.place && (i.driveMinutes ? t('smart.drive', { n: i.driveMinutes, place: i.place.name }) : t('smart.near', { km: i.radiusKm ?? 5, place: i.place.name })),
    i.minArea != null && i.maxArea != null ? `${n(i.minArea)}–${n(i.maxArea)} m²` : i.minArea != null ? t('smart.minArea', { n: n(i.minArea) }) : i.maxArea != null ? t('smart.maxArea', { n: n(i.maxArea) }) : null,
    i.maxPrice != null && t('smart.maxPrice', { n: n(i.maxPrice) }),
    ...(i.landTypes ?? []).map((l) => t(`land.${l}` as any)),
    i.built && t(i.built === 'empty' ? 'smart.empty' : 'smart.built'),
    i.maxSlope != null && t(i.maxSlope <= 3 ? 'terrain.flat' : 'terrain.gentle'),
    i.aspect && t('smart.aspect', { dir: t(`dir.${i.aspect}` as any) }),
    ...Object.entries(i.amenities ?? {}).map(([k, v]) => t('smart.amenity', { what: t(`poi.${k}` as any), km: v })),
    i.listedOnly && t('smart.listed'),
    i.sort && i.sort !== 'best' && t(`smart.sort.${i.sort}` as any),
  ].filter(Boolean) as string[];
}

/** Pametna pretraga (prema Ivanovoj Zemljici): opiši idealnu česticu svojim riječima. */
function SmartFinder({ kos, near, onPick }: { kos: Ko[]; near?: [number, number]; onPick: (id: number) => void }) {
  const t = useT();
  const chipsOf = useIntentChips();
  const places: Place[] = kos.map((k) => ({ id: k.id, name: k.name.charAt(0) + k.name.slice(1).toLowerCase().replace(/([ -])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()), lng: (k.west + k.east) / 2, lat: (k.south + k.north) / 2 }));
  const [text, setText] = useState('');
  const [intent, setIntent] = useState<Intent | null>(null);
  const [res, setRes] = useState<{ items: FoundParcel[]; total: number; capped: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const i = parseIntent(text, places);
    setIntent(i); setRes(null); setError(null);
    if (isEmpty(i)) return;
    setBusy(true);
    try { setRes(await api('/api/parcels/find', { body: intentQuery(i, near) })); } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };
  const chips = intent ? chipsOf(intent) : [];
  return (
    <form className="smart" onSubmit={go}>
      <label htmlFor="smart"><Icon name="sparkle" size={18} />{t('smart.label')}</label>
      <textarea id="smart" rows={2} placeholder={t('smart.ph')} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn" disabled={busy || text.trim().length < 3}>{busy ? t('common.loading') : t('smart.go')}</button>
      {intent && isEmpty(intent) && <span className="hint">{t('smart.notUnderstood')}</span>}
      {chips.length > 0 && <div className="chips static" aria-label={t('smart.understood')}>{chips.map((c) => <span key={c}>{c}</span>)}{!intent?.place && <span>{t('smart.aroundMap')}</span>}</div>}
      <DemoNote k="demo.no.osm" />
      {error && <div className="error">{error}</div>}
      {res && <span className="hint">{res.total === 0 ? t('smart.none') : t(res.capped ? 'smart.countMany' : 'smart.count', { n: res.total })}</span>}
      {res && <FoundList items={res.items} onOpen={onPick} />}
    </form>
  );
}

const PRESETS: number[][][] = [
  [[28, 38], [292, 38], [292, 164], [28, 164]],
  [[85, 20], [245, 20], [245, 180], [85, 180]],
  [[26, 68], [295, 68], [295, 134], [26, 134]],
  [[51, 17], [125, 17], [125, 111], [261, 111], [261, 183], [51, 183]],
];
const crosses = (pts: number[][]) => {
  const cr = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < pts.length; i++) for (let j = i + 2; j < pts.length; j++) {
    if (!i && j === pts.length - 1) continue;
    const [a, b, c, d] = [pts[i], pts[(i + 1) % pts.length], pts[j], pts[(j + 1) % pts.length]];
    if (cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0) return true;
  }
  return false;
};

/** Pronađi sličan oblik (Ivanov filters.js): nacrtaj česticu, traži slične oko središta karte. */
function ShapeSketch({ near, onPick }: { near?: [number, number]; onPick: (id: number) => void }) {
  const t = useT();
  const [pts, setPts] = useState<number[][]>([]);
  const [drag, setDrag] = useState(-1);
  const [match, setMatch] = useState(75);
  const [minA, setMinA] = useState(''); const [maxA, setMaxA] = useState('');
  const [res, setRes] = useState<{ items: FoundParcel[]; total: number; capped: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const local = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse());
    return [Math.max(4, Math.min(316, Math.round(p.x))), Math.max(4, Math.min(196, Math.round(p.y)))];
  };
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    const [x, y] = local(e);
    const hit = pts.findIndex((q) => Math.hypot(q[0] - x, q[1] - y) < 11);
    if (hit >= 0) setDrag(hit);
    else if (pts.length < 40) { setDrag(pts.length); setPts([...pts, [x, y]]); }
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => { if (drag >= 0) { const q = local(e); setPts((p) => p.map((v, i) => (i === drag ? q : v))); } };
  const go = async () => {
    setError(null); setRes(null);
    if (pts.length < 3) { setError(t('sketch.min')); return; }
    if (crosses(pts)) { setError(t('sketch.cross')); return; }
    if (!near) return;
    const num = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : undefined);
    setBusy(true);
    try {
      setRes(await api('/api/parcels/find', { body: { near: { lng: near[0], lat: near[1], radiusM: 10000 }, shape: pts, shapeThreshold: match / 100, minArea: num(minA), maxArea: num(maxA), limit: 30 } }));
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="smart sketch">
      <label><Icon name="area" size={18} />{t('sketch.title')}</label>
      <div className="chips" role="group" aria-label={t('sketch.presets')}>
        {(['rect', 'square', 'narrow', 'l'] as const).map((k, i) => <button key={k} type="button" onClick={() => setPts(PRESETS[i].map((p) => [...p]))}>{t(`sketch.${k}`)}</button>)}
      </div>
      <svg className="sketch-pad" viewBox="0 0 320 200" role="img" aria-label={t('sketch.pad')} onPointerDown={down} onPointerMove={move} onPointerUp={() => setDrag(-1)} onPointerCancel={() => setDrag(-1)}>
        <defs><pattern id="sk-grid" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="1" fill="var(--hedge)" /></pattern></defs>
        <rect width="320" height="200" fill="url(#sk-grid)" />
        {pts.length > 1 && <path d={`M${pts.map((p) => p.join(' ')).join(' L')}Z`} />}
        {!pts.length && <text x="160" y="104" textAnchor="middle">{t('sketch.empty')}</text>}
        {pts.map((p, i) => <circle key={i} className="v" cx={p[0]} cy={p[1]} r="5" />)}
      </svg>
      <div className="row between">
        <span className="hint">{t('sketch.hint')}</span>
        <span className="row" style={{ gap: 6 }}>
          <button type="button" className="ib" aria-label={t('map.drawUndo')} disabled={!pts.length} onClick={() => setPts(pts.slice(0, -1))}><Icon name="undo" /></button>
          <button type="button" className="ib" aria-label={t('sketch.clear')} disabled={!pts.length} onClick={() => setPts([])}><Icon name="close" /></button>
        </span>
      </div>
      <label className="label">{t('sketch.match', { n: match })}<input type="range" min={60} max={95} step={5} value={match} onChange={(e) => setMatch(Number(e.target.value))} /></label>
      <div className="row pair">
        <label className="label">{t('sketch.minArea')}<input inputMode="numeric" value={minA} onChange={(e) => setMinA(e.target.value)} /></label>
        <label className="label">{t('sketch.maxArea')}<input inputMode="numeric" value={maxA} onChange={(e) => setMaxA(e.target.value)} /></label>
      </div>
      <button type="button" className="btn" disabled={busy || pts.length < 3 || !near} onClick={go}>{busy ? t('common.loading') : t('sketch.go')}</button>
      <span className="hint">{t('sketch.note')}</span>
      {error && <div className="error">{error}</div>}
      {res && <span className="hint">{res.total === 0 ? t('smart.none') : t(res.capped ? 'smart.countMany' : 'smart.count', { n: res.total })}</span>}
      {res && <FoundList items={res.items} onOpen={onPick} />}
    </div>
  );
}

export function SearchOverlay({ kos, near, onClose, onPick, onPlace }: {
  kos: Ko[]; near?: [number, number]; onClose: () => void; onPick: (id: number) => void; onPlace: (lng: number, lat: number) => void;
}) {
  const t = useT();
  const [sketch, setSketch] = useState(false);
  return (
    <section className="overlay" role="dialog" aria-modal="true" aria-label={t('search.title')}>
      <div className="overlay-head">
        <button onClick={onClose} aria-label={t('common.back')} className="sq"><Icon name="back" /></button>
        <div className="t"><h1>{t('search.title')}</h1></div>
      </div>
      <div className="overlay-body">
        <SmartFinder kos={kos} near={near} onPick={onPick} />
        {sketch ? <ShapeSketch near={near} onPick={onPick} /> : <button className="btn alt" onClick={() => setSketch(true)}><Icon name="area" size={20} />{t('sketch.title')}</button>}
        <h2 className="or">{t('address.orAddress')}</h2>
        <AddressFinder near={near} onPick={(h) => onPlace(h.lng, h.lat)} />
        <h2 className="or">{t('address.orParcel')}</h2>
        <ParcelFinder kos={kos} onPick={(h) => onPick(h.id)} />
      </div>
    </section>
  );
}

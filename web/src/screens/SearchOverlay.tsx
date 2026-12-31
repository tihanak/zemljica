import { useEffect, useRef, useState } from 'react';
import type { MessageKey } from '../i18n/hr';
import { useKept } from '../lib/kept';
import { fmtArea, useT, locale } from '../i18n';
import { api, DEMO, type AddressHit, type Ko } from '../lib/api';
import { ALL_TYPES, LAND_TYPES, landStyle, REALTY_TYPES, type LandType } from '../lib/land';
import { DealToggle } from '../components/DealFields';
import type { Deal } from '../lib/deal';
import { Icon } from '../components/Icon';
import { FoundList, type FoundParcel } from '../components/ParcelInsights';
import { byClimate, isEmpty, parseIntent, type Intent, type Place } from '../lib/intent';

type Found = { items: FoundParcel[]; total: number; capped: boolean };
/** Odabrana čestica, i oglas kad ih je na čestici više. */
type Pick = (id: number, listingId?: string) => void;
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
            <input id="broj" inputMode="text" placeholder={t('search.brojPh')} value={broj} onChange={(e) => setBroj(e.target.value)} />
          </div>
          <button className="btn" type="submit" disabled={!ko}>{t('search.go')}</button>
        </div>
      </form>
      {hits && hits.length === 0 && <span className="hint">{t('search.none')}</span>}
      {hits && hits.map((h) => (
        <button key={h.id} type="button" className="btn alt between" onClick={() => onPick(h)}>
          <span>{t('parcel.no', { broj: h.broj })}</span>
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
      {DEMO && <p className="demo-note"><b>{t('demo.sample')}</b> {t('demo.sample.address')}</p>}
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
    : byClimate(i) ? { everywhere: true } : near ? { near: { lng: near[0], lat: near[1], radiusM: 10_000 } } : {};
  return { ...where, deal: i.deal, minArea: i.minArea, maxArea: i.maxArea, maxPrice: i.maxPrice, landTypes: i.landTypes, built: i.built, maxSlope: i.maxSlope,
    minRooms: i.minRooms, minLiving: i.minLiving, maxLiving: i.maxLiving, aspect: i.aspect, minSunHours: i.minSunHours, maxFrostDays: i.maxFrostDays, maxRainDays: i.maxRainDays, maxHotDays: i.maxHotDays, amenities: i.amenities, listedOnly: i.listedOnly, exchange: i.exchange, sort: i.sort ?? 'best', limit: 30 };
}

/** Uključeni filtar: oznaka s × koja ga poništava. Vrsta zemlje i nekretnine nosi svoju boju, ostalo plavu iz zaglavlja. */
interface Active { key: string; label: string; next: () => void }
function ActiveFilters({ items, onClear }: { items: Active[]; onClear: () => void }) {
  const t = useT();
  if (!items.length) return null;
  return (
    <div className="active-filters in-form" role="group" aria-label={t('filters.active')}>
      {items.map((c) => <button key={c.key} type="button" className="fchip" style={(ALL_TYPES as string[]).includes(c.key) ? landStyle(c.key as LandType) : undefined} aria-label={t('filters.remove', { what: c.label })} onClick={c.next}>{c.label}<Icon name="close" size={16} /></button>)}
      <button type="button" className="fclear" onClick={onClear}>{t('filters.clearAll')}</button>
    </div>
  );
}

/** Opis kriterija riječima (oznake ispod polja), da se vidi što je pretraga razumjela. */
function useIntentChips() {
  const t = useT();
  const n = (v: number) => v.toLocaleString(locale(), { maximumFractionDigits: 0 });
  const range = (lo?: number, hi?: number) => (lo != null && hi != null ? `${n(lo)}–${n(hi)} m²` : lo != null ? t('smart.minArea', { n: n(lo) }) : hi != null ? t('smart.maxArea', { n: n(hi) }) : null);
  /** `without` je isti opis bez tog kriterija. */
  return (i: Intent): { key: string; label: string; without: Intent }[] => {
    const cut = (...ks: (keyof Intent)[]) => { const x = { ...i }; ks.forEach((k) => delete x[k]); return x; };
    const out: [string, string | null | false | undefined, Intent][] = [
      ['deal', i.deal === 'najam' && t('deal.search.najam'), { ...i, deal: 'prodaja' }],
      ['place', i.place && (i.driveMinutes ? t('smart.drive', { n: i.driveMinutes, place: i.place.name }) : t('smart.near', { km: i.radiusKm ?? 5, place: i.place.name })), cut('place', 'driveMinutes', 'radiusKm')],
      ['area', range(i.minArea, i.maxArea), cut('minArea', 'maxArea')],
      ['price', i.maxPrice != null && t('smart.maxPrice', { n: n(i.maxPrice) }), cut('maxPrice')],
      ...(i.landTypes ?? []).map((l): [string, string, Intent] => {
        const rest = i.landTypes!.filter((x) => x !== l);
        return [l, t(`land.${l}`), rest.length ? { ...i, landTypes: rest } : cut('landTypes')];
      }),
      ['rooms', i.minRooms != null && t('smart.rooms', { n: i.minRooms }), cut('minRooms')],
      ['living', (i.minLiving != null || i.maxLiving != null) && t('smart.living', { what: range(i.minLiving, i.maxLiving)! }), cut('minLiving', 'maxLiving')],
      ['built', i.built && t(i.built === 'empty' ? 'smart.empty' : 'smart.built'), cut('built')],
      ['slope', i.maxSlope != null && t(i.maxSlope <= 3 ? 'terrain.flat' : 'terrain.gentle'), cut('maxSlope')],
      ['aspect', i.aspect && t('smart.aspect', { dir: t(`dir.${i.aspect}` as MessageKey) }), cut('aspect')],
      ...Object.entries(i.amenities ?? {}).map(([k, v]): [string, string, Intent] => {
        const rest = { ...i.amenities }; delete rest[k as keyof typeof rest];
        return [k, t('smart.amenity', { what: t(`poi.${k}` as MessageKey), km: v }), Object.keys(rest).length ? { ...i, amenities: rest } : cut('amenities')];
      }),
      ['sun', i.minSunHours != null && t('climate.minSun', { n: n(i.minSunHours) }), cut('minSunHours')],
      ['frost', i.maxFrostDays != null && t('climate.maxFrost', { n: i.maxFrostDays }), cut('maxFrostDays')],
      ['rain', i.maxRainDays != null && t('climate.maxRain', { n: i.maxRainDays }), cut('maxRainDays')],
      ['hot', i.maxHotDays != null && t('climate.maxHot', { n: i.maxHotDays }), cut('maxHotDays')],
      ['listed', i.listedOnly && t('smart.listed'), cut('listedOnly')],
      ['exchange', i.exchange && t('exchange.filter'), cut('exchange')],
      ['sort', i.sort && i.sort !== 'best' && t(`smart.sort.${i.sort}` as MessageKey), cut('sort')],
    ];
    return out.filter((x) => !!x[1]).map(([key, label, without]) => ({ key, label: label as string, without }));
  };
}

/** Pametna pretraga (prema Ivanovoj Zemljici): opiši idealnu česticu svojim riječima. */
function SmartFinder({ kos, near, deal, onDeal, onPick }: { deal: Deal; onDeal: (d: Deal) => void; kos: Ko[]; near?: [number, number]; onPick: Pick }) {
  const t = useT();
  const chipsOf = useIntentChips();
  const places: Place[] = kos.map((k) => ({ id: k.id, name: k.name.charAt(0) + k.name.slice(1).toLowerCase().replace(/([ -])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()), lng: (k.west + k.east) / 2, lat: (k.south + k.north) / 2 }));
  const [text, setText] = useKept('words.text', '');
  const [intent, setIntent] = useKept<Intent | null>('words.intent', null);
  const [res, setRes] = useKept<Found | null>('words.res', null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useRef(0);
  const look = async (found: Intent) => {
    const me = ++run.current;
    // bez riječi "najam" ili "prodaja" vrijedi ono što je odabrano na karti
    const i = isEmpty(found) ? found : { ...found, deal: found.deal ?? deal };
    if (i.deal) onDeal(i.deal);
    setIntent(i); setRes(null); setError(null);
    if (isEmpty(i)) { setBusy(false); return; }
    setBusy(true);
    try { const r = await api<Found>('/api/parcels/find', { body: intentQuery(i, near) }); if (me === run.current) setRes(r); }
    catch (err: any) { if (me === run.current) setError(err.message); } finally { if (me === run.current) setBusy(false); }
  };
  const clear = () => { run.current++; onDeal('prodaja'); setText(''); setIntent(null); setRes(null); setError(null); setBusy(false); };
  /** Poništen zadnji kriterij: nema se više što tražiti. */
  const drop = (i: Intent) => (isEmpty(i) ? clear() : look(i));
  const go = (e: React.FormEvent) => { e.preventDefault(); look(parseIntent(text, places)); };
  const chips = intent ? chipsOf(intent) : [];
  return (
    <form className="smart" onSubmit={go}>
      <label htmlFor="smart"><Icon name="sparkle" size={18} />{t('smart.label')}</label>
      <textarea id="smart" rows={2} placeholder={t('smart.ph')} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn" disabled={busy || text.trim().length < 3}>{busy ? t('common.loading') : t('smart.go')}</button>
      {intent && isEmpty(intent) && <span className="hint">{t('smart.notUnderstood')}</span>}
      <ActiveFilters items={chips.map((c) => ({ key: c.key, label: c.label, next: () => drop(c.without) }))} onClear={clear} />
      {chips.length > 0 && !intent?.place && <span className="hint">{t(byClimate(intent!) ? 'climate.everywhere' : 'smart.aroundMap')}</span>}
      {DEMO && intent && byClimate(intent) && <p className="demo-note"><b>{t('demo.sample')}</b> {t('climate.demo')}</p>}
      {DEMO && <p className="demo-note"><b>{t('demo.sample')}</b> {t('demo.sample.osm')}</p>}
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
function ShapeSketch({ near, onPick }: { near?: [number, number]; onPick: Pick }) {
  const t = useT();
  const [pts, setPts] = useKept<number[][]>('shape.pts', []);
  const [drag, setDrag] = useState(-1);
  const [match, setMatch] = useKept('shape.match', 75);
  const [minA, setMinA] = useKept('shape.min', ''); const [maxA, setMaxA] = useKept('shape.max', '');
  const [res, setRes] = useKept<Found | null>('shape.res', null);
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
          <button type="button" className="ib" aria-label={t('sketch.clear')} disabled={!pts.length} onClick={() => { setPts([]); setRes(null); setError(null); }}><Icon name="close" /></button>
        </span>
      </div>
      <label className="label">{t('sketch.match', { n: match })}<input type="range" min={60} max={95} step={5} value={match} onChange={(e) => setMatch(Number(e.target.value))} /></label>
      <div className="row pair">
        <label className="label">{t('sketch.minArea')}<input inputMode="numeric" placeholder={t('filters.any')} value={minA} onChange={(e) => setMinA(e.target.value)} /></label>
        <label className="label">{t('sketch.maxArea')}<input inputMode="numeric" placeholder={t('filters.any')} value={maxA} onChange={(e) => setMaxA(e.target.value)} /></label>
      </div>
      <button type="button" className="btn" disabled={busy || pts.length < 3 || !near} onClick={go}>{busy ? t('common.loading') : t('sketch.go')}</button>
      <span className="hint">{t('sketch.note')}</span>
      {error && <div className="error">{error}</div>}
      {res && <span className="hint">{res.total === 0 ? t('smart.none') : t(res.capped ? 'smart.countMany' : 'smart.count', { n: res.total })}</span>}
      {res && <FoundList items={res.items} onOpen={onPick} />}
    </div>
  );
}

type Scope = 'near' | 'view' | 'ko' | 'area' | 'all';
/** Pragovi za klimu; vrijednost je broj u prosječnoj godini. */
const CLIMATE = [['minSun', 'climate.minSun', 'climate.sun', [2100, 2300, 2500, 2700, 2900]], ['maxFrost', 'climate.maxFrost', 'climate.frost', [5, 20, 40, 60, 80]],
  ['maxRain', 'climate.maxRain', 'climate.rain', [100, 110, 120, 130]], ['maxHot', 'climate.maxHot', 'climate.hot', [5, 10, 20, 30]]] as const;
const AMENITIES = ['school', 'kindergarten', 'shop', 'pharmacy', 'hospital'] as const;
const num = (v: string) => { const n = Number(v.replace(/\s/g, '').replace(',', '.')); return v.trim() && Number.isFinite(n) ? n : undefined; };

interface Filters { deal: Deal; f: Record<string, string>; scope: Scope; types: LandType[]; listed: boolean; swap: boolean; pub: boolean }
const BLANK: Record<string, string> = { radius: '5', tolerance: '10', built: '', aspect: '', axis: '', sort: 'best' };
/** Brojčana polja redom kao u obrascu, za oznake uključenih filtara. */
const NUMERIC: [string, MessageKey][] = [['ideal', 'filters.ideal'], ['minArea', 'filters.minArea'], ['maxArea', 'filters.maxArea'], ['minWidth', 'filters.minWidth'], ['minLength', 'filters.minLength'],
  ['minRooms', 'filters.minRooms'], ['minLiving', 'filters.minLiving'], ['maxLiving', 'filters.maxLiving'], ['maxSlope', 'filters.maxSlope'], ['maxRoad', 'filters.maxRoad'], ['maxCoast', 'filters.maxCoast'],
  ['drive', 'filters.drive'], ['maxPrice', 'filters.maxPrice'], ['maxPerM2', 'filters.maxPerM2']];

/** Svi Ivanovi filtri pretrage na jednom mjestu (filters.js i explore.js). */
function FilterFinder({ kos, near, view, area, deal, onDeal, onPick, onShow, onDraw, onClearArea }: {
  kos: Ko[]; near?: [number, number]; view?: [number, number, number, number]; area: [number, number][] | null; deal: Deal; onDeal: (d: Deal) => void;
  onPick: Pick; onShow: (items: FoundParcel[]) => void; onDraw: () => void; onClearArea: () => void;
}) {
  const t = useT();
  const [f, setF] = useKept('filters.f', BLANK);
  const [keptScope, setScope] = useKept<Scope>('filters.scope', area ? 'area' : 'near');
  const scope: Scope = keptScope === 'area' && !area ? 'near' : keptScope; // područje je u međuvremenu poništeno na karti
  const [ko, setKo] = useKept<number>('filters.ko', kos[0]?.id ?? 0);
  const [types, setTypes] = useKept<LandType[]>('filters.types', []);
  const [listed, setListed] = useKept('filters.listed', false);
  const [swap, setSwap] = useKept('filters.swap', false);
  const [pub, setPub] = useKept('filters.pub', false);
  const [res, setRes] = useKept<Found | null>('filters.res', null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useRef(0);
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const field = (k: string, label: string, ph = '') => (
    <label className="label" key={k}>{label}<input inputMode="decimal" value={f[k] ?? ''} placeholder={ph || t('filters.any')} onChange={set(k)} /></label>
  );
  const look = async (q: Filters) => {
    const { f } = q, me = ++run.current;
    setError(null); setRes(null); setBusy(false);
    const ideal = num(f.ideal ?? ''), tol = (num(f.tolerance) ?? 10) / 100;
    const minA = num(f.minArea ?? ''), maxA = num(f.maxArea ?? ''), minL = num(f.minLiving ?? ''), maxL = num(f.maxLiving ?? '');
    if ((minA != null && maxA != null && minA > maxA) || (minL != null && maxL != null && minL > maxL)) { setError(t('filters.minMax')); return; }
    const amenities = Object.fromEntries(AMENITIES.map((k) => [k, num(f[`am_${k}`] ?? '')]).filter(([, v]) => v != null));
    const body: Record<string, unknown> = {
      deal: q.deal,
      minArea: ideal != null ? Math.round(ideal * (1 - tol)) : minA, maxArea: ideal != null ? Math.round(ideal * (1 + tol)) : maxA,
      minWidth: num(f.minWidth ?? ''), minLength: num(f.minLength ?? ''), maxSlope: num(f.maxSlope ?? ''), maxRoadM: num(f.maxRoad ?? ''), maxCoastKm: num(f.maxCoast ?? ''),
      maxPrice: num(f.maxPrice ?? ''), maxPricePerM2: num(f.maxPerM2 ?? ''), landTypes: q.types.length ? q.types : undefined,
      minRooms: num(f.minRooms ?? ''), minLiving: minL, maxLiving: maxL,
      built: f.built || undefined, aspect: f.aspect || undefined, axis: f.axis || undefined, listedOnly: q.listed || undefined, exchange: (q.swap && q.deal === 'prodaja') || undefined, includePublic: q.pub || undefined,
      amenities: Object.keys(amenities).length ? amenities : undefined, sort: f.sort, limit: 50,
    };
    for (const [k] of CLIMATE) if (f[k]) body[{ minSun: 'minSunHours', maxFrost: 'maxFrostDays', maxRain: 'maxRainDays', maxHot: 'maxHotDays' }[k]] = Number(f[k]);
    const drive = num(f.drive ?? '');
    if (q.scope === 'all') body.everywhere = true;
    if (q.scope === 'near' && near) body.near = { lng: near[0], lat: near[1], radiusM: (num(f.radius) ?? 5) * 1000 };
    if (q.scope === 'view' && view) body.bbox = view;
    if (q.scope === 'ko') body.koIds = [ko];
    if (q.scope === 'area' && area) body.area = area;
    if (drive != null && near && q.scope !== 'all') body.drive = { lng: near[0], lat: near[1], minutes: drive };
    if (body.maxPricePerM2 != null) body.listedOnly = true;
    setBusy(true);
    try { const r = await api<Found>('/api/parcels/find', { body }); if (me === run.current) setRes(r); }
    catch (err: any) { if (me === run.current) setError(err.message); } finally { if (me === run.current) setBusy(false); }
  };
  const all: Filters = { deal, f, scope, types, listed, swap, pub };
  const go = (e: React.FormEvent) => { e.preventDefault(); look(all); };
  /** Poništi jedan filtar. Ako su rezultati već na ekranu, odmah se traži ponovno. */
  const drop = (part: Partial<Filters>) => {
    const q = { ...all, ...part };
    onDeal(q.deal); setF(q.f); setScope(q.scope); setTypes(q.types); setListed(q.listed); setSwap(q.swap); setPub(q.pub);
    if (res || busy) look(q);
  };
  const off = (...ks: string[]) => () => drop({ f: { ...f, ...Object.fromEntries(ks.map((k) => [k, BLANK[k] ?? ''])) } });
  const koName = (k?: Ko) => (k ? k.name.charAt(0) + k.name.slice(1).toLowerCase() : '');
  const rent = deal === 'najam';
  const active: Active[] = [
    ...(rent ? [{ key: 'deal', label: t('deal.search.najam'), next: () => drop({ deal: 'prodaja' }) }] : []),
    ...(scope !== 'near' ? [{ key: 'scope', label: scope === 'ko' ? t('parcel.ko', { ko: koName(kos.find((k) => k.id === ko)) }) : t(`filters.scope.${scope}`), next: () => { if (scope === 'area') onClearArea(); drop({ scope: 'near' }); } }] : []),
    ...types.map((k) => ({ key: k, label: t(`land.${k}`), next: () => drop({ types: types.filter((y) => y !== k) }) })),
    ...NUMERIC.filter(([k]) => num(f[k] ?? '') != null).map(([k, label]) => ({ key: k, label: `${t(rent && k === 'maxPrice' ? 'filters.maxRent' : label)}: ${f[k]}`, next: off(k) })),
    ...(f.axis ? [{ key: 'axis', label: `${t('filters.axis')}: ${t(`filters.axis.${f.axis}` as MessageKey)}`, next: off('axis') }] : []),
    ...(f.built ? [{ key: 'built', label: t(f.built === 'empty' ? 'smart.empty' : 'smart.built'), next: off('built') }] : []),
    ...(f.aspect ? [{ key: 'aspect', label: t('smart.aspect', { dir: t(`dir.${f.aspect}` as MessageKey) }), next: off('aspect') }] : []),
    ...CLIMATE.filter(([k]) => f[k]).map(([k, label]) => ({ key: k as string, label: t(label, { n: Number(f[k]).toLocaleString(locale()) }), next: off(k) })),
    ...AMENITIES.filter((k) => num(f[`am_${k}`] ?? '') != null).map((k) => ({ key: k as string, label: t('smart.amenity', { what: t(`poi.${k}`), km: f[`am_${k}`] }), next: off(`am_${k}`) })),
    ...(listed ? [{ key: 'listed', label: t('smart.listed'), next: () => drop({ listed: false }) }] : []),
    ...(swap && !rent ? [{ key: 'swap', label: t('exchange.filter'), next: () => drop({ swap: false }) }] : []),
    ...(pub ? [{ key: 'pub', label: t('filters.public'), next: () => drop({ pub: false }) }] : []),
  ];
  const reset = () => {
    run.current++;
    if (scope === 'area') onClearArea();
    onDeal('prodaja'); setF(BLANK); setScope('near'); setTypes([]); setListed(false); setSwap(false); setPub(false); setRes(null); setError(null); setBusy(false);
  };
  const typeChips = (label: string, list: LandType[]) => (
    <>
      <span className="label">{label}</span>
      <div className="type-chips" role="group" aria-label={label}>
        {list.map((k) => (
          <button key={k} type="button" aria-pressed={types.includes(k)} style={landStyle(k)}
            onClick={() => setTypes((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]))}>{t(`land.${k}`)}{types.includes(k) && <Icon name="close" size={14} />}</button>
        ))}
      </div>
    </>
  );
  return (
    <form className="smart filters" onSubmit={go}>
      <DealToggle mode="search" value={deal} onChange={(d) => drop({ deal: d })} />
      {rent && <span className="hint">{t('filters.rentNote')}</span>}
      <ActiveFilters items={active} onClear={reset} />
      <fieldset>
        <legend>{t('filters.where')}</legend>
        <div className="seg" role="radiogroup">
          {(['near', 'view', 'ko', 'area', 'all'] as Scope[]).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={scope === s} onClick={() => (s === 'area' && !area ? onDraw() : setScope(s))}>{t(`filters.scope.${s}` as any)}</button>
          ))}
        </div>
        {scope === 'near' && <label className="label">{t('filters.radius')}<select value={f.radius} onChange={set('radius')}>{[1, 3, 5, 10, 25, 50].map((r) => <option key={r} value={r}>{r} km</option>)}</select></label>}
        {scope === 'ko' && <label className="label">{t('search.ko')}<select value={ko} onChange={(e) => setKo(Number(e.target.value))}>{kos.map((k) => <option key={k.id} value={k.id}>{k.name.charAt(0) + k.name.slice(1).toLowerCase()}</option>)}</select></label>}
        {scope === 'all' && <span className="hint">{t('filters.allNote')}</span>}
        {scope === 'area' && area && <span className="hint">{t('filters.areaSet', { n: area.length })} <button type="button" className="link" onClick={onDraw}>{t('filters.redraw')}</button></span>}
      </fieldset>
      <fieldset>
        <legend>{t('filters.size')}</legend>
        <div className="grid2">
          {field('ideal', t('filters.ideal'), '900')}
          <label className="label">{t('filters.tolerance')}<select value={f.tolerance} onChange={set('tolerance')}>{[0, 5, 10, 20, 30, 50].map((v) => <option key={v} value={v}>± {v} %</option>)}</select></label>
          {field('minArea', t('filters.minArea'))}
          {field('maxArea', t('filters.maxArea'))}
          {field('minWidth', t('filters.minWidth'))}
          {field('minLength', t('filters.minLength'))}
        </div>
        <label className="label">{t('filters.axis')}<select value={f.axis} onChange={set('axis')}><option value="">{t('filters.any')}</option>{['EW', 'NESW', 'NS', 'NWSE'].map((a) => <option key={a} value={a}>{t(`filters.axis.${a}` as any)}</option>)}</select></label>
      </fieldset>
      <fieldset>
        <legend>{t('filters.land')}</legend>
        {typeChips(t('land.group.land'), LAND_TYPES)}
        {typeChips(t('land.group.realty'), REALTY_TYPES)}
        <label className="label">{t('filters.built')}<select value={f.built} onChange={set('built')}><option value="">{t('filters.any')}</option><option value="empty">{t('smart.empty')}</option><option value="has">{t('smart.built')}</option></select></label>
      </fieldset>
      <fieldset>
        <legend>{t('filters.realty')}</legend>
        <div className="grid2">{field('minLiving', t('filters.minLiving'))}{field('maxLiving', t('filters.maxLiving'))}{field('minRooms', t('filters.minRooms'))}</div>
        <span className="hint">{t('filters.realtyNote')}</span>
      </fieldset>
      <fieldset>
        <legend>{t('filters.terrain')}</legend>
        <div className="grid2">
          {field('maxSlope', t('filters.maxSlope'))}
          <label className="label">{t('filters.aspect')}<select value={f.aspect} onChange={set('aspect')}><option value="">{t('filters.any')}</option>{['N', 'E', 'S', 'W'].map((a) => <option key={a} value={a}>{t(`dir.${a}` as any)}</option>)}</select></label>
          {field('maxRoad', t('filters.maxRoad'))}
          {field('maxCoast', t('filters.maxCoast'))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t('filters.climate')}</legend>
        <div className="grid2">
          {CLIMATE.map(([k, , label, steps]) => <label key={k} className="label">{t(label)}<select value={f[k] ?? ''} onChange={set(k)}><option value="">{t('filters.any')}</option>{steps.map((v) => <option key={v} value={v}>{t(k === 'minSun' ? 'climate.atLeast' : 'climate.atMost', { n: v.toLocaleString(locale()) })}</option>)}</select></label>)}
        </div>
        <span className="hint">{t('climate.note')}{scope !== 'all' && ` ${t('climate.tryAll')}`}</span>
        {DEMO && <p className="demo-note"><b>{t('demo.sample')}</b> {t('climate.demo')}</p>}
      </fieldset>
      <fieldset>
        <legend>{t('filters.travel')}</legend>
        {field('drive', t('filters.drive'))}
        <div className="grid2">{AMENITIES.map((k) => field(`am_${k}`, t('filters.amenity', { what: t(`poi.${k}` as any) })))}</div>
        <span className="hint">{t('filters.travelNote')}</span>
        {DEMO && <p className="demo-note"><b>{t('demo.sample')}</b> {t('demo.sample.osm')}</p>}
      </fieldset>
      <fieldset>
        <legend>{t('filters.price')}</legend>
        <div className="grid2">{field('maxPrice', t(rent ? 'filters.maxRent' : 'filters.maxPrice'))}{field('maxPerM2', t('filters.maxPerM2'))}</div>
        {!rent && <label className="check"><input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} /> {t('smart.listed')}</label>}
        {!rent && <label className="check"><input type="checkbox" checked={swap} onChange={(e) => setSwap(e.target.checked)} /> {t('exchange.filter')}</label>}
        <label className="check"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> {t('filters.public')}</label>
        <span className="hint">{t('filters.publicNote')}</span>
      </fieldset>
      <label className="label">{t('filters.sort')}<select value={f.sort} onChange={set('sort')}>{['best', 'near', 'small', 'large', 'cheap', 'sunny'].map((k) => <option key={k} value={k}>{k === 'best' ? t('filters.sortBest') : t(`smart.sort.${k}` as any)}</option>)}</select></label>
      <div className="row pair">
        <button type="button" className="btn alt" onClick={reset}>{t('filters.clearAll')}</button>
        <button className="btn" disabled={busy}>{busy ? t('common.loading') : t('filters.go')}</button>
      </div>
      <span className="hint">{t('filters.note')}</span>
      {error && <div className="error">{error}</div>}
      <Results res={res} onPick={onPick} onShow={onShow} />
    </form>
  );
}

function Results({ res, onPick, onShow }: { res: Found | null; onPick: Pick; onShow: (items: FoundParcel[]) => void }) {
  const t = useT();
  if (!res) return null;
  return <>
    <div className="row between results-head" role="status">
      <b>{res.total === 0 ? t('smart.none') : t(res.capped ? 'smart.countMany' : 'smart.count', { n: res.total })}</b>
      {res.items.length > 0 && <button type="button" className="btn" onClick={() => onShow(res.items)}><Icon name="map" size={18} />{t('filters.onMap')}</button>}
    </div>
    <FoundList items={res.items} onOpen={onPick} />
  </>;
}

type Tab = 'words' | 'filters' | 'shape' | 'place';
/** Pretraga: sve Ivanove mogućnosti na jednom mjestu. */
export function SearchOverlay({ kos, near, view, area, deal, onDeal, start, onClose, onPick, onPlace, onShow, onDraw, onRadius, onClearArea }: {
  kos: Ko[]; near?: [number, number]; view?: [number, number, number, number]; area: [number, number][] | null; start?: Tab; deal: Deal; onDeal: (d: Deal) => void;
  onClearArea: () => void; onClose: () => void; onPick: Pick; onPlace: (lng: number, lat: number) => void;
  onShow: (items: FoundParcel[]) => void; onDraw: () => void; onRadius: () => void;
}) {
  const t = useT();
  const [tab, setTab] = useKept<Tab>('search.tab', 'words', start);
  return (
    <section className="overlay search-screen" role="dialog" aria-modal="true" aria-label={t('search.title')}>
      <div className="overlay-head">
        <button onClick={onClose} aria-label={t('common.back')} className="sq"><Icon name="back" /></button>
        <div className="t grow"><h1>{t('search.title')}</h1></div>
        <img src="/logo/znak.svg" alt="" className="search-mark" />
      </div>
      <div className="search-tabs" role="tablist">
        {(['words', 'filters', 'shape', 'place'] as Tab[]).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(`search.tab.${k}` as any)}</button>
        ))}
      </div>
      <div className="overlay-body">
        {tab === 'words' && <SmartFinder kos={kos} near={near} deal={deal} onDeal={onDeal} onPick={onPick} />}
        {tab === 'filters' && <FilterFinder kos={kos} near={near} view={view} area={area} deal={deal} onDeal={onDeal} onPick={onPick} onShow={onShow} onDraw={onDraw} onClearArea={onClearArea} />}
        {tab === 'shape' && <ShapeSketch near={near} onPick={onPick} />}
        {tab === 'place' && <>
          <AddressFinder near={near} onPick={(h) => onPlace(h.lng, h.lat)} />
          <h2 className="or">{t('address.orParcel')}</h2>
          <ParcelFinder kos={kos} onPick={(h) => onPick(h.id)} />
        </>}
        <div className="search-map-tools">
          <b>{t('search.onMap')}</b>
          <div className="row pair">
            <button className="btn alt" onClick={onRadius}><Icon name="radius" size={20} />{t('radius.title')}</button>
            <button className="btn alt" onClick={onDraw}><Icon name="area" size={20} />{t('map.draw')}</button>
          </div>
        </div>
      </div>
    </section>
  );
}

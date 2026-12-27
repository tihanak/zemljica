import { localSaved, toggleLocal } from '../lib/localSaved';
import { createPortal } from 'react-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtArea, fmtDate, landUseName, locale, quoted, useT } from '../i18n';
import { api, type Listing, type Parcel } from '../lib/api';
import { isLand, isUnit, kindOf, landStyle, landTypeFor, LAND_TYPES, REALTY_TYPES, UNIT_TYPES, type LandType } from '../lib/land';
import { completeness } from '../lib/complete';
import { fromDraft, propertyLine, type PropertyDraft } from '../lib/property';
import { dealKey, MIN_PRICE, priceOf, type Deal } from '../lib/deal';
import { useSession } from '../lib/session';
import { Icon } from '../components/Icon';
import { BackButton } from '../components/BackBar';
import { DealToggle } from '../components/DealFields';
import { PropertyFields } from '../components/PropertyFields';
import { AerialCompare } from '../components/AerialCompare';
import { ComparablePrices } from '../components/ComparablePrices';
import { Neighbours } from '../components/Neighbours';
import { ContactSeller, LandPanel } from '../components/LandPanel';
import { PlanMap, SimilarShapes, Surroundings, TerrainSun, ThreeD, FieldMeasure } from '../components/ParcelInsights';

export const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export function useFavorite(parcelId: number) {
  const { me } = useSession();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!me) { setSaved(localSaved().includes(parcelId)); return; }
    api<{ id: number }[]>('/api/favorites').then((f) => setSaved(f.some((x) => x.id === parcelId))).catch(() => {});
  }, [me, parcelId]);
  const toggle = async () => {
    if (!me) { setSaved(toggleLocal(parcelId)); return; }
    await api(`/api/favorites/${parcelId}`, { method: saved ? 'DELETE' : 'PUT' });
    setSaved(!saved);
  };
  return { saved, toggle, setSaved };
}

/** Kamo vodi "Natrag" na kartici (popis u zgradi, rezultati pretrage, prethodni zaslon). */
export interface Back { label?: string; onClick: () => void }

/** Ploha u boji zemlje s nepravilnim gornjim rubom, kao međa. */
function Sheet({ type, label, onClose, extra, back, children }: { type?: LandType; label: string; onClose: () => void; extra?: ReactNode; back?: Back; children: ReactNode }) {
  const t = useT();
  return (
    <section className="sheet" style={landStyle(type)} aria-label={label}>
      <svg className="sheet-edge" viewBox="0 0 390 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0 45V22L118 6l146 20L390 2v43Z" fill="var(--c)" /></svg>
      <div className="sheet-in">
        <div className="sheet-tools">{extra}<button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
        {back && <BackButton onClick={back.onClick} label={back.label} />}
        {children}
      </div>
    </section>
  );
}

/** Kratke oznake oglasa: potpuni podaci i moguća zamjena. */
export function Marks({ full, exchange }: { full: boolean; exchange: boolean }) {
  const t = useT();
  if (!full && !exchange) return null;
  return (
    <p className="marks">
      {full && <span><Icon name="full" size={18} />{t('full.title')}</span>}
      {exchange && <span><Icon name="swap" size={18} />{t('exchange.possible')}</span>}
    </p>
  );
}

function FollowButton({ parcelId }: { parcelId: number }) {
  const t = useT();
  const { saved, toggle } = useFavorite(parcelId);
  const label = saved ? t('parcel.following') : t('parcel.follow');
  return <button className={'ib' + (saved ? ' on' : '')} aria-label={label} title={label} aria-pressed={saved} onClick={toggle}><Icon name="bookmark" /></button>;
}

type Tool = 'aerial' | 'time' | 'neighbours' | 'terrain' | 'nearby' | 'plan' | 'similar' | 'threeD' | 'field';
/** Alati čestice (prema Ivanovoj Zemljici): plan i snimka, kroz vrijeme, odabir susjednih. */
function ParcelTools({ parcel: p, onOpen }: { parcel: Parcel; onOpen?: (id: number) => void }) {
  const t = useT();
  const nav = useNavigate();
  const [tool, setTool] = useState<Tool | null>(null);
  if (p.offline) return null;
  const geometry = p.listing?.geometry ?? p.geometry;
  const title = `${t('parcel.no', { broj: p.listing?.parcels.map((x) => x.broj).join(', ') ?? p.broj })}, ${t('parcel.ko', { ko: titleCase(p.ko_name) })}`;
  return (
    <>
      <div className="chips" role="group" aria-label={t('tools.title')}>
        <button onClick={() => setTool('aerial')}><Icon name="aerial" size={18} />{t('tools.aerial')}</button>
        <button onClick={() => setTool('time')}><Icon name="time" size={18} />{t('tools.time')}</button>
        <button onClick={() => setTool('neighbours')}><Icon name="neighbours" size={18} />{t('tools.neighbours')}</button>
        <button onClick={() => setTool('terrain')}><Icon name="sun" size={18} />{t('tools.terrain')}</button>
        <button onClick={() => setTool('nearby')}><Icon name="gps" size={18} />{t('tools.nearby')}</button>
        <button onClick={() => setTool('plan')}><Icon name="layers" size={18} />{t('tools.plan')}</button>
        {!(p.listing && isUnit(p.listing.land_type)) && <button onClick={() => nav(`/alati/gradnja?m2=${Math.round(p.listing?.parcels.reduce((s, x) => s + x.area_m2, 0) ?? p.area_m2)}`)}><Icon name="house" size={18} />{t('calc.build')}</button>}
        <button onClick={() => setTool('similar')}><Icon name="area" size={18} />{t('tools.similar')}</button>
        <button onClick={() => setTool('field')}><Icon name="radius" size={18} />{t('tools.field')}</button>
        <button onClick={() => setTool('threeD')}><Icon name="layers" size={18} />{t('tools.threeD')}</button>
      </div>
      {(tool === 'aerial' || tool === 'time') && createPortal(<AerialCompare geometry={geometry as any} title={title} mode={tool} onClose={() => setTool(null)} />, document.body)}
      {tool === 'neighbours' && createPortal(<Neighbours parcel={p} onClose={() => setTool(null)} />, document.body)}
      {tool === 'terrain' && createPortal(<TerrainSun parcel={p} onClose={() => setTool(null)} />, document.body)}
      {tool === 'nearby' && createPortal(<Surroundings parcel={p} onClose={() => setTool(null)} />, document.body)}
      {tool === 'plan' && createPortal(<PlanMap parcel={p} geometry={geometry as any} onClose={() => setTool(null)} />, document.body)}
      {tool === 'field' && createPortal(<FieldMeasure parcel={p} geometry={geometry as any} onClose={() => setTool(null)} />, document.body)}
      {tool === 'threeD' && createPortal(<ThreeD parcel={p} geometry={geometry as any} onClose={() => setTool(null)} />, document.body)}
      {tool === 'similar' && createPortal(<SimilarShapes parcel={p} onClose={() => setTool(null)} onOpen={(id) => { setTool(null); onOpen?.(id); }} />, document.body)}
    </>
  );
}

/** Dodirnuta čestica: na prodaju (u boji zemlje) ili ne (bijelo). */
export function ParcelSheet({ parcel: p, back, onClose, onOpen, onSell, onChange }: {
  parcel: Parcel; back?: Back; onClose: () => void; onOpen: (step: 'view' | 'walk' | 'write') => void; onSell: () => void; onChange: (p: Parcel) => void;
}) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const [busy, setBusy] = useState(false);
  const [land, setLand] = useState(false);
  const [contact, setContact] = useState<{ id: string; name: string; exchange: boolean } | null>(null);
  const l = p.listing;
  // stan otvoren s popisa u zgradi vraća na taj popis, a inače tamo odakle je kartica otvorena
  const [viaList, setViaList] = useState(false);
  const pick = (oglas: string) => { setViaList(true); api<Parcel>(`/api/parcels/${p.id}?oglas=${oglas}`).then(onChange).catch(() => {}); };
  const openOther = (id: number) => { api<Parcel>(`/api/parcels/${id}`).then(onChange).catch(() => {}); };

  const several = p.listings ?? [];
  if (!l && several.length > 1) {
    return (
      <Sheet label={t('units.title')} onClose={onClose} back={back} extra={<FollowButton parcelId={p.id} />}>
        <h1>{t('units.title')}</h1>
        <p className="line">{t('units.line', { n: several.length, broj: p.broj, ko: titleCase(p.ko_name) })}</p>
        <div className="bands unit-list">
          {several.map((x) => (
            <button key={x.id} className="band" style={landStyle(x.land_type)} onClick={() => pick(x.id)}>
              <span className="grow"><b>{t(`land.${x.land_type}`)}, {t(dealKey(x, 'deal.sale', 'deal.rent', 'deal.lease'))}</b>{propertyLine(x.property, t) || x.title}</span>
              <b>{priceOf(x.price_eur, x, t)}</b>
            </button>
          ))}
        </div>
        <button className="btn alt btn-block" onClick={onSell}>{t('units.sell')}</button>
        <ParcelTools parcel={p} onOpen={openOther} />
      </Sheet>
    );
  }

  if (l) {
    const unit = isUnit(l.land_type);
    const toAll = several.length > 1 ? { label: t('units.back', { n: several.length }), onClick: () => onChange({ ...p, listing: null }) } : undefined;
    const first = l.owner_name.split(' ')[0];
    const area = l.parcels.reduce((s, x) => s + x.area_m2, 0);
    const was = l.price_history.length > 1 && l.price_history[0].price_eur > l.price_eur ? l.price_history[0].price_eur : null;
    return (
      <Sheet type={l.land_type} label={l.title} onClose={onClose} back={viaList || !back ? toAll : back} extra={<FollowButton parcelId={p.id} />}>
        <div className="price">{priceOf(l.price_eur, l, t)}</div>
        <p className="line">{t(dealKey(l, 'parcel.line', 'parcel.lineRent', 'parcel.lineLease'), { land: t(`land.${l.land_type}`), area: (isLand(l.land_type) ? '' : propertyLine(l.property, t)) || (unit ? '' : fmtArea(area)), name: first }).replace(', ,', ',')}{was && <>, <s>{t('parcel.priceWas', { price: priceOf(was, l, t) })}</s></>}</p>
        <p className="say">{l.owner_quote ? quoted(l.owner_quote) : l.title}</p>
        <Marks full={completeness(l).full} exchange={l.exchange} />
        <div className="row pair">
          {unit ? <button className="btn" onClick={() => onOpen('write')}>{t('inquiry.quick')}</button> : <button className="btn" onClick={() => onOpen('walk')}>{t('walk.title')}</button>}
          <button className="btn alt" onClick={() => onOpen('view')}>{t('parcel.full')}</button>
        </div>
        {toAll && !viaList && back && <button className="link" onClick={toAll.onClick}>{toAll.label}</button>}
        {unit && <button className="link" onClick={onSell}>{t('units.sell')}</button>}
        <ParcelTools parcel={p} onOpen={openOther} />
      </Sheet>
    );
  }

  const interest = async () => {
    if (!me) { nav('/profil?next=/'); return; }
    setBusy(true);
    try { onChange(await api<Parcel>(`/api/parcels/${p.id}/interest`, { method: p.i_am_interested ? 'DELETE' : 'PUT' })); } finally { setBusy(false); }
  };
  const facts = [p.land_use[0] && landUseName(p.land_use[0].name), p.buildings[0] && landUseName(p.buildings[0]), t('parcel.ko', { ko: titleCase(p.ko_name) })].filter(Boolean).join(', ');
  const sellers = p.open_to_sell ?? [];
  const reload = async () => { try { onChange(await api<Parcel>(`/api/parcels/${p.id}`)); } catch { /* ostaje staro */ } };
  return (
    <Sheet label={t('parcel.lineOwn', { broj: p.broj, area: fmtArea(p.area_m2) })} onClose={onClose} back={back} extra={!p.offline && <FollowButton parcelId={p.id} />}>
      <h1>{sellers.length ? t('land.openTitle') : t('map.notForSale')}</h1>
      <p className="line">{t('parcel.lineOwn', { broj: p.broj, area: fmtArea(p.area_m2) })}<br />{facts}</p>
      {p.offline ? <p className="hint">{t('parcel.offline')}</p> : p.public_asset && p.public_asset.status !== 'unverified' ? (
        <>
          <div className="chat-note public-note"><b><Icon name="shield" size={18} />{t('public.title')}</b>
            {t(p.public_asset.status === 'public' ? 'public.operator' : p.public_asset.partial ? 'public.recordPartial' : 'public.record')}
            {p.public_asset.as_of && <small>{t('public.asOf', { date: fmtDate(p.public_asset.as_of) })}</small>}
          </div>
          <ParcelTools parcel={p} onOpen={openOther} />
        </>
      ) : (
        <>
          {sellers.map((x) => (
            <div key={x.id} className="row between seller">
              <span>{t('land.openBy', { name: x.name })}{x.exchange && <small>{t('land.exchangeToo')}</small>}</span>
              <button className="btn" onClick={() => setContact(x)}>{t('parcel.contact', { name: x.name.split(' ')[0] })}</button>
            </div>
          ))}
          <div className="row pair">
            <button className="btn" onClick={onSell}>{t('parcel.ownerCta')}</button>
            <button className="btn alt" onClick={interest} disabled={busy} aria-pressed={p.i_am_interested}>{p.i_am_interested ? t('parcel.interested') : t('parcel.interest')}</button>
          </div>
          <p className="hint">{p.interest_count > 0 && <b>{t('parcel.interestCount', { n: p.interest_count })}. </b>}{t('parcel.interestHint')}</p>
          <button className="link" onClick={() => (me ? setLand(true) : nav('/profil?next=/'))}>{p.my_land ? t('land.mine', { mode: t(`land.mode.${p.my_land.mode}`).toLowerCase() }) : t('land.noListing')}</button>
          <ComparablePrices parcelId={p.id} compact />
          <ParcelTools parcel={p} onOpen={openOther} />
        </>
      )}
      <a className="hint" href="https://oss.uredjenazemlja.hr/" target="_blank" rel="noreferrer">{t('parcel.official')}</a>
      {land && createPortal(<LandPanel parcel={p} onClose={() => setLand(false)} onChange={reload} />, document.body)}
      {contact && createPortal(<ContactSeller seller={contact} parcel={p} onClose={() => setContact(null)} />, document.body)}
    </Sheet>
  );
}

/** Pločice za odabir vrste zemljišta ili nekretnine. `unitsOnly`: na čestici se već prodaju dijelovi zgrade. */
export function LandPicker({ value, onPick, unitsOnly = false }: { value?: LandType | null; onPick: (l: LandType) => void; unitsOnly?: boolean }) {
  const t = useT();
  const grid = (label: string, types: LandType[]) => (
    <div className="pick-group">
      <h3>{label}</h3>
      <div className="swatches" role="group" aria-label={label}>
        {types.map((k) => <button type="button" key={k} style={landStyle(k)} aria-pressed={value === k} onClick={() => onPick(k)}>{t(`land.${k}`)}</button>)}
      </div>
    </div>
  );
  return <div className="picker">{!unitsOnly && grid(t('land.group.land'), LAND_TYPES)}{grid(t('land.group.realty'), unitsOnly ? UNIT_TYPES : REALTY_TYPES)}</div>;
}

/** Prodajem: oboji svoju česticu, upiši cijenu i nastavi na provjeru vlasništva. */
export function PaintSheet({ parcel: p, type, deal, onDeal, back, onPaint, onClose }: { parcel: Parcel; type: LandType | null; deal: Deal; onDeal: (d: Deal) => void; back?: Back; onPaint: (l: LandType | null) => void; onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const [price, setPrice] = useState('');
  const [quote, setQuote] = useState('');
  const [prop, setProp] = useState<PropertyDraft>({});
  const [unit, setUnit] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unitsOnly = !!p.listings?.some((x) => x.deal === deal);
  const line = t('parcel.lineOwn', { broj: p.broj, area: fmtArea(p.area_m2) });

  if (!type) {
    return (
      <Sheet label={line} onClose={onClose} back={back}>
        <h1>{t('map.whichLand')}</h1>
        <DealToggle mode="offer" value={deal} onChange={onDeal} />
        <p className="line">{line}{unitsOnly && <><br />{t('units.only')}</>}</p>
        <LandPicker onPick={onPaint} unitsOnly={unitsOnly} />
      </Sheet>
    );
  }
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const property = fromDraft(prop, type);
    try {
      const l = await api<Listing>('/api/listings', { body: {
        kind: kindOf(type), landType: type, title: [t(`land.${type}`), property.living_m2 ? fmtArea(property.living_m2) : !isUnit(type) && fmtArea(p.area_m2)].filter(Boolean).join(', '),
        property, unitLabel: isUnit(type) ? unit.trim() : undefined,
        deal, priceEur: Number(price), ownerQuote: quote.trim() || undefined, parcelIds: [p.id],
      } });
      nav(`/prodajem/${l.id}`);
    } catch (err: any) { setError(err.message); setBusy(false); }
  };
  return (
    <Sheet type={type} label={line} onClose={onClose} back={{ label: t('back.type'), onClick: () => onPaint(null) }}>
      <h1>{t('map.howMuch')}</h1>
      <p className="line">{t(`land.${type}`)}, {t(dealKey({ deal, land_type: type }, 'deal.sale', 'deal.rent', 'deal.lease'))}, {line.charAt(0).toLowerCase() + line.slice(1)}</p>
      <form className="paint-form" onSubmit={create}>
        <PropertyFields type={type} value={prop} onChange={setProp} unitLabel={unit} onUnitLabel={setUnit} only={['living_m2', 'rooms', 'floor', 'use', 'spot']} />
        <div className="field"><label htmlFor="pp">{t(dealKey({ deal, land_type: type }, 'map.priceLabel', 'rent.priceMonth', 'rent.priceYear'))}</label>
          <input id="pp" required inputMode="numeric" autoComplete="off" value={price && Number(price).toLocaleString(locale())} onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 9))} /></div>
        <div className="field"><label htmlFor="pq">{t('map.quoteLabel')}</label>
          <input id="pq" maxLength={200} value={quote} placeholder={t('sell.quotePh')} onChange={(e) => setQuote(e.target.value)} /></div>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="btn btn-block" disabled={busy || Number(price) < MIN_PRICE[deal]}>{t('map.create')}</button>
      </form>
    </Sheet>
  );
}

/** Prijedlog vrste iz katastra (za obrazac s brojem čestice). */
export const suggestLand = (p: Parcel): LandType => landTypeFor(p.buildings.includes('KUĆA') ? 'kuca' : 'zemljiste', p.land_use[0]?.name);

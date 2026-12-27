import { localSaved, toggleLocal } from '../lib/localSaved';
import { createPortal } from 'react-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, useT } from '../i18n';
import { api, type Listing, type Parcel } from '../lib/api';
import { landStyle, landTypeFor, LAND_TYPES, type LandType } from '../lib/land';
import { useSession } from '../lib/session';
import { Icon } from '../components/Icon';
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

/** Ploha u boji zemlje s nepravilnim gornjim rubom, kao međa. */
function Sheet({ type, label, onClose, extra, children }: { type?: LandType; label: string; onClose: () => void; extra?: ReactNode; children: ReactNode }) {
  const t = useT();
  return (
    <section className="sheet" style={landStyle(type)} aria-label={label}>
      <svg className="sheet-edge" viewBox="0 0 390 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0 45V22L118 6l146 20L390 2v43Z" fill="var(--c)" /></svg>
      <div className="sheet-in">
        <div className="sheet-tools">{extra}<button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
        {children}
      </div>
    </section>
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
  const [tool, setTool] = useState<Tool | null>(null);
  if (p.offline) return null;
  const geometry = p.listing?.geometry ?? p.geometry;
  const title = `k.č. ${p.listing?.parcels.map((x) => x.broj).join(', ') ?? p.broj}, K.O. ${titleCase(p.ko_name)}`;
  return (
    <>
      <div className="chips" role="group" aria-label={t('tools.title')}>
        <button onClick={() => setTool('aerial')}><Icon name="aerial" size={18} />{t('tools.aerial')}</button>
        <button onClick={() => setTool('time')}><Icon name="time" size={18} />{t('tools.time')}</button>
        <button onClick={() => setTool('neighbours')}><Icon name="neighbours" size={18} />{t('tools.neighbours')}</button>
        <button onClick={() => setTool('terrain')}><Icon name="sun" size={18} />{t('tools.terrain')}</button>
        <button onClick={() => setTool('nearby')}><Icon name="gps" size={18} />{t('tools.nearby')}</button>
        <button onClick={() => setTool('plan')}><Icon name="layers" size={18} />{t('tools.plan')}</button>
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
export function ParcelSheet({ parcel: p, onClose, onOpen, onSell, onChange }: {
  parcel: Parcel; onClose: () => void; onOpen: (step: 'view' | 'walk') => void; onSell: () => void; onChange: (p: Parcel) => void;
}) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const [busy, setBusy] = useState(false);
  const [land, setLand] = useState(false);
  const [contact, setContact] = useState<{ id: string; name: string; exchange: boolean } | null>(null);
  const l = p.listing;
  const openOther = (id: number) => { api<Parcel>(`/api/parcels/${id}`).then(onChange).catch(() => {}); };

  if (l) {
    const first = l.owner_name.split(' ')[0];
    const area = l.parcels.reduce((s, x) => s + x.area_m2, 0);
    const was = l.price_history.length > 1 && l.price_history[0].price_eur > l.price_eur ? l.price_history[0].price_eur : null;
    return (
      <Sheet type={l.land_type} label={l.title} onClose={onClose} extra={<FollowButton parcelId={p.id} />}>
        <div className="price">{fmtEur(l.price_eur)}</div>
        <p className="line">{t('parcel.line', { land: t(`land.${l.land_type}`), area: fmtArea(area), name: first })}{was && <>, <s>{t('parcel.priceWas', { price: fmtEur(was) })}</s></>}</p>
        <p className="say">{l.owner_quote ? `„${l.owner_quote}”` : l.title}</p>
        <div className="row pair">
          <button className="btn" onClick={() => onOpen('walk')}>{t('walk.title')}</button>
          <button className="btn alt" onClick={() => onOpen('view')}>{t('parcel.full')}</button>
        </div>
        <ParcelTools parcel={p} onOpen={openOther} />
      </Sheet>
    );
  }

  const interest = async () => {
    if (!me) { nav('/profil?next=/'); return; }
    setBusy(true);
    try { onChange(await api<Parcel>(`/api/parcels/${p.id}/interest`, { method: p.i_am_interested ? 'DELETE' : 'PUT' })); } finally { setBusy(false); }
  };
  const facts = [p.land_use[0] && titleCase(p.land_use[0].name), p.buildings[0] && titleCase(p.buildings[0]), `K.O. ${titleCase(p.ko_name)}`].filter(Boolean).join(', ');
  const sellers = p.open_to_sell ?? [];
  const reload = async () => { try { onChange(await api<Parcel>(`/api/parcels/${p.id}`)); } catch { /* ostaje staro */ } };
  return (
    <Sheet label={t('parcel.lineOwn', { broj: p.broj, area: fmtArea(p.area_m2) })} onClose={onClose} extra={!p.offline && <FollowButton parcelId={p.id} />}>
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

/** Pločice za odabir vrste zemlje. */
export function LandPicker({ value, onPick }: { value?: LandType | null; onPick: (l: LandType) => void }) {
  const t = useT();
  return (
    <div className="swatches" role="group" aria-label={t('land.pick')}>
      {LAND_TYPES.map((k) => <button type="button" key={k} style={landStyle(k)} aria-pressed={value === k} onClick={() => onPick(k)}>{t(`land.${k}`)}</button>)}
    </div>
  );
}

/** Prodajem: oboji svoju česticu, upiši cijenu i nastavi na provjeru vlasništva. */
export function PaintSheet({ parcel: p, type, onPaint, onClose }: { parcel: Parcel; type: LandType | null; onPaint: (l: LandType | null) => void; onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const [price, setPrice] = useState('');
  const [quote, setQuote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const line = t('parcel.lineOwn', { broj: p.broj, area: fmtArea(p.area_m2) });

  if (!type) {
    return (
      <Sheet label={line} onClose={onClose}>
        <h1>{t('map.whichLand')}</h1>
        <p className="line">{line}</p>
        <LandPicker onPick={onPaint} />
      </Sheet>
    );
  }
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const l = await api<Listing>('/api/listings', { body: {
        kind: type === 'kuca' ? 'kuca' : 'zemljiste', landType: type, title: `${t(`land.${type}`)}, ${fmtArea(p.area_m2)}`,
        priceEur: Number(price), ownerQuote: quote.trim() || undefined, parcelIds: [p.id],
      } });
      nav(`/prodajem/${l.id}`);
    } catch (err: any) { setError(err.message); setBusy(false); }
  };
  return (
    <Sheet type={type} label={line} onClose={() => onPaint(null)}>
      <h1>{t('map.howMuch')}</h1>
      <p className="line">{t(`land.${type}`)}, {line.charAt(0).toLowerCase() + line.slice(1)}</p>
      <form className="paint-form" onSubmit={create}>
        <div className="field"><label htmlFor="pp">{t('map.priceLabel')}</label>
          <input id="pp" required inputMode="numeric" autoComplete="off" value={price && Number(price).toLocaleString('hr-HR')} onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 9))} /></div>
        <div className="field"><label htmlFor="pq">{t('map.quoteLabel')}</label>
          <input id="pq" maxLength={200} value={quote} placeholder={t('sell.quotePh')} onChange={(e) => setQuote(e.target.value)} /></div>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="btn btn-block" disabled={busy || Number(price) < 100}>{t('map.create')}</button>
      </form>
    </Sheet>
  );
}

/** Prijedlog vrste iz katastra (za obrazac s brojem čestice). */
export const suggestLand = (p: Parcel): LandType => landTypeFor(p.buildings.includes('KUĆA') ? 'kuca' : 'zemljiste', p.land_use[0]?.name);

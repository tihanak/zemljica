import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, isEnglish, useT } from '../i18n';
import { isLand, isUnit, kindOf, landStyle, noteFor, pathOf, plan, box, r1, ringsPath, sidesOf, type LandType } from '../lib/land';
import { brand } from '../brand';
import { dealKey, fromRentDraft, isRent, MIN_PRICE, priceOf, rentDraft, type Deal, type RentDraft } from '../lib/deal';
import { useSession } from '../lib/session';
import { LandPicker, suggestLand, titleCase } from './ParcelSheet';
import type { Section } from '../lib/complete';
import { useConfig } from '../lib/config';
import { api, photoUrl, type Ko, type Listing, type Parcel } from '../lib/api';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { ParcelFinder } from './SearchOverlay';
import { ParcelShape } from '../components/ParcelShape';
import { NotesEditor } from '../components/NotesEditor';
import type { DayNotes, StoryItem } from '../lib/api';
import { Icon } from '../components/Icon';
import { DealToggle, RentFields } from '../components/DealFields';
import { CompletenessCard } from '../components/Completeness';
import { ExchangeCard, ExchangeFields, exchangeDraft, fromExchange } from '../components/ExchangeFields';
import { PropertyFields } from '../components/PropertyFields';
import { fieldsOf, fromDraft, needsEnergy, toDraft, type PropertyDraft } from '../lib/property';
import type { MessageKey } from '../i18n/hr';


const statusText = (l: Listing, t: ReturnType<typeof useT>) => t(l.status === 'sold' && isRent(l) ? 'listing.status.rented' : (`listing.status.${l.status}` as MessageKey));
function StatusTag({ l }: { l: Listing }) {
  const t = useT();
  return <span className="tag">{statusText(l, t)}</span>;
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="page"><TopBar /><RequireLogin><div className="page-inner">{children}</div></RequireLogin></div>;
}

/** Dio ekrana oglasa na koji vodi popis „Potpuni podaci". */
const Part = ({ id, children }: { id: Section; children: React.ReactNode }) => <div id={id} className="part" tabIndex={-1}>{children}</div>;

export function SellScreen() {
  const t = useT();
  const { me } = useSession();
  const [items, setItems] = useState<Listing[] | null>(null);
  useEffect(() => { if (me) api<Listing[]>('/api/listings/mine').then(setItems).catch(() => setItems([])); else setItems(null); }, [me]);
  return (
    <div className="page">
      <TopBar />
      <div className="page-inner">
        <h1 className="page-title">{t('sell.title')}</h1>
        <p>{t('sell.intro')}</p>
        <Link to="/?prodajem=1&nova=1" className="btn btn-block">{t('sell.onMap')}</Link>
        <Link to="/prodajem/novi" className="btn alt btn-block">{t('sell.byNumber')}</Link>
        <Link to="/alati" className="link">{t('guides.title')}</Link>
        {me && <h2>{t('sell.mine')}</h2>}
        {items?.length === 0 && <p className="muted">{t('sell.none')}</p>}
      </div>
      <div className="bands">
        {items?.map((l) => (
          <Link key={l.id} to={`/prodajem/${l.id}`} className="band" style={landStyle(l.land_type)}>
            <span className="grow"><b>{l.title}</b>{statusText(l, t)}, {(l.is_live ? t('listing.live') : t('listing.notLive')).toLowerCase()}</span>
            <b>{priceOf(l.price_eur, l, t)}</b>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function NewListingScreen() {
  const t = useT();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [kos, setKos] = useState<Ko[]>([]);
  const [parcels, setParcels] = useState<{ id: number; broj: string; area_m2: number; ko_name: string }[]>([]);
  const [land, setLand] = useState<LandType | null>(null);
  const [prop, setProp] = useState<PropertyDraft>({});
  const [unit, setUnit] = useState('');
  const [title, setTitle] = useState('');
  const [quote, setQuote] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [deal, setDeal] = useState<Deal>(params.get('ponuda') === 'najam' ? 'najam' : 'prodaja');
  const [rent, setRent] = useState<RentDraft>(() => rentDraft());
  const [swap, setSwap] = useState(() => exchangeDraft());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<Ko[]>('/api/ko').then(setKos).catch(() => {}); }, []);
  useEffect(() => {
    const id = params.get('cestica');
    if (id) api<Parcel>(`/api/parcels/${id}`).then((p) => { setParcels([{ id: p.id, broj: p.broj, area_m2: p.area_m2, ko_name: p.ko_name }]); setLand((x) => x ?? suggestLand(p)); }).catch(() => {});
  }, [params]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const l = await api<Listing>('/api/listings', { body: { kind: land ? kindOf(land) : 'zemljiste', landType: land ?? undefined, property: land ? fromDraft(prop, land) : undefined, unitLabel: land && isUnit(land) ? unit.trim() : undefined, title, description, deal, rent: deal === 'najam' && land ? fromRentDraft(rent, land) : undefined, ...fromExchange(swap, deal), priceEur: Number(price.replace(/\D/g, '')), ownerQuote: quote || undefined, parcelIds: parcels.map((p) => p.id) } });
      nav(`/prodajem/${l.id}`, { replace: true });
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <Page>
      <h1 className="page-title">{t('sell.new')}</h1>
      <section className="card">
        <h3>{t('sell.step1')}</h3>
        <span className="hint">{t('sell.pickHint')}</span>
        {parcels.map((p) => (
          <div key={p.id} className="row between picked" style={landStyle(land)}>
            <span><b>{t('parcel.no', { broj: p.broj })}</b>{titleCase(p.ko_name)}, {fmtArea(p.area_m2)}</span>
            <button className="link" onClick={() => setParcels(parcels.filter((x) => x.id !== p.id))}>{t('sell.remove')}</button>
          </div>
        ))}
        {kos.length > 0 && (
          <ParcelFinder kos={kos} actionLabel={t('sell.add')} onPick={(h) => {
            if (parcels.some((p) => p.id === h.id)) return;
            setParcels([...parcels, h]);
            if (!land) api<Parcel>(`/api/parcels/${h.id}`).then((p) => setLand((x) => x ?? suggestLand(p))).catch(() => {});
          }} />
        )}
      </section>

      <form className="card" onSubmit={create}>
        <h3>{t('sell.step2')}</h3>
        <DealToggle mode="offer" value={deal} onChange={setDeal} />
        <span className="label">{t('map.whichLand')}</span>
        <LandPicker value={land} onPick={setLand} />
        {land && <PropertyFields type={land} value={prop} onChange={setProp} unitLabel={unit} onUnitLabel={setUnit} />}
        <div className="field">
          <label htmlFor="quote">{t('sell.quote')}</label>
          <textarea id="quote" className="quote-input" maxLength={200} placeholder={t('sell.quotePh')} value={quote} onChange={(e) => setQuote(e.target.value)} />
          <span className="hint">{t('sell.quoteHint')}</span>
        </div>
        <div className="field"><label htmlFor="title">{t('sell.titleLabel')}</label><input id="title" required minLength={3} maxLength={120} placeholder={t('sell.titlePh')} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="field"><label htmlFor="desc">{t('sell.desc')}</label><textarea id="desc" maxLength={4000} placeholder={t('sell.descPh')} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="field"><label htmlFor="price">{t(dealKey({ deal, land_type: land }, 'sell.price', 'rent.priceMonth', 'rent.priceYear'))}</label><input id="price" required inputMode="numeric" placeholder={deal === 'najam' ? '500' : '25000'} value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        {deal === 'najam' && land && <RentFields type={land} value={rent} onChange={setRent} />}
        {deal === 'prodaja' && <ExchangeFields value={swap} onChange={setSwap} />}
        {error && <div className="error">{error}</div>}
        <button className="btn btn-block" disabled={busy || parcels.length === 0 || !land}>{t('sell.create')}</button>
      </form>
    </Page>
  );
}

function DocUpload({ listing, docType, onDone }: { listing: Listing; docType: 'osobna' | 'zk_izvadak' | 'punomoc'; onDone: (l: Listing) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const have = listing.documents.filter((d) => d.doc_type === docType);
  const editable = ['draft', 'rejected'].includes(listing.status);
  const upload = async (f: File) => {
    const form = new FormData();
    form.append('doc_type', docType);
    form.append('file', f);
    try { onDone(await api<Listing>(`/api/listings/${listing.id}/documents`, { form })); setError(null); } catch (e: any) { setError(e.message); }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="row between">
        <span style={{ fontWeight: 700 }}>{t(`listing.doc.${docType}`)}</span>
        {have.length > 0 ? <span className="tag">✓ {t('listing.uploaded')}</span> : editable && (
          <>
            <input ref={input} type="file" accept="application/pdf,image/*" className="sr-only" id={`f-${docType}`} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <label htmlFor={`f-${docType}`} className="link">{t('listing.upload')}</label>
          </>
        )}
      </div>
      {have.map((d) => <span key={d.id} className="hint ellipsis">{d.file_name}</span>)}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

export function ListingScreen() {
  const t = useT();
  const { id } = useParams();
  const cfg = useConfig();
  const [l, setL] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Listing>(`/api/listings/${id}`).then(setL).catch((e) => setError(e.message)); }, [id]);
  const act = async (path: string, body?: unknown, method?: string) => {
    setError(null);
    try { setL(await api<Listing>(`/api/listings/${id}${path}`, { body: body ?? {}, method })); } catch (e: any) { setError(e.message); }
  };
  if (!l) return <Page>{error ? <div className="error">{error}</div> : <p>{t('common.loading')}</p>}</Page>;
  const hasDocs = l.documents.some((d) => d.doc_type === 'osobna') && l.documents.some((d) => d.doc_type === 'zk_izvadak');
  const missing = isUnit(l.land_type) && !l.property.living_m2 ? 'prop.needArea' : needsEnergy(l.land_type) && !l.property.energy ? 'prop.needEnergy' : null;

  return (
    <Page>
      <div className="listing-head" style={landStyle(l.land_type)}>
        <div className="row between"><Link to="/prodajem">← {t('sell.mine')}</Link><StatusTag l={l} /></div>
        <h1>{l.title}</h1>
        <div className="row between"><span className="price">{priceOf(l.price_eur, l, t)}</span><span>{l.is_live ? t('listing.live') : t('listing.notLive')}</span></div>
      </div>
      {l.interest_count > 0 && <span className="hint"><Icon name="hand" size={15} /> {t('listing.interest', { n: l.interest_count })}</span>}
      {l.status === 'approved' && <ActiveCard l={l} onConfirm={() => act('/confirm')} />}
      {['draft', 'rejected', 'approved', 'paused'].includes(l.status) && <PriceCard key={l.deal} l={l} onSave={(p, deal) => act('', { priceEur: p, deal }, 'PATCH')} />}
      {l.status !== 'sold' && <CompletenessCard listing={l} />}
      {isRent(l) && l.status !== 'sold' && <Part id="uredi-najam"><RentCard key={`rent-${isLand(l.land_type)}`} listing={l} onChange={setL} /></Part>}
      {!isRent(l) && l.status !== 'sold' && <ExchangeCard listing={l} onChange={setL} />}
      <div className="lines">
        {l.parcels.map((p) => (
          <Link key={p.id} to={`/?cestica=${p.id}${l.is_live ? `&oglas=${l.id}` : ''}`}><Icon name="map" /><span className="grow">{t('parcel.no', { broj: p.broj })}, {titleCase(p.ko_name)}</span><b>{fmtArea(p.area_m2)}</b></Link>
        ))}
      </div>
      {error && <div className="error">{error}</div>}

      {fieldsOf(l.land_type).length > 0 && <Part id="uredi-podatke"><PropertyCard key={l.land_type} listing={l} onChange={setL} /></Part>}

      <section className="card">
        <h3>{t('listing.verifyTitle')}</h3>
        {l.status === 'pending_review' && <span className="tag">{t('listing.pendingText')}</span>}
        {l.status === 'rejected' && <div className="error">{t('listing.rejectedText', { note: l.review_note ?? '' })}</div>}
        {l.verified_at ? (
          <span>✓ {fmtDate(l.verified_at)}</span>
        ) : (
          <>
            <span className="hint">{t('listing.verifyText')} <a href="https://gov.hr/hr/zemljisnoknjizni-izvadak/1308" target="_blank" rel="noreferrer">{t('listing.zkLink')} ↗</a></span>
            <DocUpload listing={l} docType="osobna" onDone={setL} />
            <DocUpload listing={l} docType="zk_izvadak" onDone={setL} />
            <DocUpload listing={l} docType="punomoc" onDone={setL} />
            {['draft', 'rejected'].includes(l.status) && (
              <>{missing && <span className="hint"><b>{t(missing)}</b></span>}
              <button className="btn btn-block" disabled={!hasDocs || !!missing} onClick={() => act('/submit')}>{t('listing.submit')}</button></>
            )}
          </>
        )}
      </section>

      <Part id="uredi-tekst"><TextCard listing={l} onChange={setL} /></Part>
      {!isUnit(l.land_type) && <Part id="uredi-strane"><SidesCard listing={l} onChange={setL} /></Part>}
      <Part id="uredi-pricu"><StoryCard listing={l} onChange={setL} /></Part>
      <TimelineCard listing={l} onChange={setL} />

      {cfg.subscriptionsEnabled ? (
        <section className="card">
          <h3>{t('listing.subTitle')}</h3>
          <span>{t('listing.subText', { price: cfg.subscriptionPriceEur })}</span>
          {l.paid_until && new Date(l.paid_until) > new Date() ? (
            <>
              <span className="tag">{t('listing.subActive', { date: fmtDate(l.paid_until) })}</span>
              <button className="btn alt" onClick={() => act('/unsubscribe')}>{t('listing.subCancel')}</button>
            </>
          ) : l.status !== 'sold' && (
            <>
              <button className="btn btn-block" onClick={() => act('/subscribe')}>{t('listing.subStart')} · {fmtEur(cfg.subscriptionPriceEur, 2)}</button>
              <span className="hint">{t('listing.subTest')}</span>
            </>
          )}
        </section>
      ) : (
        <section className="card quiet">
          <h3>{t('listing.freeTitle')}</h3>
          <span>{t('listing.freeText')}</span>
        </section>
      )}

      {['approved', 'paused'].includes(l.status) && (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {l.status === 'approved'
            ? <button className="btn alt" onClick={() => act('', { status: 'paused' }, 'PATCH')}>{t('listing.pause')}</button>
            : <button className="btn" onClick={() => act('', { status: 'approved' }, 'PATCH')}>{t('listing.resume')}</button>}
          <button className="btn alt" onClick={() => act('', { status: 'sold' }, 'PATCH')}>{t(isRent(l) ? 'listing.rented' : 'listing.sold')}</button>
        </div>
      )}
    </Page>
  );
}


/** Priča zemljice: vlasnikova rečenica, fotografije i bilješke nacrtane po čestici. */
function StoryCard({ listing: l, onChange }: { listing: Listing; onChange: (l: Listing) => void }) {
  const t = useT();
  const [quote, setQuote] = useState(l.owner_quote ?? '');
  const [saved, setSaved] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cfg = useConfig();

  const patch = async (body: object) => {
    setError(null);
    try { onChange(await api<Listing>(`/api/listings/${l.id}`, { method: 'PATCH', body })); return true; } catch (e: any) { setError(e.message); return false; }
  };
  const upload = async (files: FileList) => {
    setError(null);
    for (const f of Array.from(files)) {
      const form = new FormData();
      form.append('file', f);
      try { onChange(await api<Listing>(`/api/listings/${l.id}/photos`, { form })); } catch (e: any) { setError(e.message); break; }
    }
  };
  const remove = async (pid: string) => {
    try { onChange(await api<Listing>(`/api/listings/${l.id}/photos/${pid}`, { method: 'DELETE' })); } catch (e: any) { setError(e.message); }
  };

  return (
    <section className="card">
      <h3>{t('listing.storyTitle')}</h3>
      <div className="field">
        <label htmlFor="q">{t('sell.quote')}</label>
        <textarea id="q" className="quote-input" maxLength={200} placeholder={t('sell.quotePh')} value={quote} onChange={(e) => { setQuote(e.target.value); setSaved(false); }} />
        <div className="row between">
          <span className="hint">{t('sell.quoteHint')}</span>
          <button className="link" disabled={quote === (l.owner_quote ?? '')} onClick={async () => { if (await patch({ ownerQuote: quote })) setSaved(true); }}>
            {saved ? t('listing.saved') : t('listing.save')}
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="label">{t('listing.photo')}</span>
        <span className="hint">{t('listing.photoHint', { n: cfg.freePhotos })}</span>
        <div className="photo-grid">
          {l.photos.map((pid, n) => (
            <div key={pid} className="ph">
              <img src={photoUrl(l.id, pid, true)} alt="" />
              <button aria-label={t('listing.photoRemove')} onClick={() => remove(pid)}><Icon name="close" size={14} width={2.5} /></button>
              {n === 0 && <span className="first">{t('listing.photoCover')}</span>}
            </div>
          ))}
          {l.photos.length < cfg.freePhotos && (
            <>
              <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" id="photo" onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = ''; }} />
              <label htmlFor="photo" className="add"><Icon name="camera" size={22} />{t('listing.photoPick')}</label>
            </>
          )}
        </div>
      </div>
      <div className="sketch">
        <div className="shape"><ParcelShape geometry={l.geometry} type={l.land_type} notes={l.notes} /></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <b>{t('parcel.sketch')}</b>
          <span className="hint">{t('listing.drawHint')}</span>
        </div>
      </div>
      <button className="btn btn-block" onClick={() => setDrawing(true)}>
        <Icon name="pen" size={18} />{t('listing.draw')}{l.notes.length ? ` · ${t('listing.drawCount', { n: l.notes.length })}` : ''}
      </button>
      {error && <div className="error">{error}</div>}
      {drawing && (
        <NotesEditor geometry={l.geometry} type={l.land_type} initial={l.notes} onClose={() => setDrawing(false)}
          onSave={async (notes) => { if (await patch({ notes })) setDrawing(false); }} />
      )}
    </section>
  );
}

/** 2. Potvrda aktivnosti: oglas koji vlasnik ne potvrdi 30 dana skriva se s karte. */
function ActiveCard({ l, onConfirm }: { l: Listing; onConfirm: () => void }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const days = l.confirm_days || 30;
  const left = l.confirmed_at ? Math.max(0, days - Math.floor((Date.now() - Date.parse(l.confirmed_at)) / 86400000)) : 0;
  return (
    <section className={'card' + (left <= 7 ? ' warn' : ' quiet')}>
      <h3>{t(isRent(l) ? 'listing.activeTitleRent' : 'listing.activeTitle')}</h3>
      <span>{left === 0 ? t('listing.activeExpired', { n: days }) : t(isRent(l) ? 'listing.activeTextRent' : 'listing.activeText', { n: days })}</span>
      {done ? <b>{t('listing.activeDone', { n: days })}</b> : (
        <>
          {left > 0 && <b>{t('listing.activeLeft', { n: left })}</b>}
          <button className="btn btn-block" onClick={() => { onConfirm(); setDone(true); }}><Icon name="check" size={18} /> {t(isRent(l) ? 'listing.activeConfirmRent' : 'listing.activeConfirm')}</button>
        </>
      )}
    </section>
  );
}

/** 1. i 2. Cijena je obavezna; promjena ulazi u javnu povijest cijene, sniženje javlja pratiteljima. */
function PriceCard({ l, onSave }: { l: Listing; onSave: (p: number, deal: Deal) => void }) {
  const t = useT();
  const [v, setV] = useState(String(l.price_eur));
  // dok oglas nije objavljen, može se promijeniti i nudi li se prodaja ili najam; tada treba nova cijena
  const [deal, setDeal] = useState<Deal>(l.deal);
  const n = Number(v), min = MIN_PRICE[deal], offer = { deal, land_type: l.land_type };
  return (
    <section className="card">
      <h3>{t('listing.priceEdit')}</h3>
      {['draft', 'rejected'].includes(l.status) && <DealToggle mode="offer" value={deal} onChange={(d) => { setDeal(d); setV(d === l.deal ? String(l.price_eur) : ''); }} />}
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="price">{t(dealKey(offer, 'sell.price', 'rent.priceMonth', 'rent.priceYear'))}</label>
          <input id="price" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} />
        </div>
        <button className="btn" disabled={!(n >= min) || (n === l.price_eur && deal === l.deal)} onClick={() => onSave(n, deal)}>{t('listing.save')}</button>
      </div>
      <span className="hint">{n < min ? t('listing.priceMin', { n: min }) : t('listing.priceHint')}</span>
      {l.price_history.length > 1 && (
        <div className="price-hist">
          {l.price_history.map((h, i) => (
            <div key={i} className="row between"><span className="hint">{fmtDate(h.changed_at)}</span><span className={i === l.price_history.length - 1 ? '' : 'strike'}>{priceOf(h.price_eur, l, t)}</span></div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Uvjeti najma ili zakupa: polog, od kada je slobodno, najkraće trajanje. */
function RentCard({ listing: l, onChange }: { listing: Listing; onChange: (l: Listing) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<RentDraft>(() => rentDraft(l.rent, l.land_type));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try { onChange(await api<Listing>(`/api/listings/${l.id}`, { method: 'PATCH', body: { rent: fromRentDraft(draft, l.land_type) } })); setSaved(true); } catch (err: any) { setError(err.message); }
  };
  return (
    <form className="card" onSubmit={save}>
      <h3>{t(isLand(l.land_type) ? 'rent.titleLease' : 'rent.title')}</h3>
      <RentFields type={l.land_type} value={draft} onChange={(v) => { setSaved(false); setDraft(v); }} />
      {error && <div className="error">{error}</div>}
      <button className="btn btn-block">{saved ? t('listing.saved') : t('listing.save')}</button>
    </form>
  );
}

/** Zemljica 2: priča zemljice (godine) i dan na zemljici. */
function TimelineCard({ listing: l, onChange }: { listing: Listing; onChange: (l: Listing) => void }) {
  const t = useT();
  const [story, setStory] = useState<StoryItem[]>(l.story.length ? l.story : [{ year: '', text: '' }]);
  const [day, setDay] = useState<DayNotes>(l.day ?? { morning: '', noon: '', evening: '' });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, k: keyof StoryItem, val: string) => { setSaved(false); setStory((s) => s.map((x, j) => (j === i ? { ...x, [k]: val } : x))); };
  const save = async () => {
    setError(null);
    const clean = story.filter((x) => x.year.trim() && x.text.trim());
    const d = day.morning || day.noon || day.evening ? day : null;
    try { onChange(await api<Listing>(`/api/listings/${l.id}`, { method: 'PATCH', body: { story: clean, day: d } })); setSaved(true); } catch (e: any) { setError(e.message); }
  };
  return (
    <section className="card">
      <h3>{t('sell.storyTitle')}</h3>
      <span className="hint">{t('sell.storyHint')}</span>
      {story.map((x, i) => (
        <div key={i} className="row" style={{ alignItems: 'stretch' }}>
          <div className="field" style={{ width: 96, flex: 'none' }}>
            <label htmlFor={`sy${i}`} className="sr-only">{t('sell.storyYear')}</label>
            <input id={`sy${i}`} placeholder={isEnglish() ? '1978' : '1978.'} maxLength={12} value={x.year} onChange={(e) => set(i, 'year', e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor={`st${i}`} className="sr-only">{t('sell.storyText')}</label>
            <input id={`st${i}`} placeholder={t('sell.storyTextPh')} maxLength={140} value={x.text} onChange={(e) => set(i, 'text', e.target.value)} />
          </div>
        </div>
      ))}
      {story.length < 6 && <button className="btn alt" onClick={() => setStory((s) => [...s, { year: '', text: '' }])}><Icon name="plus" size={18} /> {t('sell.storyAdd')}</button>}
      <span className="label" style={{ marginTop: 6 }}>{t('sell.dayTitle')}</span>
      <span className="hint">{t('sell.dayHint')}</span>
      {(['morning', 'noon', 'evening'] as const).map((k) => (
        <div key={k} className="field">
          <label htmlFor={`d-${k}`}>{t(`map.${k}` as MessageKey)}</label>
          <input id={`d-${k}`} maxLength={60} placeholder={t(`sell.dayPh.${k}` as MessageKey)} value={day[k]} onChange={(e) => { setSaved(false); setDay({ ...day, [k]: e.target.value }); }} />
        </div>
      ))}
      {error && <div className="error">{error}</div>}
      <button className="btn btn-block" onClick={save}>{saved ? t('listing.saved') : t('listing.save')}</button>
    </section>
  );
}

/** Podaci o nekretnini: površina, sobe, kat, energetski razred. Oznaka stana se nakon provjere više ne mijenja. */
function PropertyCard({ listing: l, onChange }: { listing: Listing; onChange: (l: Listing) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<PropertyDraft>(() => toDraft(l.property));
  const [unit, setUnit] = useState(l.unit_label ?? '');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      onChange(await api<Listing>(`/api/listings/${l.id}`, { method: 'PATCH', body: { property: fromDraft(draft, l.land_type), unitLabel: isUnit(l.land_type) ? unit.trim() : undefined } }));
      setSaved(true);
    } catch (err: any) { setError(err.message); }
  };
  return (
    <form className="card" onSubmit={save}>
      <h3>{t('prop.title')}</h3>
      <PropertyFields type={l.land_type} value={draft} onChange={(v) => { setSaved(false); setDraft(v); }} unitLabel={unit} onUnitLabel={(v) => { setSaved(false); setUnit(v); }} />
      {error && <div className="error">{error}</div>}
      <button className="btn btn-block">{saved ? t('listing.saved') : t('listing.save')}</button>
    </form>
  );
}

/** Naslov, opis i vrsta zemlje (brza objava s karte naslov složi sama, pa ga vlasnik ovdje popravi). */
function TextCard({ listing: l, onChange }: { listing: Listing; onChange: (l: Listing) => void }) {
  const t = useT();
  const [title, setTitle] = useState(l.title);
  const [description, setDescription] = useState(l.description);
  const [land, setLand] = useState<LandType>(l.land_type);
  const [unit, setUnit] = useState(l.unit_label ?? '');
  const needLabel = isUnit(land) && !isUnit(l.land_type);
  const [error, setError] = useState<string | null>(null);
  const same = title === l.title && description === l.description && land === l.land_type;
  const save = async () => {
    setError(null);
    try { onChange(await api<Listing>(`/api/listings/${l.id}`, { method: 'PATCH', body: { title, description, landType: land, unitLabel: needLabel ? unit.trim() : undefined } })); } catch (e: any) { setError(e.message); }
  };
  return (
    <section className="card">
      <h3>{t('listing.textTitle')}</h3>
      <div className="field"><label htmlFor="lt">{t('sell.titleLabel')}</label><input id="lt" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="field"><label htmlFor="ld">{t('sell.desc')}</label><textarea id="ld" maxLength={4000} placeholder={t('sell.descPh')} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      <LandPicker value={land} onPick={setLand} />
      {needLabel && <div className="field"><label htmlFor="lu">{t('prop.unit')}</label><input id="lu" maxLength={60} placeholder={t('prop.unitPh')} value={unit} onChange={(e) => setUnit(e.target.value)} /><span className="hint">{t('prop.unitHint')}</span></div>}
      {error && <div className="error">{error}</div>}
      <button className="btn btn-block" disabled={same || title.trim().length < 3 || (needLabel && !unit.trim())} onClick={save}>{t('listing.save')}</button>
    </section>
  );
}

/** "Obiđi među": vlasnik opisuje svaku stranu, a skica pokazuje o kojoj je riječ. */
function SidesCard({ listing: l, onChange }: { listing: Listing; onChange: (l: Listing) => void }) {
  const t = useT();
  const { rings } = plan(l.geometry);
  const sides = rings.length ? sidesOf(rings[0]) : [];
  const [text, setText] = useState(() => sides.map((_, i) => noteFor(l.sides, sides, i)));
  const [at, setAt] = useState(0);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sides.length) return null;
  const [a, b, c, d] = box(rings[0]), m = Math.max(c - a, d - b), p = m * 0.06;
  const save = async () => {
    setError(null);
    try { onChange(await api<Listing>(`/api/listings/${l.id}`, { method: 'PATCH', body: { sides: sides.map((s, i) => ({ dir: s.dir, text: text[i].trim() })) } })); setSaved(true); } catch (e: any) { setError(e.message); }
  };
  return (
    <section className="card">
      <h3>{t('listing.sidesTitle')}</h3>
      <span className="hint">{t('listing.sidesHint')}</span>
      <svg className="sides-plan" viewBox={`${r1(a - p)} ${r1(b - p)} ${r1(c - a + 2 * p)} ${r1(d - b + 2 * p)}`} aria-hidden="true">
        <path d={ringsPath(rings)} fill={brand.land[l.land_type].color} fillRule="evenodd" />
        <path d={pathOf(sides[at].pts, false)} fill="none" stroke={brand.colors.ink} strokeWidth={m / 32} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {sides.map((s, i) => (
        <div key={i} className="field">
          <label htmlFor={`sd${i}`}>{t('walk.side', { dir: t(`dir.${s.dir}` as MessageKey), n: s.len })}</label>
          <input id={`sd${i}`} maxLength={200} placeholder={t(`listing.sidesPh.${i}` as MessageKey)} value={text[i]} onFocus={() => setAt(i)}
            onChange={(e) => { setSaved(false); setText(text.map((x, j) => (j === i ? e.target.value : x))); }} />
        </div>
      ))}
      {error && <div className="error">{error}</div>}
      <button className="btn btn-block" onClick={save}>{saved ? t('listing.saved') : t('listing.save')}</button>
    </section>
  );
}

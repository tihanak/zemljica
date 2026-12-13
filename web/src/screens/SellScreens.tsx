import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, useT } from '../i18n';
import { api, photoUrl, type AppConfig, type Ko, type Listing, type Parcel } from '../lib/api';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { ParcelFinder } from './SearchOverlay';
import { ParcelShape } from '../components/ParcelShape';
import { NotesEditor } from '../components/NotesEditor';
import { Icon } from '../components/Icon';
import type { MessageKey } from '../i18n/hr';

/** Postavke s poslužitelja (je li pretplata uključena). Zadano: osnovni oglas besplatan. */
function useConfig() {
  const [c, setC] = useState<AppConfig>({ subscriptionsEnabled: false, subscriptionPriceEur: 0, freePhotos: 10 });
  useEffect(() => { api<AppConfig>('/api/config').then(setC).catch(() => {}); }, []);
  return c;
}

function StatusTag({ l }: { l: Listing }) {
  const t = useT();
  const cls = l.status === 'approved' ? (l.is_live ? 'lime' : 'ink') : l.status === 'rejected' ? 'coral' : '';
  return <span className={'tag ' + cls}>{t(`listing.status.${l.status}` as MessageKey)}</span>;
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="page" style={{ padding: 0 }}><TopBar /><RequireLogin><div className="page-inner">{children}</div></RequireLogin></div>;
}

export function SellScreen() {
  const t = useT();
  const [items, setItems] = useState<Listing[] | null>(null);
  useEffect(() => { api<Listing[]>('/api/listings/mine').then(setItems).catch(() => setItems([])); }, []);
  return (
    <Page>
      <h1 className="page-title">{t('sell.title')}</h1>
      <p style={{ margin: 0, lineHeight: 1.45 }}>{t('sell.intro')}</p>
      <Link to="/prodajem/novi" className="btn btn-lime btn-block" style={{ minHeight: 56, fontSize: 16 }}>{t('sell.new')}</Link>
      <h2 style={{ margin: '10px 0 0', fontSize: 18 }}>{t('sell.mine')}</h2>
      {items?.length === 0 && <p className="muted">{t('sell.none')}</p>}
      <div className="list">
        {items?.map((l) => (
          <Link key={l.id} to={`/prodajem/${l.id}`} className="conv-item">
            <div className="row between"><strong className="ellipsis">{l.title}</strong><StatusTag l={l} /></div>
            <span className="muted" style={{ fontSize: 13 }}>
              <span className="mono">{fmtEur(l.price_eur)}</span> · k.č. <span className="mono">{l.parcels.map((p) => p.broj).join(', ')}</span>
              {' · '}{l.is_live ? t('listing.live') : t('listing.notLive')}
            </span>
          </Link>
        ))}
      </div>
    </Page>
  );
}

export function NewListingScreen() {
  const t = useT();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [kos, setKos] = useState<Ko[]>([]);
  const [parcels, setParcels] = useState<{ id: number; broj: string; area_m2: number; ko_name: string }[]>([]);
  const [kind, setKind] = useState<'zemljiste' | 'kuca'>('zemljiste');
  const [title, setTitle] = useState('');
  const [quote, setQuote] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<Ko[]>('/api/ko').then(setKos).catch(() => {}); }, []);
  useEffect(() => {
    const id = params.get('cestica');
    if (id) api<Parcel>(`/api/parcels/${id}`).then((p) => setParcels([{ id: p.id, broj: p.broj, area_m2: p.area_m2, ko_name: p.ko_name }])).catch(() => {});
  }, [params]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const l = await api<Listing>('/api/listings', { body: { kind, title, description, priceEur: Number(price.replace(/\D/g, '')), ownerQuote: quote || undefined, parcelIds: parcels.map((p) => p.id) } });
      nav(`/prodajem/${l.id}`, { replace: true });
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <Page>
      <h1 className="page-title">{t('sell.new').replace('+ ', '')}</h1>
      <section className="card">
        <h3>{t('sell.step1')}</h3>
        <span className="hint">{t('sell.pickHint')}</span>
        {parcels.map((p) => (
          <div key={p.id} className="row between" style={{ background: 'var(--peach)', borderRadius: 18, padding: '8px 8px 8px 14px' }}>
            <span><span className="mono" style={{ fontWeight: 600 }}>k.č. {p.broj}</span> · {p.ko_name} · <span className="mono">{fmtArea(p.area_m2)}</span></span>
            <button className="chip" onClick={() => setParcels(parcels.filter((x) => x.id !== p.id))}>{t('sell.remove')}</button>
          </div>
        ))}
        {kos.length > 0 && (
          <ParcelFinder kos={kos} actionLabel={t('sell.add')} onPick={(h) => !parcels.some((p) => p.id === h.id) && setParcels([...parcels, h])} />
        )}
      </section>

      <form className="card" onSubmit={create}>
        <h3>{t('sell.step2')}</h3>
        <span className="label">{t('sell.kind')}</span>
        <div className="tabs">
          {(['zemljiste', 'kuca'] as const).map((k) => (
            <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{t(`sell.kind.${k}`)}</button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="quote">{t('sell.quote')}</label>
          <textarea id="quote" className="quote-input" maxLength={200} placeholder={t('sell.quotePh')} value={quote} onChange={(e) => setQuote(e.target.value)} />
          <span className="hint">{t('sell.quoteHint')}</span>
        </div>
        <div className="field"><label htmlFor="title">{t('sell.titleLabel')}</label><input id="title" required minLength={3} maxLength={120} placeholder={t('sell.titlePh')} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="field"><label htmlFor="desc">{t('sell.desc')}</label><textarea id="desc" maxLength={4000} placeholder={t('sell.descPh')} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="field"><label htmlFor="price">{t('sell.price')}</label><input id="price" className="mono" required inputMode="numeric" placeholder="25000" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary btn-block" style={{ minHeight: 56 }} disabled={busy || parcels.length === 0}>{t('sell.create')}</button>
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
        {have.length > 0 ? <span className="tag lime">✓ {t('listing.uploaded')}</span> : editable && (
          <>
            <input ref={input} type="file" accept="application/pdf,image/*" className="sr-only" id={`f-${docType}`} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <label htmlFor={`f-${docType}`} className="chip" style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>{t('listing.upload')}</label>
          </>
        )}
      </div>
      {have.map((d) => <span key={d.id} className="hint mono ellipsis">{d.file_name}</span>)}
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

  return (
    <Page>
      <Link to="/prodajem" className="muted" style={{ marginTop: 14, fontSize: 14 }}>← {t('sell.mine')}</Link>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <h1 className="page-title" style={{ marginTop: 0 }}>{l.title}</h1>
        <StatusTag l={l} />
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        <span className="mono" style={{ fontSize: 22, fontWeight: 600 }}>{fmtEur(l.price_eur)}</span>
        <span className={'tag ' + (l.is_live ? 'lime' : '')}>{l.is_live ? t('listing.live') : t('listing.notLive')}</span>
      </div>
      <div className="list">
        {l.parcels.map((p) => (
          <Link key={p.id} to={`/?cestica=${p.id}`} className="conv-item" style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <span><span className="mono">k.č. {p.broj}</span> · {p.ko_name}</span>
            <span className="mono muted">{fmtArea(p.area_m2)}</span>
          </Link>
        ))}
      </div>
      {error && <div className="error">{error}</div>}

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
              <button className="btn btn-primary btn-block" disabled={!hasDocs} onClick={() => act('/submit')}>{t('listing.submit')}</button>
            )}
          </>
        )}
      </section>

      <StoryCard listing={l} onChange={setL} />

      {cfg.subscriptionsEnabled ? (
        <section className="card">
          <h3>{t('listing.subTitle')}</h3>
          <span>{t('listing.subText', { price: cfg.subscriptionPriceEur })}</span>
          {l.paid_until && new Date(l.paid_until) > new Date() ? (
            <>
              <span className="tag lime" style={{ alignSelf: 'flex-start' }}>{t('listing.subActive', { date: fmtDate(l.paid_until) })}</span>
              <button className="btn" onClick={() => act('/unsubscribe')}>{t('listing.subCancel')}</button>
            </>
          ) : l.status !== 'sold' && (
            <>
              <button className="btn btn-lime btn-block" onClick={() => act('/subscribe')}>{t('listing.subStart')} · {cfg.subscriptionPriceEur} €</button>
              <span className="hint">{t('listing.subTest')}</span>
            </>
          )}
        </section>
      ) : (
        <section className="card olive">
          <h3>{t('listing.freeTitle')}</h3>
          <span style={{ fontSize: 14, lineHeight: 1.45 }}>{t('listing.freeText')}</span>
        </section>
      )}

      {['approved', 'paused'].includes(l.status) && (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {l.status === 'approved'
            ? <button className="btn" onClick={() => act('', { status: 'paused' }, 'PATCH')}>{t('listing.pause')}</button>
            : <button className="btn" onClick={() => act('', { status: 'approved' }, 'PATCH')}>{t('listing.resume')}</button>}
          <button className="btn" onClick={() => act('', { status: 'sold' }, 'PATCH')}>{t('listing.sold')}</button>
        </div>
      )}
    </Page>
  );
}


/** Priča zemljice: vlasnikova rečenica, fotografija u obliku čestice i bilješke nacrtane po čestici. */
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
          <button className="chip" disabled={quote === (l.owner_quote ?? '')} onClick={async () => { if (await patch({ ownerQuote: quote })) setSaved(true); }}>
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
        <div className="shape"><ParcelShape geometry={l.geometry} notes={l.notes} /></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <b style={{ fontSize: 15 }}>{t('parcel.sketch')}</b>
          <span className="hint" style={{ color: 'var(--night)' }}>{t('listing.drawHint')}</span>
        </div>
      </div>
      <button className="btn btn-night btn-block" onClick={() => setDrawing(true)}>
        <Icon name="pen" size={18} />{t('listing.draw')}{l.notes.length ? ` · ${t('listing.drawCount', { n: l.notes.length })}` : ''}
      </button>
      {error && <div className="error">{error}</div>}
      {drawing && (
        <NotesEditor geometry={l.geometry} initial={l.notes} onClose={() => setDrawing(false)}
          onSave={async (notes) => { if (await patch({ notes })) setDrawing(false); }} />
      )}
    </section>
  );
}

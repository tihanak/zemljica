import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, useT } from '../i18n';
import { api, type Ko, type Listing, type Parcel } from '../lib/api';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { ParcelFinder } from './SearchOverlay';
import type { MessageKey } from '../i18n/hr';

const SUB_PRICE = 15; // prikaz; stvarni iznos određuje poslužitelj (SUBSCRIPTION_PRICE_EUR)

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
      const l = await api<Listing>('/api/listings', { body: { kind, title, description, priceEur: Number(price.replace(/\D/g, '')), parcelIds: parcels.map((p) => p.id) } });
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
          <div key={p.id} className="row between" style={{ border: '2px solid var(--ink)', background: 'var(--lime)', padding: '8px 10px' }}>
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

      <section className="card">
        <h3>{t('listing.subTitle')}</h3>
        <span>{t('listing.subText', { price: SUB_PRICE })}</span>
        {l.paid_until && new Date(l.paid_until) > new Date() ? (
          <>
            <span className="tag lime" style={{ alignSelf: 'flex-start' }}>{t('listing.subActive', { date: fmtDate(l.paid_until) })}</span>
            <button className="btn" onClick={() => act('/unsubscribe')}>{t('listing.subCancel')}</button>
          </>
        ) : l.status !== 'sold' && (
          <>
            <button className="btn btn-lime btn-block" onClick={() => act('/subscribe')}>{t('listing.subStart')} · {SUB_PRICE} €</button>
            <span className="hint">{t('listing.subTest')}</span>
          </>
        )}
      </section>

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

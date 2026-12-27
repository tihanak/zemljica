import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { priceOf } from '../lib/deal';
import { fmtArea, fmtDate, quoted, useT } from '../i18n';
import { api, openProtected, type Ko, type Listing, type PublicParcel } from '../lib/api';
import { useSession } from '../lib/session';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { propertyLine } from '../lib/property';

type Review = Listing & { owner: { display_name: string; email: string | null; phone: string | null }; reports: { id: string; reason: 'vlasnik' | 'lazno' | 'netocno'; note: string; contact: string; created_at: string }[] };

function Queue() {
  const t = useT();
  const { me } = useSession();
  const [items, setItems] = useState<Review[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Review[]>('/api/admin/reviews').then(setItems).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  if (me?.role !== 'admin') return <div className="page-inner"><div className="error">{t('admin.only')}</div></div>;

  const run = async (id: string, path: string, body: object = {}) => {
    setError(null);
    try { await api(`/api/admin/listings/${id}/${path}`, { body }); load(); } catch (e: any) { setError(e.message); }
  };

  return (
    <div className="page-inner">
      <h1 className="page-title">{t('admin.title')}</h1>
      <span className="hint">{t('admin.checkOss')} <a href="https://oss.uredjenazemlja.hr/" target="_blank" rel="noreferrer">oss.uredjenazemlja.hr ↗</a></span>
      {error && <div className="error">{error}</div>}
      {items?.length === 0 && <p className="muted">{t('admin.empty')}</p>}
      {items?.map((l) => (
        <section key={l.id} className="card">
          <div className="row between"><h3>{l.title}</h3><span>{t(`deal.offer.${l.deal}`)}, {priceOf(l.price_eur, l, t)}</span></div>
          <span><strong>{t(`land.${l.land_type}`)}</strong>{l.unit_label && <> · {t('prop.unit')}: <strong>{l.unit_label}</strong></>}{propertyLine(l.property, t) && ` · ${propertyLine(l.property, t)}`}</span>
          <span>{t('admin.owner')}: <strong>{l.owner_full_name ?? l.owner.display_name}</strong> · <span>{[l.owner.phone, l.owner.email].filter(Boolean).join(' · ')}</span></span>
          <b>{t(l.is_live ? 'listing.live' : 'listing.notLive')}{l.id_sent_at || l.status === 'pending_review' ? `, ${t('admin.idSent')}` : ''}</b>
          {l.reports.map((r) => <div key={r.id} className="error"><b>{t(`report.${r.reason}`)}</b> {r.note} {r.contact && `(${r.contact})`}</div>)}
          {l.parcels.map((p) => (
            <Link key={p.id} to={`/?cestica=${p.id}`}>{t('parcel.no', { broj: p.broj })} · {t('parcel.ko', { ko: p.ko_name })} · {fmtArea(p.area_m2)}</Link>
          ))}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {l.documents.map((d) => (
              <button key={d.id} className="link" onClick={() => openProtected(`/api/admin/documents/${d.id}`).catch((e) => setError(e.message))}>
                {t(`listing.doc.${d.doc_type}`)} ↗
              </button>
            ))}
          </div>
          <span className="hint">{fmtDate(l.updated_at)}</span>
          <div className="field">
            <label htmlFor={`n-${l.id}`}>{t('admin.note')}</label>
            <input id={`n-${l.id}`} value={notes[l.id] ?? ''} onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })} />
          </div>
          <div className="row">
            {l.id_sent_at || l.status === 'pending_review'
              ? <button className="btn" style={{ flex: 1 }} onClick={() => run(l.id, 'decision', { approve: true })}>{t('admin.approve')}</button>
              : !l.verified_at && !l.name_match_at && <button className="btn" style={{ flex: 1 }} onClick={() => run(l.id, 'name-match')}>{t('admin.nameMatch')}</button>}
            <button className="btn alt" style={{ flex: 1 }} disabled={!notes[l.id]?.trim()} onClick={() => run(l.id, 'decision', { approve: false, note: notes[l.id] })}>{t('admin.reject')}</button>
          </div>
          {l.reports.length > 0 && <button className="link" onClick={() => run(l.id, 'reports/close')}>{t('admin.keep')}</button>}
        </section>
      ))}
      <Reports />
      <PublicParcels />
    </div>
  );
}

interface Report { id: string; reason: string; status: 'open' | 'closed'; created_at: string; reporter: string; reported: string; reported_email?: string; evidence: { title?: string; messages?: { body: string; created_at: string }[]; offers?: { price_eur: number; status: string }[] } }
/** Prijave iz razgovora (prema Ivanovoj Zemljici): razlog i do 50 poruka i 30 ponuda kao dokaz. */
function Reports() {
  const t = useT();
  const [items, setItems] = useState<Report[]>([]);
  const load = () => api<Report[]>('/api/admin/reports').then(setItems).catch(() => {});
  useEffect(() => { load(); }, []);
  const close = async (id: string) => { await api(`/api/admin/reports/${id}/close`, { method: 'POST', body: {} }); load(); };
  return (
    <>
      <h2>{t('admin.reports')}</h2>
      {items.length === 0 && <p className="muted">{t('admin.reportsEmpty')}</p>}
      {items.map((r) => (
        <section key={r.id} className="card">
          <div className="row between"><b>{r.reported}{r.reported_email ? ` · ${r.reported_email}` : ''}</b><span className="hint">{fmtDate(r.created_at)}</span></div>
          <span>{t('admin.reportBy', { name: r.reporter })}: {quoted(r.reason)}</span>
          {r.evidence.title && <span className="hint">{r.evidence.title}</span>}
          <details><summary>{t('admin.evidence', { n: r.evidence.messages?.length ?? 0, o: r.evidence.offers?.length ?? 0 })}</summary>
            <ul className="offer-history">{r.evidence.messages?.map((m, i) => <li key={i}>{fmtDate(m.created_at)}: {m.body}</li>)}</ul></details>
          {r.status === 'open' ? <button className="btn alt" onClick={() => close(r.id)}>{t('admin.closeReport')}</button> : <span className="hint">{t('admin.closed')}</span>}
        </section>
      ))}
    </>
  );
}

/** Javna imovina: SRDI snimka i ručna isključenja (prema Ivanovom public_parcels.csv). */
function PublicParcels() {
  const t = useT();
  const [items, setItems] = useState<PublicParcel[]>([]);
  const [info, setInfo] = useState<{ snapshot: { as_of: string; matched: number } | null } | null>(null);
  const [kos, setKos] = useState<Ko[]>([]);
  const [ko, setKo] = useState('');
  const [broj, setBroj] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = () => api<PublicParcel[]>('/api/admin/public-parcels').then(setItems).catch(() => {});
  useEffect(() => {
    load();
    api<typeof info>('/api/public-assets').then(setInfo).catch(() => {});
    api<Ko[]>('/api/ko').then(setKos).catch(() => {});
  }, []);
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try { await api('/api/admin/public-parcels', { body: { koId: Number(ko), broj: broj.trim(), note: note.trim() || undefined } }); setBroj(''); setNote(''); load(); }
    catch (err: any) { setError(err.message); }
  };
  const remove = async (id: number) => { await api(`/api/admin/public-parcels/${id}`, { method: 'DELETE' }); load(); };
  return (
    <>
      <h2>{t('admin.public')}</h2>
      <p className="hint">{info?.snapshot ? t('admin.publicSnapshot', { date: fmtDate(info.snapshot.as_of), n: info.snapshot.matched }) : t('admin.publicNoSnapshot')}</p>
      <form className="card" onSubmit={add}>
        <span>{t('admin.publicAdd')}</span>
        <div className="row">
          <select aria-label={t('market.pickKo')} required value={ko} onChange={(e) => setKo(e.target.value)} style={{ flex: 2 }}>
            <option value="">{t('market.pickKo')}</option>
            {kos.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
          <input aria-label={t('search.broj')} placeholder={t('search.brojPh')} required value={broj} onChange={(e) => setBroj(e.target.value)} style={{ flex: 1 }} />
        </div>
        <input aria-label={t('admin.publicNote')} placeholder={t('admin.publicNote')} value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <div className="error">{error}</div>}
        <button className="btn">{t('admin.publicExclude')}</button>
      </form>
      {items.map((x) => (
        <div key={x.parcel_id} className="row between card">
          <span>{t('parcel.no', { broj: x.broj })}, {t('parcel.ko', { ko: x.ko_name })}{x.note && <small className="hint"> · {x.note}</small>}</span>
          <button className="btn alt" onClick={() => remove(x.parcel_id)}>{t('admin.publicRemove')}</button>
        </div>
      ))}
    </>
  );
}

export function AdminScreen() {
  return <div className="page"><TopBar /><RequireLogin><Queue /></RequireLogin></div>;
}

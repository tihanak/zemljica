import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, useT } from '../i18n';
import { api, openProtected, type Listing } from '../lib/api';
import { useSession } from '../lib/session';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';

type Review = Listing & { owner: { display_name: string; email: string } };

function Queue() {
  const t = useT();
  const { me } = useSession();
  const [items, setItems] = useState<Review[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Review[]>('/api/admin/reviews').then(setItems).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  if (me?.role !== 'admin') return <div className="page-inner"><div className="error">Samo za administratore.</div></div>;

  const decide = async (id: string, approve: boolean) => {
    setError(null);
    try { await api(`/api/admin/listings/${id}/decision`, { body: { approve, note: notes[id] || undefined } }); load(); } catch (e: any) { setError(e.message); }
  };

  return (
    <div className="page-inner">
      <h1 className="page-title">{t('admin.title')}</h1>
      <span className="hint">{t('admin.checkOss')} <a href="https://oss.uredjenazemlja.hr/" target="_blank" rel="noreferrer">oss.uredjenazemlja.hr ↗</a></span>
      {error && <div className="error">{error}</div>}
      {items?.length === 0 && <p className="muted">{t('admin.empty')}</p>}
      {items?.map((l) => (
        <section key={l.id} className="card">
          <div className="row between"><h3>{l.title}</h3><span className="mono">{fmtEur(l.price_eur)}</span></div>
          <span>{t('admin.owner')}: <strong>{l.owner.display_name}</strong> · <span className="mono" style={{ fontSize: 13 }}>{l.owner.email}</span></span>
          {l.parcels.map((p) => (
            <Link key={p.id} to={`/?cestica=${p.id}`} className="mono" style={{ fontSize: 13 }}>k.č. {p.broj} · K.O. {p.ko_name} · {fmtArea(p.area_m2)}</Link>
          ))}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {l.documents.map((d) => (
              <button key={d.id} className="chip" onClick={() => openProtected(`/api/admin/documents/${d.id}`).catch((e) => setError(e.message))}>
                {t(`listing.doc.${d.doc_type}`)} ↗
              </button>
            ))}
          </div>
          <span className="hint">{fmtDate(l.documents[0]?.uploaded_at ?? new Date())}</span>
          <div className="field">
            <label htmlFor={`n-${l.id}`}>{t('admin.note')}</label>
            <input id={`n-${l.id}`} value={notes[l.id] ?? ''} onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })} />
          </div>
          <div className="row">
            <button className="btn btn-lime" style={{ flex: 1 }} onClick={() => decide(l.id, true)}>{t('admin.approve')}</button>
            <button className="btn" style={{ flex: 1 }} onClick={() => decide(l.id, false)}>{t('admin.reject')}</button>
          </div>
        </section>
      ))}
    </div>
  );
}

export function AdminScreen() {
  return <div className="page" style={{ padding: 0 }}><TopBar /><RequireLogin><Queue /></RequireLogin></div>;
}

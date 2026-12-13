import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtArea, fmtEur, useT } from '../i18n';
import { api, type Notification, type SavedSearch } from '../lib/api';
import { ago } from '../lib/share';
import { useSession } from '../lib/session';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { Icon } from '../components/Icon';

interface Fav { id: number; broj: string; area_m2: number; ko_name: string; price_eur: number | null }
const ICON: Record<string, string> = { price_drop: 'bookmark', listed: 'bell', search: 'search', sold: 'check', approved: 'shield' };
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** Spremljeno: obavijesti, spremljene pretrage (4.) i čestice koje korisnik prati (5.). */
function Saved() {
  const t = useT();
  const { refresh } = useSession();
  const [items, setItems] = useState<Fav[] | null>(null);
  const [notes, setNotes] = useState<Notification[]>([]);
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  useEffect(() => {
    api<Fav[]>('/api/favorites').then(setItems).catch(() => setItems([]));
    api<Notification[]>('/api/notifications').then(setNotes).catch(() => {});
    api<SavedSearch[]>('/api/searches').then(setSearches).catch(() => {});
  }, []);
  const unread = notes.filter((n) => !n.read_at).length;
  const markRead = async () => {
    await api('/api/notifications/read', { method: 'POST', body: {} });
    setNotes((ns) => ns.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    refresh();
  };
  const removeSearch = async (id: string) => {
    await api(`/api/searches/${id}`, { method: 'DELETE' });
    setSearches((s) => s.filter((x) => x.id !== id));
  };

  return (
    <div className="page-inner">
      <h1 className="page-title">{t('nav.saved')}</h1>

      <h2 className="section-title">
        <span>{t('saved.notifications')}</span>
        {unread > 0 && <button className="chip" onClick={markRead}>{t('saved.markRead')}</button>}
      </h2>
      {notes.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('saved.notificationsEmpty')}</p>}
      <div className="list">
        {notes.slice(0, 12).map((n) => (
          <Link key={n.id} to={n.parcel_id ? `/?cestica=${n.parcel_id}` : '/'} className={'notif' + (n.read_at ? '' : ' unread')}>
            <span className="ic"><Icon name={ICON[n.kind] ?? 'bell'} size={18} /></span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <span style={{ fontSize: 14, fontWeight: n.read_at ? 500 : 700, lineHeight: 1.3 }}>{n.title}</span>
              <span className="hint">{ago(n.created_at, t)}</span>
            </span>
          </Link>
        ))}
      </div>

      <h2 className="section-title">{t('saved.searches')}</h2>
      {searches.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('saved.searchesEmpty')}</p>}
      <div className="list">
        {searches.map((s) => (
          <div key={s.id} className="item">
            <span className="ic" style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--peach)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Icon name="area" size={18} /></span>
            <div className="body">
              <b className="ellipsis">{s.name}</b>
              <span className="hint">
                {[s.area && t('map.area'), s.kind && (s.kind === 'kuca' ? t('map.houses') : t('map.land')), s.land_use && titleCase(s.land_use), s.max_price && `do ${fmtEur(s.max_price)}`].filter(Boolean).join(' · ')}
                {' · '}{t('search.matches', { n: s.matches })}
              </span>
            </div>
            <button className="round-btn white" style={{ width: 38, height: 38, boxShadow: 'none', background: 'var(--paper)' }} aria-label={t('search.remove')} onClick={() => removeSearch(s.id)}><Icon name="close" size={16} /></button>
          </div>
        ))}
      </div>

      <h2 className="section-title">{t('saved.parcels')}</h2>
      {items === null && <p>{t('common.loading')}</p>}
      {items?.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('saved.empty')}</p>}
      <div className="list">
        {items?.map((f) => (
          <Link key={f.id} to={`/?cestica=${f.id}`} className="conv-item">
            <div className="row between">
              <span style={{ fontWeight: 700 }}>k.č. {f.broj}</span>
              {f.price_eur ? <span className="tag lime">{fmtEur(f.price_eur)}</span> : <span className="tag">{t('parcel.notForSale')}</span>}
            </div>
            <span className="muted" style={{ fontSize: 13 }}>K.O. {f.ko_name} · {fmtArea(f.area_m2)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function SavedScreen() {
  return <div className="page" style={{ padding: 0 }}><TopBar /><RequireLogin><Saved /></RequireLogin></div>;
}

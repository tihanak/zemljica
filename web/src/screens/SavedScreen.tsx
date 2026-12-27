import { localSaved } from '../lib/localSaved';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dealKey, priceOf } from '../lib/deal';
import { fmtArea, fmtEur, isEnglish, landUseName, useT } from '../i18n';
import { serverText } from '../i18n/server';
import { api, type Favorite, type Notification, type SavedSearch } from '../lib/api';
import { box, landStyle, plan, r1, ringsPath, type Rings } from '../lib/land';
import { brand } from '../brand';
import { ago } from '../lib/share';
import { useSession } from '../lib/session';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { Icon } from '../components/Icon';
import { LandMarks } from '../components/LandShape';
import { titleCase } from './ParcelSheet';
import { downloadGeoJSON } from '../lib/explore';
import { toast } from '../lib/toast';

const ICON: Record<string, string> = { price_drop: 'bookmark', listed: 'bell', new_listing: 'bell', search: 'search', search_match: 'search', sold: 'check', approved: 'shield', review: 'shield' };

/** Sve praćene čestice u istom mjerilu, od veće prema manjoj, i rukometno igralište za usporedbu. */
function SameScale({ items }: { items: Favorite[] }) {
  const t = useT();
  const nav = useNavigate();
  const { placed, width, height } = useMemo(() => {
    const shapes = [...items].sort((a, b) => b.area_m2 - a.area_m2).map((f) => ({ f, rings: plan(f.geometry).rings })).filter((s) => s.rings.length);
    const court: Rings = [[[0, 0], [40, 0], [40, 20], [0, 20]]];
    const all: { f: Favorite | null; rings: Rings; x: number; y: number }[] = [...shapes, { f: null, rings: court }].map((s) => ({ ...s, x: 0, y: 0 }));
    const widest = Math.max(...all.map((s) => { const b = box(s.rings[0]); return b[2] - b[0]; }));
    const total = all.reduce((a, s) => { const b = box(s.rings[0]); return a + (b[2] - b[0]) * (b[3] - b[1]); }, 0);
    const w = Math.max(widest, Math.sqrt(total * 1.5)), gap = w * 0.05;
    let x = 0, y = 0, row = 0;
    for (const s of all) {
      const b = box(s.rings[0]), sw = b[2] - b[0], sh = b[3] - b[1];
      if (x && x + sw > w) { x = 0; y += row + gap; row = 0; }
      s.x = x - b[0]; s.y = y - b[1];
      x += sw + gap; row = Math.max(row, sh);
    }
    return { placed: all, width: w, height: y + row };
  }, [items]);
  const p = width * 0.01;
  return (
    <svg className="same-scale" viewBox={`${r1(-p)} ${r1(-p)} ${r1(width + 2 * p)} ${r1(height + 2 * p)}`} role="img" aria-label={t('saved.whichText')}>
      {placed.map((s, i) => (
        <g key={i} transform={`translate(${r1(s.x)} ${r1(s.y)})`} onClick={s.f ? () => nav(`/?cestica=${s.f!.id}`) : undefined} style={{ cursor: s.f ? 'pointer' : undefined }}>
          <path d={ringsPath(s.rings)} fillRule="evenodd" vectorEffect="non-scaling-stroke"
            fill={s.f?.land_type ? brand.land[s.f.land_type].color : brand.colors.white}
            stroke={s.f?.land_type ? 'none' : s.f ? brand.colors.soft : brand.colors.ink} strokeWidth={2} />
          {s.f?.land_type && <LandMarks rings={s.rings} type={s.f.land_type} />}
        </g>
      ))}
    </svg>
  );
}

/** Spremljeno: čestice koje pratiš u istom mjerilu, obavijesti i spremljene pretrage. */
function Saved() {
  const t = useT();
  const { refresh } = useSession();
  const [items, setItems] = useState<Favorite[] | null>(null);
  const [notes, setNotes] = useState<Notification[]>([]);
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  useEffect(() => {
    api<Favorite[]>('/api/favorites').then(setItems).catch(() => setItems([]));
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
    <>
      <div className="page-inner">
        <h1 className="page-title">{items?.length ? t('saved.which') : t('nav.saved')}</h1>
        {items === null && <p>{t('common.loading')}</p>}
        {items?.length === 0 && <p>{t('saved.empty')}</p>}
        {!!items?.length && <><p>{t('saved.whichText')}</p><SameScale items={items} />
          <button className="btn alt" onClick={async () => {
            try { downloadGeoJSON(await api('/api/parcels/export', { body: { ids: items.map((f) => f.id) } })); } catch { toast(t('common.error')); }
          }}><Icon name="download" size={20} />{t('export.geojson')}</button>
          <span className="hint">{t('export.hint')}</span></>}
        <Link className="btn alt" to="/moja-karta"><Icon name="map" size={20} />{t('leads.title')}</Link>
      </div>
      <div className="bands">
        {items?.map((f) => (
          <Link key={f.id} to={`/?cestica=${f.id}`} className="band" style={landStyle(f.land_type)}>
            <span className="grow"><b>{f.land_type ? t(`land.${f.land_type}`) : t('parcel.no', { broj: f.broj })}, {fmtArea(f.area_m2)}</b>{f.owner_name ? t(dealKey(f, 'saved.soldBy', 'saved.rentedBy', 'saved.leasedBy'), { name: f.owner_name.split(' ')[0] }) : `${t('parcel.notForSale')}, ${t('parcel.ko', { ko: titleCase(f.ko_name) })}`}</span>
            {f.price_eur != null && <b>{priceOf(f.price_eur, f, t)}</b>}
          </Link>
        ))}
      </div>
      <div className="page-inner">
        <div className="row between"><h2>{t('saved.notifications')}</h2>{unread > 0 && <button className="link" onClick={markRead}>{t('saved.markRead')}</button>}</div>
        {notes.length === 0 && <p className="muted">{t('saved.notificationsEmpty')}</p>}
        <div className="lines">
          {notes.slice(0, 12).map((n) => (
            <Link key={n.id} to={n.parcel_id ? `/?cestica=${n.parcel_id}${n.listing_id ? `&oglas=${n.listing_id}` : ''}` : '/'} className={n.read_at ? '' : 'unread'}>
              <Icon name={ICON[n.kind] ?? 'bell'} />
              <span className="grow">{isEnglish() ? serverText(n.title) : n.title}<small>{ago(n.created_at, t)}</small></span>
            </Link>
          ))}
        </div>
        <h2>{t('saved.searches')}</h2>
        {searches.length === 0 && <p className="muted">{t('saved.searchesEmpty')}</p>}
        <div className="lines">
          {searches.map((s) => (
            <div key={s.id}>
              <Icon name="area" />
              <span className="grow"><b>{s.name}</b><small>
                {[s.deal === 'najam' && t('deal.search.najam'), s.area && t('map.area'), s.land_type && t(`land.${s.land_type}`), s.land_use && landUseName(s.land_use), s.max_price && t('price.upTo', { price: s.land_type ? priceOf(s.max_price, s, t) : fmtEur(s.max_price) }), t('search.matches', { n: s.matches })].filter(Boolean).join(', ')}
              </small></span>
              <button className="ib" aria-label={t('search.remove')} onClick={() => removeSearch(s.id)}><Icon name="close" size={20} /></button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** Prije prijave: čestice spremljene u ovom pregledniku; nakon prijave prelaze na račun. */
function GuestSaved() {
  const t = useT();
  const { me, loading } = useSession();
  const ids = localSaved();
  if (me || loading || !ids.length) return null;
  return (
    <div className="page-inner">
      <h1 className="page-title">{t('nav.saved')}</h1>
      <p>{t('saved.local', { n: ids.length })}</p>
      <div className="lines">
        {ids.map((id) => <Link key={id} to={`/?cestica=${id}`}><Icon name="bookmark" /><span className="grow">{t('saved.localItem')}</span></Link>)}
      </div>
      <Link className="btn" to="/profil?next=/spremljeno">{t('saved.signIn')}</Link>
    </div>
  );
}

export function SavedScreen() {
  const { me, loading } = useSession();
  // gost sa spremljenim česticama vidi ih ovdje; inače prijava
  if (!me && !loading && localSaved().length) return <div className="page"><TopBar /><GuestSaved /></div>;
  return <div className="page"><TopBar /><RequireLogin><Saved /></RequireLogin></div>;
}

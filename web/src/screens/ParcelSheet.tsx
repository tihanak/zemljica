import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, useT } from '../i18n';
import { api, type Parcel } from '../lib/api';
import { useSession } from '../lib/session';
import { Icon } from '../components/Icon';
import { brand } from '../brand';

const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export function useFavorite(parcelId: number) {
  const { me } = useSession();
  const nav = useNavigate();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!me) { setSaved(false); return; }
    api<{ id: number }[]>('/api/favorites').then((f) => setSaved(f.some((x) => x.id === parcelId))).catch(() => {});
  }, [me, parcelId]);
  const toggle = async () => {
    if (!me) { nav('/profil?next=/'); return; }
    await api(`/api/favorites/${parcelId}`, { method: saved ? 'DELETE' : 'PUT' });
    setSaved(!saved);
  };
  return { saved, toggle };
}

export function ParcelSheet({ parcel: p, onClose, onInquiry, onSell }: { parcel: Parcel; onClose: () => void; onInquiry: () => void; onSell: () => void }) {
  const t = useT();
  const l = p.listing;
  const { saved, toggle } = useFavorite(p.id);
  const use = p.land_use.length ? p.land_use.map((u) => titleCase(u.name)).join(', ') : '—';
  const buildings = p.buildings.length ? p.buildings.map(titleCase).join(', ') : t('parcel.none');
  const others = l?.parcels.filter((x) => x.id !== p.id) ?? [];

  return (
    <section className={'sheet' + (l ? '' : ' light')} aria-label={`${t('parcel.kc')} ${p.broj}`}>
      <div className="head">
        <span className={'tag ' + (l ? 'lime' : '')} style={l ? { border: 0 } : undefined}>{l ? t('parcel.forSale') : t('parcel.notForSale')}</span>
        <button onClick={onClose} aria-label={t('parcel.close')} className="icon-btn" style={{ background: 'transparent', color: 'inherit' }}>
          <Icon name="close" size={20} width={2.5} />
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="kc">{t('parcel.kc')} {p.broj} · K.O. {p.ko_name}</span>
        <h2>{l ? l.title : `${t('parcel.kc')} ${p.broj}`}</h2>
        {l && <span className="price">{fmtEur(l.price_eur)}</span>}
      </div>

      <div className="facts">
        <div><div className="k">{t('parcel.area')}</div><div className="v mono">{fmtArea(p.area_m2)}</div></div>
        <div><div className="k">{t('parcel.use')}</div><div className="v">{use}</div></div>
        <div><div className="k">{t('parcel.buildings')}</div><div className="v">{buildings}</div></div>
        <div><div className="k">K.O. / MB</div><div className="v mono">{p.ko_id}</div></div>
      </div>

      {l && (
        <>
          {l.description && <p className="desc">{l.description}</p>}
          {others.length > 0 && (
            <span className="small">{t('parcel.alsoParcels')}: <span className="mono">{others.map((o) => o.broj).join(', ')}</span></span>
          )}
          <div className="verified">
            <Icon name="shield" stroke={brand.colors.lime} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 700 }}>{t('parcel.verifiedOwner', { name: l.owner_name })}</span>
              <span className="small">{t('parcel.verifiedHow', { date: fmtDate(l.verified_at) })}</span>
            </div>
          </div>
        </>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        {l ? (
          <button className="btn btn-lime" style={{ flex: 1, minHeight: 52, border: 0, fontSize: 16 }} onClick={onInquiry}>{t('parcel.sendInquiry')}</button>
        ) : (
          <button className="btn btn-primary" style={{ flex: 1, minHeight: 52 }} onClick={onSell}>{t('parcel.ownerCta')}</button>
        )}
        <button
          className={'btn ' + (l ? 'btn-ghost-dark' : '')}
          style={{ width: 52, minHeight: 52, padding: 0, background: saved ? brand.colors.lime : undefined, color: saved ? brand.colors.ink : undefined }}
          aria-label={saved ? t('parcel.unsave') : t('parcel.save')} aria-pressed={saved} onClick={toggle}
        >
          <Icon name="bookmark" size={20} />
        </button>
      </div>

      <div className="row between" style={{ flexWrap: 'wrap' }}>
        {l && <span className="small">{t('parcel.noAgency')}</span>}
        <a className="small" href="https://oss.uredjenazemlja.hr/" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
          {t('parcel.official')} ↗
        </a>
      </div>
    </section>
  );
}

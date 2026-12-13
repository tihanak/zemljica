import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtArea, fmtEur, useT } from '../i18n';
import { api, photoUrl, type Parcel } from '../lib/api';
import { useSession } from '../lib/session';
import { Icon } from '../components/Icon';
import { Rich } from '../components/Rich';
import { ParcelShape } from '../components/ParcelShape';
import { brand } from '../brand';

export const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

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
  return { saved, toggle, setSaved };
}

/** Donja kartica (Z-Karta): rečenica vlasnika prva, oblik čestice, cijena i "Upoznaj zemljicu". */
export function ParcelSheet({ parcel: p, onClose, onMeet, onSell }: { parcel: Parcel; onClose: () => void; onMeet: () => void; onSell: () => void }) {
  const t = useT();
  const l = p.listing;
  const { saved, toggle } = useFavorite(p.id);
  const use = p.land_use.length ? titleCase(p.land_use[0].name) : null;
  const area = l ? l.parcels.reduce((s, x) => s + x.area_m2, 0) : p.area_m2;
  const first = l?.owner_name.split(' ')[0] ?? '';

  return (
    <section className="sheet" aria-label={`${t('parcel.kc')} ${p.broj}`}>
      <div className="grab" />
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <span className="who">
          {l ? <Rich text={t('parcel.sells', { name: first })} /> : <>{t('parcel.notForSale')} · K.O. {titleCase(p.ko_name)}</>}
        </span>
        <div className="row" style={{ gap: 6 }}>
          <button className="round-btn white" style={{ width: 38, height: 38, boxShadow: 'none', background: saved ? brand.colors.ember : brand.colors.paper }}
            aria-label={saved ? t('parcel.unsave') : t('parcel.save')} aria-pressed={saved} onClick={toggle}>
            <Icon name="bookmark" size={18} />
          </button>
          <button className="round-btn white" style={{ width: 38, height: 38, boxShadow: 'none', background: brand.colors.paper }} aria-label={t('parcel.close')} onClick={onClose}>
            <Icon name="close" size={18} width={2.5} />
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 14, alignItems: 'center' }}>
        {l && l.photos.length > 0 ? (
          <button className="thumb-photo" onClick={onMeet} aria-label={t('parcel.photos', { n: l.photos.length })}>
            <img src={photoUrl(l.id, l.photos[0])} alt="" />
            <span className="n" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="camera" size={12} />{l.photos.length}</span>
          </button>
        ) : (
          <div style={{ width: 104, height: 96, flex: 'none', cursor: l ? 'pointer' : undefined }} onClick={l ? onMeet : undefined}>
            <ParcelShape geometry={l?.geometry ?? p.geometry} glow={!!l} />
          </div>
        )}
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {l ? (
            <p className="quote">„{l.owner_quote || l.title}”</p>
          ) : (
            <p className="quote" style={{ fontSize: 17, fontWeight: 700 }}>{t('parcel.notForSaleText')}</p>
          )}
        </div>
      </div>

      <div className="row wrap" style={{ gap: 6 }}>
        <span className="pill night mono">{t('parcel.kc')} {p.broj}{l && l.parcels.length > 1 ? ` +${l.parcels.length - 1}` : ''}</span>
        <span className="pill mono">{fmtArea(area)}</span>
        {use && <span className="pill sea">{use}</span>}
        {l && <span className="pill peach">{l.kind === 'kuca' ? t('sell.kind.kuca') : t('sell.kind.zemljiste')}</span>}
      </div>

      {l && l.notes.length > 0 && (
        <button className="hand" onClick={onMeet} style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', fontSize: 22, color: brand.colors.emberDeep }}>
          {t('parcel.notes', { n: l.notes.length })}
        </button>
      )}

      {l ? (
        <div className="row between" style={{ gap: 10 }}>
          <span className="price">{fmtEur(l.price_eur)}</span>
          <button className="btn btn-ember" style={{ minHeight: 50 }} onClick={onMeet}>{t('parcel.meet')} →</button>
        </div>
      ) : (
        <button className="btn btn-night btn-block" onClick={onSell}>{t('parcel.ownerCta')}</button>
      )}

      <div className="row between wrap" style={{ fontSize: 12, color: brand.colors.muted }}>
        {l ? <span>{t('parcel.noAgency')}</span> : <span>K.O. {p.ko_name} · {p.ko_id}</span>}
        <a href="https://oss.uredjenazemlja.hr/" target="_blank" rel="noreferrer">{t('parcel.official')} ↗</a>
      </div>
    </section>
  );
}

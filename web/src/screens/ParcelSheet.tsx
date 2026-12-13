import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtArea, fmtEur, useT } from '../i18n';
import { api, photoUrl, type Parcel } from '../lib/api';
import { ago, shareListing } from '../lib/share';
import { useSession } from '../lib/session';
import { Icon } from '../components/Icon';
import { Rich } from '../components/Rich';
import { ParcelShape } from '../components/ParcelShape';
import { StoryLine } from '../components/Story';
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
export function ParcelSheet({ parcel: p, onClose, onMeet, onSell, onChange }: { parcel: Parcel; onClose: () => void; onMeet: () => void; onSell: () => void; onChange: (p: Parcel) => void }) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const l = p.listing;
  const [busy, setBusy] = useState(false);
  const interest = async () => {
    if (!me) { nav('/profil?next=/'); return; }
    setBusy(true);
    try { onChange(await api<Parcel>(`/api/parcels/${p.id}/interest`, { method: p.i_am_interested ? 'DELETE' : 'PUT' })); } finally { setBusy(false); }
  };
  const hist = l?.price_history ?? [];
  const was = hist.length > 1 && hist[0].price_eur > (l?.price_eur ?? 0) ? hist[0].price_eur : null;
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
          {l && (
            <button className="round-btn white" style={{ width: 38, height: 38, boxShadow: 'none', background: brand.colors.paper }} aria-label={t('parcel.share')}
              onClick={() => shareListing(l, l.parcels.map((x) => x.broj).join(', '), titleCase(p.ko_name), t)}>
              <Icon name="share" size={18} />
            </button>
          )}
          <button className="round-btn white" style={{ width: 38, height: 38, boxShadow: 'none', background: saved ? brand.colors.ember : brand.colors.paper }}
            aria-label={saved ? t('parcel.following') : t('parcel.follow')} title={saved ? t('parcel.following') : t('parcel.follow')} aria-pressed={saved} onClick={toggle}>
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

      {l && <StoryLine story={l.story} />}

      <div className="row wrap" style={{ gap: 6 }}>
        <span className="pill night mono">{t('parcel.kc')} {p.broj}{l && l.parcels.length > 1 ? ` +${l.parcels.length - 1}` : ''}</span>
        <span className="pill mono">{fmtArea(area)}</span>
        {use && <span className="pill sea">{use}</span>}
        {!l && p.buildings.length > 0 && <span className="pill">{titleCase(p.buildings[0])}</span>}
        {p.offline && <span className="pill night">{t('parcel.offline')}</span>}
        {l && <span className="pill peach">{l.kind === 'kuca' ? t('sell.kind.kuca') : t('sell.kind.zemljiste')}</span>}
      </div>

      {l && l.notes.length > 0 && (
        <button className="hand" onClick={onMeet} style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', fontSize: 22, color: brand.colors.emberDeep }}>
          {t('parcel.notes', { n: l.notes.length })}
        </button>
      )}

      {l ? (
        <div className="row between" style={{ gap: 10 }}>
          <span style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="price">{fmtEur(l.price_eur)}</span>
            {was && <span className="was" title={t('parcel.priceDropped', { when: ago(hist[hist.length - 1].changed_at, t) })}>↓ {t('parcel.priceWas', { price: fmtEur(was) })}</span>}
          </span>
          <button className="btn btn-ember press" style={{ minHeight: 54, flex: 1, maxWidth: 240 }} onClick={onMeet}>{t('parcel.meet')} →</button>
        </div>
      ) : (
        <>
          {!p.offline && (
            <div className="interest">
              <button className={'btn btn-block ' + (p.i_am_interested ? 'btn-light on' : 'btn-ember')} onClick={interest} disabled={busy} aria-pressed={p.i_am_interested}>
                <Icon name="hand" size={20} /> {p.i_am_interested ? t('parcel.interested') : t('parcel.interest')}
              </button>
              <span className="hint">{p.interest_count > 0 && <b>{t('parcel.interestCount', { n: p.interest_count })}. </b>}{t('parcel.interestHint')}</span>
            </div>
          )}
          <button className="btn btn-night btn-block" onClick={onSell}>{t('parcel.ownerCta')}</button>
        </>
      )}

      <div className="row between wrap" style={{ fontSize: 12, color: brand.colors.muted }}>
        {l ? <span>{t('parcel.noAgency')}</span> : <span>K.O. {p.ko_name} · {p.ko_id}</span>}
        <a href="https://oss.uredjenazemlja.hr/" target="_blank" rel="noreferrer">{t('parcel.official')} ↗</a>
      </div>
    </section>
  );
}

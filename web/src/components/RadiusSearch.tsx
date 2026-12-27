import { useEffect, useState } from 'react';
import { fmtArea, useT } from '../i18n';
import { api } from '../lib/api';
import { fmtDistance, RADIUS_STEPS, type RadiusItem, type RadiusResult } from '../lib/explore';
import { priceOf, type Deal } from '../lib/deal';
import { landStyle, type LandType } from '../lib/land';
import type { MessageKey } from '../i18n/hr';
import { Icon } from './Icon';
import { BackButton } from './BackBar';

const PAGE = 30;

/** Krug oko središta karte: pomakni kartu, promijeni polumjer, dodirni broj za popis. */
/** `startOpen` odmah otvara popis (povratak iz oglasa odabranog na popisu). */
export function RadiusBar({ center, radius, deal, startOpen = false, onRadius, onClose, onPick }: {
  startOpen?: boolean; deal: Deal;
  center: { lng: number; lat: number }; radius: number; onRadius: (r: number) => void; onClose: () => void; onPick: (parcelId: number, listingId: string) => void;
}) {
  const t = useT();
  const [res, setRes] = useState<RadiusResult | null>(null);
  const [list, setList] = useState(startOpen);
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      api<RadiusResult>(`/api/listings/radius?lng=${center.lng.toFixed(6)}&lat=${center.lat.toFixed(6)}&r=${radius}&deal=${deal}&limit=${PAGE}`).then((r) => live && setRes(r)).catch(() => live && setRes(null));
    }, 180);
    return () => { live = false; clearTimeout(id); };
  }, [center.lng, center.lat, radius, deal]);
  const step = Math.max(0, RADIUS_STEPS.indexOf(radius));
  return (
    <>
      <div className="radius-bar" role="group" aria-label={t('radius.title')}>
        <div className="row between">
          <button className="radius-count" onClick={() => setList(true)} disabled={!res?.total}>
            <b>{res ? res.total : '…'}</b> {t(deal === 'najam' ? 'radius.inCircleRent' : 'radius.inCircle', { r: fmtDistance(radius) })}
          </button>
          <button className="ib" aria-label={t('radius.close')} onClick={onClose}><Icon name="close" size={20} /></button>
        </div>
        <input type="range" min={0} max={RADIUS_STEPS.length - 1} step={1} value={step} aria-label={t('radius.size')}
          aria-valuetext={fmtDistance(radius)} onChange={(e) => onRadius(RADIUS_STEPS[Number(e.target.value)])} />
        <span className="hint">{t('radius.hint')}</span>
      </div>
      {list && res && <RadiusList center={center} radius={radius} deal={deal} first={res} onClose={() => setList(false)} onPick={(id, oglas) => { setList(false); onPick(id, oglas); }} />}
    </>
  );
}

function RadiusList({ center, radius, deal, first, onClose, onPick }: { deal: Deal; center: { lng: number; lat: number }; radius: number; first: RadiusResult; onClose: () => void; onPick: (parcelId: number, listingId: string) => void }) {
  const t = useT();
  const [items, setItems] = useState<RadiusItem[]>(first.items);
  const [busy, setBusy] = useState(false);
  const more = async () => {
    setBusy(true);
    try {
      const r = await api<RadiusResult>(`/api/listings/radius?lng=${center.lng.toFixed(6)}&lat=${center.lat.toFixed(6)}&r=${radius}&deal=${deal}&limit=${PAGE}&offset=${items.length}`);
      setItems((x) => [...x, ...r.items]);
    } finally { setBusy(false); }
  };
  return (
    <section className="overlay sheet-panel" role="dialog" aria-modal="true" aria-label={t('radius.listTitle', { n: first.total, r: fmtDistance(radius) })}>
      <BackButton onClick={onClose} label={t('back.map')} />
      <div className="row between"><h1>{t('radius.listTitle', { n: first.total, r: fmtDistance(radius) })}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
      <div className="bands">
        {items.map((x) => (
            <button key={x.id} className="band" style={landStyle(x.land_type as LandType)} onClick={() => onPick(x.parcel_id, x.id)}>
              <span className="grow"><b>{x.title}</b>{t('radius.item', { area: x.area_m2 != null ? fmtArea(x.area_m2) : t(`land.${x.land_type}` as MessageKey), d: fmtDistance(x.dist_m) })}</span>
              <b>{priceOf(x.price_eur, x, t)}</b>
            </button>
        ))}
      </div>
      {items.length < first.total && <button className="btn alt btn-block" onClick={more} disabled={busy}>{t('radius.more')}</button>}
    </section>
  );
}

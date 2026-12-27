import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { fmtArea, fmtDate, useT } from '../i18n';
import { api, ApiError, type LeadLink, type Parcel } from '../lib/api';
import { brand } from '../brand';
import { Logo } from '../components/Logo';
import { MiniMap } from '../components/MiniMap';
import { titleCase } from './ParcelSheet';

/** Udaljenost točke od obrisa čestice u metrima (približno, za upozorenje prije slanja). */
function metresFrom(p: [number, number], g: GeoJSON.MultiPolygon) {
  const k = 111320, cos = Math.cos((p[1] * Math.PI) / 180);
  let best = Infinity;
  for (const poly of g.coordinates) for (const ring of poly) for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = [(ring[i - 1][0] - p[0]) * k * cos, (ring[i - 1][1] - p[1]) * k];
    const [bx, by] = [(ring[i][0] - p[0]) * k * cos, (ring[i][1] - p[1]) * k];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const s = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + s * dx, ay + s * dy));
  }
  return best;
}

/**
 * Prodavatelj bez računa (Ivanova jednokratna poveznica): vidi samo mjesto i površinu iz kupčevog oglasa,
 * jednom označi svoju česticu i ulaz, i poveznica se gasi.
 */
export function LeadReplyScreen() {
  const t = useT();
  const { token = '' } = useParams();
  const [info, setInfo] = useState<LeadLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [parcel, setParcel] = useState<Parcel | null>(null);
  const [entrance, setEntrance] = useState<[number, number] | null>(null);
  const [step, setStep] = useState<'parcel' | 'entrance'>('parcel');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<LeadLink>(`/api/lead-link/${token}`).then(setInfo).catch((e) => setError(e instanceof ApiError ? e.message : t('common.error'))); }, [token, t]);

  const tap = async (c: [number, number]) => {
    if (step === 'entrance' && parcel) { setEntrance(c); return; }
    try {
      const p = await api<Parcel>(`/api/parcels/at?lng=${c[0]}&lat=${c[1]}`);
      setParcel(p); setEntrance(null);
    } catch { setParcel(null); }
  };
  const far = !!(parcel && entrance && info && metresFrom(entrance, parcel.geometry) > info.near_m);
  const send = async () => {
    if (!parcel || !entrance) return;
    setBusy(true);
    try {
      await api(`/api/lead-link/${token}`, { body: { parcel_id: parcel.id, entrance: { lng: entrance[0], lat: entrance[1] } } });
      setDone(true);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="page reply-page">
      <header className="reply-head"><Logo /></header>
      <div className="page-inner stack">
        {error && <><h1 className="page-title">{t('reply.unavailable')}</h1><p>{error}</p><p className="hint">{t('reply.unavailableHint')}</p></>}
        {!error && !info && <p>{t('common.loading')}</p>}
        {done && <><h1 className="page-title">{t('reply.thanks')}</h1><p>{t('reply.thanksText')}</p></>}
        {info && !done && !error && <>
          <h1 className="page-title">{t('reply.title')}</h1>
          <p>{t('reply.intro')}</p>
          <div className="card">
            <b>{info.title}</b>
            <span>{[info.place, info.area_m2 ? `${t('reply.about')} ${fmtArea(info.area_m2)}` : null].filter(Boolean).join(' · ')}</span>
            <span className="hint">{t('reply.expires', { date: fmtDate(info.expires_at) })}</span>
          </div>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={step === 'parcel'} onClick={() => setStep('parcel')}>1. {t('reply.stepParcel')}</button>
            <button role="tab" aria-selected={step === 'entrance'} disabled={!parcel} onClick={() => setStep('entrance')}>2. {t('reply.stepEntrance')}</button>
          </div>
          <p className="hint">{step === 'parcel' ? t('reply.tapParcel') : t('reply.tapEntrance', { m: info.near_m })}</p>
          <MiniMap className="tall" center={info.lng != null && info.lat != null ? [info.lng, info.lat] : [brand.defaultView.lng, brand.defaultView.lat]} zoom={info.lng != null ? 16 : 13}
            highlight={parcel?.geometry ?? null} points={entrance ? [entrance] : []} onClick={tap} label={t('reply.map')} />
          {parcel && <p><b>{t('parcel.no', { broj: parcel.broj })}</b>, {t('parcel.ko', { ko: titleCase(parcel.ko_name) })}, {fmtArea(parcel.area_m2)}</p>}
          {far && <p className="alert-text" role="alert">{t('reply.far', { m: info.near_m })}</p>}
          {step === 'parcel'
            ? <button className="btn btn-block" disabled={!parcel} onClick={() => setStep('entrance')}>{t('reply.next')}</button>
            : <button className="btn btn-block" disabled={!parcel || !entrance || far || busy} onClick={send}>{t('reply.send')}</button>}
          <p className="hint">{t('reply.privacy')}</p>
        </>}
      </div>
    </div>
  );
}

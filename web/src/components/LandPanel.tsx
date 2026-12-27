import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtArea, useT, locale } from '../i18n';
import { api, type LandDemand, type LandMode, type Parcel } from '../lib/api';
import { useSession } from '../lib/session';
import { toast } from '../lib/toast';
import { Icon } from './Icon';

const MODES: LandMode[] = ['curious', 'private', 'public'];

/**
 * Moja zemlja bez oglasa (prema Ivanovoj Zemljici): samo gledam potražnju, primam privatne ponude
 * ili sam javno otvoren za prodaju. Najniža cijena i zamjena su privatne postavke.
 */
export function LandPanel({ parcel: p, onClose, onChange }: { parcel: Parcel; onClose: () => void; onChange: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<LandMode>(p.my_land?.mode ?? 'curious');
  const [min, setMin] = useState(p.my_land?.min_price_eur ? String(p.my_land.min_price_eur) : '');
  const [exchange, setExchange] = useState(p.my_land?.exchange ?? false);
  const [demand, setDemand] = useState<LandDemand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<LandDemand>(`/api/land/${p.id}/demand`).then(setDemand).catch(() => {}); }, [p.id]);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      await api(`/api/land/${p.id}`, { method: 'PUT', body: { mode, minPriceEur: mode === 'curious' || !min ? null : Number(min), exchange } });
      toast(t('land.saved')); onChange(); onClose();
    } catch (e: any) { setError(e.message); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await api(`/api/land/${p.id}`, { method: 'DELETE' }); toast(t('land.removed')); onChange(); onClose(); } catch (e: any) { setError(e.message); setBusy(false); }
  };

  return (
    <section className="overlay sheet-panel" role="dialog" aria-modal="true" aria-label={t('land.title')}>
      <div className="row between"><h1>{t('land.title')}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
      <span className="hint">{t('parcel.lineOwn', { broj: p.broj, area: fmtArea(p.area_m2) })}. {t('land.selfDeclared')}</span>
      <div className="card quiet">
        <b><Icon name="user" size={18} />{t('land.demand')}</b>
        {demand ? <span>{demand.requests ? t('land.demandRange', { range: demand.requests }) : t('land.demandFew')}{demand.trend && ` ${t(`land.trend.${demand.trend}`)}`}{demand.interested > 0 && `. ${t('land.interested', { n: demand.interested })}`}</span> : <span className="hint">{t('common.loading')}</span>}
        <span className="hint">{t('land.demandHint')}</span>
      </div>
      <fieldset className="modes">
        <legend className="label">{t('land.modeTitle')}</legend>
        {MODES.map((m) => (
          <label key={m} className={'mode' + (mode === m ? ' on' : '')}>
            <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
            <span><b>{t(`land.mode.${m}`)}</b><small>{t(`land.mode.${m}.text`)}</small></span>
          </label>
        ))}
      </fieldset>
      {mode !== 'curious' && (
        <>
          <div className="field"><label htmlFor="lmin">{t('land.minPrice')}</label>
            <input id="lmin" inputMode="numeric" autoComplete="off" value={min && Number(min).toLocaleString(locale())} onChange={(e) => setMin(e.target.value.replace(/\D/g, '').slice(0, 9))} />
            <span className="hint">{t('land.minPriceHint')}</span></div>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={exchange} onChange={(e) => setExchange(e.target.checked)} /> {t('land.exchange')}</label>
        </>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <button className="btn btn-block" onClick={save} disabled={busy}>{t('land.save')}</button>
      {p.my_land && <button className="btn alt btn-block" onClick={remove} disabled={busy}>{t('land.remove')}</button>}
    </section>
  );
}

/** Kupac piše vlasniku koji je javno otvoren za prodaju (bez oglasa i cijene). */
export function ContactSeller({ seller, parcel: p, onClose }: { seller: { id: string; name: string; exchange: boolean }; parcel: Parcel; onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const [text, setText] = useState(t('land.contactDefault', { broj: p.broj }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!me) { nav(`/profil?next=${encodeURIComponent(`/?cestica=${p.id}`)}`); return; }
    setBusy(true); setError(null);
    try { const r = await api<{ conversationId: string }>(`/api/land/${seller.id}/contact`, { body: { body: text.trim() } }); nav(`/poruke/${r.conversationId}`); }
    catch (e: any) { setError(e.message); setBusy(false); }
  };
  return (
    <section className="overlay sheet-panel" role="dialog" aria-modal="true" aria-label={t('land.contactTitle', { name: seller.name })}>
      <div className="row between"><h1>{t('land.contactTitle', { name: seller.name })}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
      <span className="hint">{t('land.contactHint')}{seller.exchange && ` ${t('land.exchangeToo')}`}</span>
      <div className="field"><label htmlFor="cmsg">{t('inquiry.message')}</label>
        <textarea id="cmsg" rows={5} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} /></div>
      {error && <div className="error" role="alert">{error}</div>}
      <button className="btn btn-block" onClick={send} disabled={busy || !text.trim()}>{me ? t('inquiry.send') : t('auth.login')}</button>
    </section>
  );
}

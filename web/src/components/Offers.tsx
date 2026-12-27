import { useCallback, useEffect, useState } from 'react';
import { MIN_PRICE, priceOf } from '../lib/deal';
import { fmtDate, useT, locale } from '../i18n';
import { api, type Conversation, type Offer } from '../lib/api';
import { toast } from '../lib/toast';
import { Icon } from './Icon';

/**
 * Ponude i protuponude u razgovoru (prema Ivanovoj Zemljici). Neobvezujuće: samo zapis pregovora.
 * Nova ponuda bilo koje strane zamjenjuje otvorenu; druga strana prihvaća ili odbija, pošiljatelj može povući.
 */
export function Offers({ conv, onChanged }: { conv: Conversation; onChanged: () => void }) {
  const t = useT();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [form, setForm] = useState(false);
  const [price, setPrice] = useState('');
  const [cond, setCond] = useState('');
  const [days, setDays] = useState('7');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<Offer[]>(`/api/conversations/${conv.id}/offers`).then(setOffers).catch(() => {}), [conv.id]);
  useEffect(() => { load(); }, [load, conv.messages.length]);
  const closed = !!conv.ended_at || !!conv.blocked;
  const open = offers.find((o) => o.status === 'open');
  const last = open ?? offers[offers.length - 1];

  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      setOffers(await api<Offer[]>(`/api/conversations/${conv.id}/offers`, { body: { priceEur: Number(price), conditions: cond.trim(), days: days ? Number(days) : undefined } }));
      setForm(false); setPrice(''); setCond(''); onChanged();
    } catch (err: any) { setError(err.message); }
  };
  const act = async (o: Offer, action: 'accept' | 'decline' | 'withdraw') => {
    try { setOffers(await api<Offer[]>(`/api/offers/${o.id}/${action}`, { method: 'POST', body: {} })); onChanged(); } catch (e: any) { toast(e.message); }
  };

  return (
    <div className="offers">
      {last && (
        <div className={'offer-card ' + last.status}>
          <div className="row between">
            <span><small>{last.mine ? t('offer.mine') : t('offer.theirs')}</small><b>{priceOf(last.price_eur, conv, t)}</b></span>
            <span className="offer-status">{t(`offer.status.${last.status}`)}</span>
          </div>
          {last.conditions && <p>{last.conditions}</p>}
          {last.status === 'open' && last.expires_at && <small>{t('offer.until', { date: fmtDate(last.expires_at) })}</small>}
          {last.status === 'open' && !closed && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {last.mine ? <button className="btn alt" onClick={() => act(last, 'withdraw')}>{t('offer.withdraw')}</button> : (
                <>
                  <button className="btn" onClick={() => act(last, 'accept')}>{t('offer.accept')}</button>
                  <button className="btn alt" onClick={() => setForm(true)}>{t('offer.counter')}</button>
                  <button className="btn alt" onClick={() => act(last, 'decline')}>{t('offer.decline')}</button>
                </>
              )}
            </div>
          )}
          {offers.length > 1 && <details><summary>{t('offer.history', { n: offers.length })}</summary>
            <ul className="offer-history">{offers.map((o) => <li key={o.id}>{fmtDate(o.created_at)}: {o.mine ? t('offer.me') : t('offer.other')} {priceOf(o.price_eur, conv, t)}, {t(`offer.status.${o.status}`).toLowerCase()}</li>)}</ul>
          </details>}
        </div>
      )}
      {!closed && !form && (!open || open.mine) && <button className="link" onClick={() => setForm(true)}><Icon name="plus" size={16} /> {offers.length ? t('offer.new') : t('offer.make')}</button>}
      {form && (
        <form className="offer-form" onSubmit={send}>
          <div className="row pair">
            <div className="field"><label htmlFor="op">{t('offer.price')}</label>
              <input id="op" required inputMode="numeric" autoComplete="off" value={price && Number(price).toLocaleString(locale())} onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 9))} /></div>
            <div className="field"><label htmlFor="od">{t('offer.days')}</label>
              <select id="od" value={days} onChange={(e) => setDays(e.target.value)}>
                {['3', '7', '14', '30', ''].map((d) => <option key={d} value={d}>{d ? t('offer.daysN', { n: d }) : t('offer.noExpiry')}</option>)}
              </select></div>
          </div>
          <div className="field"><label htmlFor="oc">{t('offer.conditions')}</label>
            <input id="oc" maxLength={1000} value={cond} placeholder={t('offer.conditionsPh')} onChange={(e) => setCond(e.target.value)} /></div>
          {error && <div className="error" role="alert">{error}</div>}
          <div className="row pair">
            <button type="button" className="btn alt" onClick={() => setForm(false)}>{t('map.drawCancel')}</button>
            <button className="btn" disabled={Number(price) < MIN_PRICE[conv.deal]}>{t('offer.send')}</button>
          </div>
          <span className="hint">{t(conv.deal === 'najam' ? 'offer.nonBindingRent' : 'offer.nonBinding')}</span>
        </form>
      )}
    </div>
  );
}

/** Završi razgovor, blokiraj ili prijavi moderatorima. */
export function ConversationMenu({ conv, onClose, onChanged }: { conv: Conversation; onClose: () => void; onChanged: () => void }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [report, setReport] = useState(false);
  const run = async (path: string, method = 'POST', body: unknown = {}, done?: string) => {
    try { await api(`/api/conversations/${conv.id}/${path}`, { method, body }); if (done) toast(done); onChanged(); onClose(); } catch (e: any) { toast(e.message); }
  };
  return (
    <section className="overlay sheet-panel" role="dialog" aria-modal="true" aria-label={t('chat.menu')}>
      <div className="row between"><h1>{conv.other_name}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
      {!conv.ended_at && <button className="btn alt btn-block" onClick={() => run('end', 'POST', {}, t('chat.ended'))}>{t('chat.end')}</button>}
      {conv.i_blocked
        ? <button className="btn alt btn-block" onClick={() => run('block', 'DELETE', undefined, t('chat.unblocked'))}>{t('chat.unblock')}</button>
        : <button className="btn alt btn-block" onClick={() => run('block', 'POST', {}, t('chat.blocked'))}>{t('chat.block')}</button>}
      {!report ? <button className="btn alt btn-block" onClick={() => setReport(true)}>{t('chat.report')}</button> : (
        <div className="card">
          <div className="field"><label htmlFor="rr">{t('chat.reportReason')}</label>
            <textarea id="rr" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <span className="hint">{t('chat.reportHint')}</span>
          <button className="btn btn-block" disabled={reason.trim().length < 3} onClick={() => run('report', 'POST', { reason: reason.trim() }, t('chat.reported'))}>{t('chat.reportSend')}</button>
        </div>
      )}
      <span className="hint">{t('chat.menuHint')}</span>
    </section>
  );
}

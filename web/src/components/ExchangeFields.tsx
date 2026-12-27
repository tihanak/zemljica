import { useState } from 'react';
import { Link } from 'react-router-dom';
import { isEnglish, quoted, useT } from '../i18n';
import { api, type Listing } from '../lib/api';
import type { Deal } from '../lib/deal';

export interface ExchangeDraft { on: boolean; note: string }
export const exchangeDraft = (l?: Pick<Listing, 'exchange' | 'exchange_note'>): ExchangeDraft => ({ on: !!l?.exchange, note: l?.exchange_note ?? '' });
/** Polja za /api/listings. Zamjena postoji samo uz prodaju, a prazna rečenica briše staru. */
export const fromExchange = (d: ExchangeDraft, deal: Deal) => (deal === 'prodaja' ? { exchange: d.on, exchangeNote: d.on ? d.note.trim() : undefined } : {});

/** Neobavezno uz prodaju: vlasnik pristaje i na zamjenu. Cijena ostaje obavezna. */
export function ExchangeFields({ value, onChange }: { value: ExchangeDraft; onChange: (v: ExchangeDraft) => void }) {
  const t = useT();
  return (
    <div className="exchange-fields">
      <label className="tick"><input type="checkbox" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} /><span>{t('exchange.accept')}</span></label>
      {value.on && (
        <div className="field">
          <label htmlFor="ex-note">{t('exchange.noteLabel')}</label>
          <input id="ex-note" maxLength={120} autoComplete="off" placeholder={t('exchange.notePh')} value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} />
          <span className="hint">{t('exchange.hint')}</span>
        </div>
      )}
    </div>
  );
}

/** Zamjena na ekranu vlasnikova oglasa. */
export function ExchangeCard({ listing: l, onChange }: { listing: Listing; onChange: (l: Listing) => void }) {
  const t = useT();
  const [draft, setDraft] = useState(() => exchangeDraft(l));
  const [error, setError] = useState<string | null>(null);
  const same = draft.on === l.exchange && (!draft.on || draft.note.trim() === (l.exchange_note ?? ''));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try { onChange(await api<Listing>(`/api/listings/${l.id}`, { method: 'PATCH', body: fromExchange(draft, l.deal) })); } catch (err: any) { setError(err.message); }
  };
  return (
    <form className="card" onSubmit={save}>
      <h3>{t('exchange.title')}</h3>
      <ExchangeFields value={draft} onChange={setDraft} />
      {error && <div className="error">{error}</div>}
      {(!same || l.exchange) && <button className="btn btn-block" disabled={same}>{same ? t('listing.saved') : t('listing.save')}</button>}
    </form>
  );
}

/** Zamjena u oglasu, kako je vidi kupac. */
export function ExchangeInfo({ note, price }: { note: string | null; price: number }) {
  const t = useT();
  return (
    <section>
      <h2>{t('exchange.possible')}</h2>
      {note && <p className="desc">{quoted(note)}</p>}
      {note && isEnglish() && <p className="hint">{t('parcel.ownWords')}</p>}
      <Link className="link" to={`/alati/porez?zamjena=1&iznos=${price}`}>{t('exchange.taxLink')}</Link>
    </section>
  );
}

import { useT } from '../i18n';
import { DEALS, rentFacts, type Deal, type Offered, type Rent, type RentDraft } from '../lib/deal';
import { isLand, type LandType } from '../lib/land';

/** Izbor između dvije ponude: Kupnja/Najam kod traženja, Prodajem/Iznajmljujem kod objave. */
export function DealToggle({ value, onChange, mode }: { value: Deal; onChange: (d: Deal) => void; mode: 'search' | 'offer' }) {
  const t = useT();
  return (
    <div className="deal" role="group" aria-label={t(`deal.${mode}`)}>
      {DEALS.map((d) => <button key={d} type="button" aria-pressed={value === d} onClick={() => onChange(d)}>{t(`deal.${mode}.${d}`)}</button>)}
    </div>
  );
}

/** Uvjeti najma: polog, od kada je slobodno, najkraće trajanje. Ništa nije obavezno. */
export function RentFields({ type, value, onChange }: { type: LandType; value: RentDraft; onChange: (v: RentDraft) => void }) {
  const t = useT();
  const digits = (k: 'deposit' | 'min', max: number) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value.replace(/\D/g, '').slice(0, max) });
  return (
    <div className="prop-fields">
      <div className="field"><label htmlFor="rn-dep">{t('rent.depositLabel')}</label><input id="rn-dep" inputMode="numeric" autoComplete="off" value={value.deposit} onChange={digits('deposit', 7)} /></div>
      <div className="field"><label htmlFor="rn-min">{t(isLand(type) ? 'rent.minYears' : 'rent.minMonths')}</label><input id="rn-min" inputMode="numeric" autoComplete="off" value={value.min} onChange={digits('min', 2)} /></div>
      <div className="field wide"><label htmlFor="rn-from">{t('rent.fromLabel')}</label><input id="rn-from" type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} /></div>
    </div>
  );
}

/** Uvjeti najma u oglasu. */
export function RentFacts({ rent, offer }: { rent?: Rent; offer: Offered }) {
  const t = useT();
  const rows = rentFacts(rent, offer, t);
  if (!rows.length) return null;
  return <section><h2>{t(isLand(offer.land_type as LandType) ? 'rent.titleLease' : 'rent.title')}</h2><div className="facts">{rows.map(([k, v]) => <p key={k} className={v.length > 14 ? 'long' : undefined}><b>{v}</b>{t(k)}</p>)}</div></section>;
}

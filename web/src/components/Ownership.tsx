import { useState } from 'react';
import { fmtDate, useT } from '../i18n';
import { api } from '../lib/api';
import { Icon } from './Icon';

/** Javna oznaka vlasništva. Bez poslane osobne uvijek jasno piše da vlasništvo nije provjereno. */
export function OwnerBadge({ verifiedAt }: { verifiedAt: string | null }) {
  const t = useT();
  return <span className={'owner-badge' + (verifiedAt ? ' ok' : '')}><Icon name={verifiedAt ? 'shield' : 'clock'} size={18} />{t(verifiedAt ? 'owner.verified' : 'owner.unverified')}</span>;
}

/** Odlomak o povjerenju u cijelom oglasu. */
export function OwnerTrust({ verifiedAt }: { verifiedAt: string | null }) {
  const t = useT();
  return <span><Icon name={verifiedAt ? 'shield' : 'clock'} size={20} />{verifiedAt ? t('parcel.verifiedHow', { date: fmtDate(verifiedAt) }) : t('owner.unverifiedHow')}</span>;
}

const REASONS = ['vlasnik', 'lazno', 'netocno'] as const;

/** Prijava oglasa, i bez računa. */
export function ReportListing({ listingId }: { listingId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number] | null>(null);
  const [note, setNote] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (done) return <p className="hint" role="status"><b>{t('report.done')}</b></p>;
  if (!open) return <button className="link" onClick={() => setOpen(true)}>{t('report.open')}</button>;
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await api(`/api/listings/${listingId}/report`, { body: { reason, note, contact } }); setDone(true); } catch (err: any) { setError(err.message); setBusy(false); }
  };
  return (
    <form className="stack report" onSubmit={send}>
      <h2>{t('report.title')}</h2>
      <div className="type-chips" role="group" aria-label={t('report.title')}>
        {REASONS.map((r) => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}>{t(`report.${r}`)}</button>)}
      </div>
      <div className="field"><label htmlFor="rp-note">{t('report.note')}</label><textarea id="rp-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="field"><label htmlFor="rp-contact">{t(reason === 'vlasnik' ? 'report.contactNeeded' : 'report.contact')}</label><input id="rp-contact" required={reason === 'vlasnik'} minLength={5} maxLength={120} value={contact} onChange={(e) => setContact(e.target.value)} /></div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="row pair"><button className="btn" disabled={!reason || busy}>{t('report.send')}</button><button type="button" className="btn alt" onClick={() => setOpen(false)}>{t('map.drawCancel')}</button></div>
    </form>
  );
}

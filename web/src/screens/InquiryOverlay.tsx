import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useT } from '../i18n';
import { api, type Parcel } from '../lib/api';
import { useSession } from '../lib/session';
import { Icon } from '../components/Icon';

export function InquiryOverlay({ parcel: p, onClose }: { parcel: Parcel; onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const l = p.listing!;
  const [msg, setMsg] = useState('');
  const [sentId, setSentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const quick = ['inquiry.q1', 'inquiry.q2', 'inquiry.q3', 'inquiry.q4'] as const;

  const send = async () => {
    if (!me) { nav('/profil?next=/'); return; }
    setBusy(true); setError(null);
    try {
      const body = msg.trim() || `${t('inquiry.greeting')}zanima me ova čestica. Mogu li dobiti više informacija?`;
      const r = await api<{ conversationId: string }>(`/api/listings/${l.id}/inquiries`, { body: { body } });
      setMsg(body);
      setSentId(r.conversationId);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <section className="overlay" role="dialog" aria-modal="true" aria-label={t('parcel.sendInquiry')}>
      <div className="overlay-head">
        <button onClick={onClose} aria-label={t('common.back')} className="icon-btn" style={{ background: 'transparent' }}><Icon name="back" width={2.5} /></button>
        <div className="t">
          <span className="mono" style={{ fontSize: 12, color: 'var(--lime)' }}>{t('inquiry.title', { kc: p.broj })}</span>
          <h2 className="wide" style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{l.title}</h2>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>{t('inquiry.owner', { name: l.owner_name })}</span>
        </div>
      </div>

      {!sentId ? (
        <div className="overlay-body">
          {!me && <div className="error" style={{ borderColor: 'var(--ink)' }}>{t('inquiry.loginFirst')} <Link to="/profil?next=/">{t('auth.login')}</Link></div>}
          <span className="label">{t('inquiry.quick')}</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {quick.map((k) => (
              <button key={k} className="quick" onClick={() => setMsg((m) => (m ? m + '\n' + t(k) : t('inquiry.greeting') + t(k).charAt(0).toLowerCase() + t(k).slice(1)))}>{t(k)}</button>
            ))}
          </div>
          <div className="field">
            <label htmlFor="msg">{t('inquiry.message')}</label>
            <textarea id="msg" rows={6} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={4000} />
          </div>
          <span className="hint">{t('inquiry.private')}</span>
          {error && <div className="error">{error}</div>}
          <div style={{ flex: 1 }} />
          <button className="btn btn-primary btn-block" style={{ minHeight: 56, fontSize: 16 }} onClick={send} disabled={busy}>{t('inquiry.send')}</button>
        </div>
      ) : (
        <div className="overlay-body" style={{ gap: 16 }}>
          <div className="ok-box"><Icon name="check" size={32} width={3} /></div>
          <h3 className="wide" style={{ margin: 0, fontSize: 28, fontWeight: 900, lineHeight: 1.05 }}>{t('inquiry.sentTitle')}</h3>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>{t('inquiry.sentText', { name: l.owner_name })}</p>
          <div style={{ border: '2px solid var(--ink)', background: '#fff', padding: 12, fontSize: 14, lineHeight: 1.4, whiteSpace: 'pre-line' }}>{msg}</div>
          <div style={{ flex: 1 }} />
          <Link className="btn btn-primary btn-block" style={{ minHeight: 56 }} to={`/poruke/${sentId}`}>{t('inquiry.openConversation')}</Link>
          <button className="btn btn-block" onClick={onClose}>{t('inquiry.back')}</button>
        </div>
      )}
    </section>
  );
}

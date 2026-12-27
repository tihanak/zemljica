import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO, api } from '../lib/api';
import { useT } from '../i18n';

/** Kod iz SMS-a: šalje se čim se prikaže, a šesta znamenka ga odmah potvrđuje. `onCode` baca grešku ako kod ne valja. */
export function PhoneCode({ phone, onCode, onBack }: { phone: string; onCode: (code: string) => Promise<void>; onBack: () => void }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [test, setTest] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const started = useRef(false);

  const send = useCallback(async () => {
    setError(null); setCode('');
    try {
      const r = await api<{ testCode?: string }>('/api/auth/phone/start', { body: { phone } });
      setTest(r.testCode ?? null); setSent(true); setWait(60);
      input.current?.focus();
    } catch (e: any) { setError(e.message); }
  }, [phone]);
  useEffect(() => { if (!started.current) { started.current = true; send(); } }, [send]);
  useEffect(() => { if (wait <= 0) return; const id = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(id); }, [wait]);

  const check = async (c: string) => {
    setBusy(true); setError(null);
    try { await onCode(c); } catch (e: any) { setError(e.message); setCode(''); setBusy(false); input.current?.focus(); }
  };
  const type = (v: string) => { const c = v.replace(/\D/g, '').slice(0, 6); setCode(c); if (c.length === 6 && !busy) check(c); };
  return (
    <div className="stack phone-code">
      {sent && <p>{t('phone.sent', { phone })}</p>}
      {test && <p className="demo-note" role="note">{t(DEMO ? 'phone.demoCode' : 'phone.testCode')} <b>{test}</b></p>}
      <div className="field"><label htmlFor="sms">{t('phone.code')}</label>
        <input id="sms" ref={input} className="sms" inputMode="numeric" autoComplete="one-time-code" value={code} disabled={busy} onChange={(e) => type(e.target.value)} /></div>
      {error && <div className="error" role="alert">{error}</div>}
      {busy && <p role="status">{t('common.loading')}</p>}
      <div className="row between">
        <button type="button" className="link" disabled={busy} onClick={onBack}>{t('phone.change')}</button>
        <button type="button" className="link" disabled={wait > 0 || busy} onClick={send}>{wait > 0 ? t('phone.againIn', { n: wait }) : t('phone.again')}</button>
      </div>
    </div>
  );
}

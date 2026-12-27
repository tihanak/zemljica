import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useContext } from 'react';
import { LangContext, useT } from '../i18n';
import { api, DEMO } from '../lib/api';
import { toast } from '../lib/toast';
import { useSession } from '../lib/session';
import { TopBar } from '../components/TopBar';
import { Icon } from '../components/Icon';

function AuthForm() {
  const t = useT();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { login } = useSession();
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const body = mode === 'login' ? { email, password } : mode === 'recover' ? { email, code, password } : { email, password, displayName };
      const r = await api<{ token: string }>(`/api/auth/${mode}`, { body });
      if (mode === 'recover') toast(t('recovery.done'));
      await login(r.token);
      nav(params.get('next') || '/', { replace: true });
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };

  const quick = async (mail: string) => {
    const r = await api<{ token: string }>('/api/auth/login', { body: { email: mail, password: 'x' } });
    await login(r.token);
    nav(mail.startsWith('admin') ? '/admin' : params.get('next') || (mail.startsWith('vlasnik') ? '/prodajem' : '/'), { replace: true });
  };

  return (
    <>
    {DEMO && (
      <section className="card quiet">
        <span className="hint">{t('demo.loginHint')}</span>
        <button type="button" className="btn btn-block" onClick={() => quick('kupac@primjer.hr')}>{t('demo.asBuyer')}</button>
        <button type="button" className="btn alt btn-block" onClick={() => quick('vlasnik1@primjer.hr')}>{t('demo.asOwner')}</button>
        <button type="button" className="btn alt btn-block" onClick={() => quick('admin@primjer.hr')}>{t('demo.asAdmin')}</button>
      </section>
    )}
    <form className="card" onSubmit={submit}>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>{t('auth.login')}</button>
        <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>{t('auth.register')}</button>
      </div>
      {mode === 'register' && (
        <div className="field">
          <label htmlFor="name">{t('auth.name')}</label>
          <input id="name" required autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          <span className="hint">{t('auth.nameHint')}</span>
        </div>
      )}
      <div className="field"><label htmlFor="email">{t('auth.email')}</label><input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      {mode === 'recover' && (
        <div className="field"><label htmlFor="code">{t('recovery.code')}</label>
          <input id="code" required autoComplete="one-time-code" autoCapitalize="characters" placeholder="ABCDE-FGHJK-…" value={code} onChange={(e) => setCode(e.target.value)} /></div>
      )}
      <div className="field"><label htmlFor="pw">{mode === 'recover' ? t('account.newPassword') : t('auth.password')}</label><input id="pw" type="password" required minLength={mode === 'login' ? 1 : 8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      {error && <div className="error">{error}</div>}
      <button className="btn btn-block" disabled={busy}>{mode === 'login' ? t('auth.submitLogin') : mode === 'recover' ? t('recovery.submit') : t('auth.submitRegister')}</button>
      {mode === 'login' && <button type="button" className="link" onClick={() => { setMode('recover'); setError(null); }}>{t('recovery.use')}</button>}
      {mode === 'recover' && <span className="hint">{t('recovery.useHint')}</span>}
    </form>
    </>
  );
}

/** Postavke računa (prema Ivanovoj Zemljici): lozinka, jednokratni kod za oporavak, brisanje računa. */
function AccountSettings({ hasRecovery }: { hasRecovery: boolean }) {
  const t = useT();
  const { login, logout, refresh } = useSession();
  const [open, setOpen] = useState<null | 'password' | 'code' | 'delete'>(null);
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (o: typeof open) => { setOpen(open === o ? null : o); setOld(''); setNext(''); setError(null); };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const pw = (id: string, label: string, value: string, set: (v: string) => void, auto: string) => (
    <div className="field"><label htmlFor={id}>{label}</label><input id={id} type="password" required autoComplete={auto} value={value} onChange={(e) => set(e.target.value)} /></div>
  );
  return (
    <div className="card">
      <h3>{t('account.title')}</h3>
      <button className="btn alt" aria-expanded={open === 'password'} onClick={() => show('password')}>{t('account.changePassword')}</button>
      {open === 'password' && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => {
          const r = await api<{ token: string }>('/api/auth/password', { body: { old, password: next } });
          await login(r.token); toast(t('account.passwordChanged')); setOpen(null);
        }); }}>
          {pw('old', t('account.currentPassword'), old, setOld, 'current-password')}
          {pw('new', t('account.newPassword'), next, setNext, 'new-password')}
          <span className="hint">{t('account.passwordHint')}</span>
          <button className="btn" disabled={busy}>{t('account.changePassword')}</button>
        </form>
      )}
      <button className="btn alt" aria-expanded={open === 'code'} onClick={() => { show('code'); setCode(null); }}><Icon name="shield" size={20} />{t('recovery.issue')}</button>
      {open === 'code' && (code ? (
        <div className="stack">
          <p className="hint">{t('recovery.saveIt')}</p>
          <output className="recovery-code" aria-label={t('recovery.code')}>{code}</output>
          <button className="btn" onClick={() => { navigator.clipboard?.writeText(code).then(() => toast(t('recovery.copied'))).catch(() => {}); }}>{t('recovery.copy')}</button>
          <button className="btn alt" onClick={() => { setCode(null); setOpen(null); refresh(); }}>{t('common.done')}</button>
        </div>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => {
          setCode((await api<{ code: string }>('/api/auth/recovery/issue', { body: { password: old } })).code);
        }); }}>
          <p className="hint">{hasRecovery ? t('recovery.replaces') : t('recovery.why')}</p>
          {pw('old2', t('account.currentPassword'), old, setOld, 'current-password')}
          <button className="btn" disabled={busy}>{t('recovery.generate')}</button>
        </form>
      ))}
      <span className="hint">{hasRecovery ? t('recovery.has') : t('recovery.none')}</span>
      <button className="btn alt danger" aria-expanded={open === 'delete'} onClick={() => show('delete')}>{t('account.delete')}</button>
      {open === 'delete' && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => {
          await api('/api/me', { method: 'DELETE', body: { password: old } });
          logout(); toast(t('account.deleted'));
        }); }}>
          <p className="hint">{t('account.deleteText')}</p>
          {pw('old3', t('account.currentPassword'), old, setOld, 'current-password')}
          <button className="btn danger" disabled={busy}>{t('account.deleteConfirm')}</button>
        </form>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

export function ProfileScreen() {
  const t = useT();
  const { me, logout, loading } = useSession();
  const { lang, setLang } = useContext(LangContext);
  return (
    <div className="page">
      <TopBar />
      <div className="page-inner">
        <h1 className="page-title">{me ? t('auth.hello', { name: me.display_name.split(' ')[0] }) : t('nav.profile')}</h1>
        {!loading && !me && <AuthForm />}
        {me && (
          <div className="card">
            <span>{me.email}</span>
            <Link className="btn" to="/trziste">{t('market.title')}</Link>
            <Link className="btn alt" to="/moja-karta">{t('leads.title')}</Link>
            {me.role === 'admin' && <Link className="btn" to="/admin">{t('profile.admin')}</Link>}
            <button className="btn alt" onClick={logout}>{t('auth.logout')}</button>
          </div>
        )}
        {me && <AccountSettings hasRecovery={!!me.has_recovery} />}
        {me && DEMO && (
          <div className="card">
            {DEMO && <button className="btn alt" onClick={async () => { (await import('../lib/demo')).resetDemo(); location.reload(); }}>{t('demo.reset')}</button>}
          </div>
        )}
        <div className="card">
          <span className="label">{t('profile.language')}</span>
          <div className="tabs">
            <button className={lang === 'hr' ? 'on' : ''} onClick={() => setLang('hr')}>Hrvatski</button>
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
          </div>
        </div>
        <div className="card">
          <h3>{t('profile.about')}</h3>
          <p>{t('profile.aboutText')}</p>
          <span className="hint">{t('map.attribution')}.</span>
        </div>
      </div>
    </div>
  );
}

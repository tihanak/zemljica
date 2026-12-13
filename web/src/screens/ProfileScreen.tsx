import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useContext } from 'react';
import { LangContext, useT } from '../i18n';
import { api, DEMO } from '../lib/api';
import { useSession } from '../lib/session';
import { TopBar } from '../components/TopBar';

function AuthForm() {
  const t = useT();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { login } = useSession();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api<{ token: string }>(`/api/auth/${mode}`, { body: mode === 'login' ? { email, password } : { email, password, displayName } });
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
      <section className="card olive">
        <span className="hint" style={{ color: 'var(--night)' }}>{t('demo.loginHint')}</span>
        <button type="button" className="btn btn-ember btn-block" onClick={() => quick('kupac@primjer.hr')}>{t('demo.asBuyer')}</button>
        <button type="button" className="btn btn-night btn-block" onClick={() => quick('vlasnik1@primjer.hr')}>{t('demo.asOwner')}</button>
        <button type="button" className="btn btn-block" onClick={() => quick('admin@primjer.hr')}>{t('demo.asAdmin')}</button>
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
      <div className="field"><label htmlFor="pw">{t('auth.password')}</label><input id="pw" type="password" required minLength={mode === 'register' ? 8 : 1} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      {error && <div className="error">{error}</div>}
      <button className="btn btn-primary btn-block" disabled={busy}>{mode === 'login' ? t('auth.submitLogin') : t('auth.submitRegister')}</button>
    </form>
    </>
  );
}

export function ProfileScreen() {
  const t = useT();
  const { me, logout, loading } = useSession();
  const { lang, setLang } = useContext(LangContext);
  return (
    <div className="page" style={{ padding: 0 }}>
      <TopBar />
      <div className="page-inner">
        <h1 className="page-title">{me ? t('auth.hello', { name: me.display_name.split(' ')[0] }) : t('nav.profile')}</h1>
        {!loading && !me && <AuthForm />}
        {me && (
          <div className="card">
            <span className="mono" style={{ fontSize: 13 }}>{me.email}</span>
            {me.role === 'admin' && <Link className="btn btn-lime" to="/admin">{t('profile.admin')}</Link>}
            <button className="btn" onClick={logout}>{t('auth.logout')}</button>
            {DEMO && <button className="btn" onClick={async () => { (await import('../lib/demo')).resetDemo(); location.reload(); }}>{t('demo.reset')}</button>}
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
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45 }}>{t('profile.aboutText')}</p>
          <span className="hint">{t('map.attribution')}.</span>
        </div>
      </div>
    </div>
  );
}

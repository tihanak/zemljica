import { useContext } from 'react';
import { LangContext, type Lang } from '../i18n';

const OTHER: Record<Lang, { to: Lang; code: string; label: string }> = {
  hr: { to: 'en', code: 'EN', label: 'Switch to English' },
  en: { to: 'hr', code: 'HR', label: 'Prebaci na hrvatski' },
};

/** Gumb u zaglavlju: jednim dodirom na drugi jezik. Natpis je na jeziku na koji se prelazi. */
export function LangSwitch({ className = 'lang-switch' }: { className?: string }) {
  const { lang, setLang } = useContext(LangContext);
  const o = OTHER[lang];
  return <button type="button" className={className} lang={o.to} aria-label={o.label} title={o.label} onClick={() => setLang(o.to)}><span>{o.code}</span></button>;
}

/** Oba jezika punim imenom: uvodni zaslon i profil. */
export function LangChoice() {
  const { lang, setLang } = useContext(LangContext);
  return (
    <div className="tabs lang-choice" role="group" aria-label="Jezik / Language">
      <button type="button" lang="hr" className={lang === 'hr' ? 'on' : ''} aria-pressed={lang === 'hr'} onClick={() => setLang('hr')}>Hrvatski</button>
      <button type="button" lang="en" className={lang === 'en' ? 'on' : ''} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
    </div>
  );
}

import { createContext, useContext } from 'react';
import { hr, type MessageKey } from './hr';
import { en } from './en';

export type Lang = 'hr' | 'en';
const dicts: Record<Lang, Partial<Record<MessageKey, string>>> = { hr, en };

export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key] ?? hr[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'hr', setLang: () => {} });

export function useT() {
  const { lang } = useContext(LangContext);
  return (key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

export const fmtEur = (n: number, lang: Lang = 'hr') =>
  new Intl.NumberFormat(lang === 'hr' ? 'hr-HR' : 'en-GB', { maximumFractionDigits: 0 }).format(n) + ' €';
export const fmtShortEur = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k €` : `${n} €`);
export const fmtArea = (n: number) => new Intl.NumberFormat('hr-HR', { maximumFractionDigits: 0 }).format(n) + ' m²';
export const fmtDate = (d: string | Date) => new Intl.DateTimeFormat('hr-HR', { day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(d));

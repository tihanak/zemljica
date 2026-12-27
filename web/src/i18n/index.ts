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
export const fmtArea = (n: number) => new Intl.NumberFormat('hr-HR', { maximumFractionDigits: 0 }).format(n) + ' m²';
export const fmtDate = (d: string | Date) => new Intl.DateTimeFormat('hr-HR', { day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(d));

/** Hrvatska množina: 1 igralište, 2 igrališta, 5 igrališta, 21 igralište. */
export function plural<K>(n: number, one: K, few: K, many: K): K {
  const d = n % 10, h = n % 100;
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 10 || h > 20) ? few : many;
}

/** Dativ imena za gumb "Javi se Ivani / Marku". Gruba pravila, dovoljno za imena. */
export function dative(name: string, lang: Lang = 'hr'): string {
  const first = name.split(' ')[0];
  if (lang !== 'hr') return first;
  if (/a$/i.test(first)) return first.slice(0, -1) + 'i';
  if (/o$/i.test(first)) return first.slice(0, -1) + 'u';
  if (/e$/i.test(first)) return first.slice(0, -1) + 'i';
  if (/[bcčćdđfghjklmnprsštvzž]$/i.test(first)) return first + 'u';
  return first;
}

/** Tekst gumba "Javi se Ivani" / "Message Ivana". */
export function useContactLabel() {
  const { lang } = useContext(LangContext);
  return (name: string) => translate(lang, 'parcel.contact', { name: dative(name, lang) });
}

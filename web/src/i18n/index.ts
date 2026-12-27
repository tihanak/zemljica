import { createContext, useCallback, useContext } from 'react';
import { hr, type MessageKey } from './hr';
import { en } from './en';
import { isEnglish, locale, type Lang } from './locale';

export { isEnglish, locale, type Lang };
export { landUseName } from './landUse';
const dicts: Record<Lang, Record<MessageKey, string>> = { hr, en };

export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'hr', setLang: () => {} });

export function useT() {
  const { lang } = useContext(LangContext);
  return useCallback((key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
}

/** "139.000 €" na hrvatskom, "€139,000" na engleskom. */
export function fmtEur(n: number, digits = 0) {
  const x = new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(n);
  return isEnglish() ? `€${x}` : `${x} €`;
}
export const fmtArea = (n: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n) + ' m²';
export const fmtDate = (d: string | Date) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: isEnglish() ? 'short' : 'numeric', year: 'numeric' }).format(new Date(d));

/** Hrvatska množina: 1 igralište, 2 igrališta, 5 igrališta, 21 igralište. Engleski ima samo jedninu i množinu. */
export function plural<K>(n: number, one: K, few: K, many: K): K {
  if (isEnglish()) return n === 1 ? one : many;
  const d = n % 10, h = n % 100;
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 10 || h > 20) ? few : many;
}

/** Tuđe riječi u navodnicima jezika aplikacije. */
export const quoted = (s: string) => (isEnglish() ? `“${s}”` : `„${s}”`);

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

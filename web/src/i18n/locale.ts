/** Trenutačni jezik izvan Reacta: oblik brojeva i datuma, nazivi iz katastra i tekstovi poslužitelja. */
export type Lang = 'hr' | 'en';
const KEY = 'zemljica.lang';

const isLang = (x: unknown): x is Lang => x === 'hr' || x === 'en';
/** Poveznica s ?lang=en (npr. podijeljeni oglas) otvara aplikaciju na engleskom; inače vrijedi zadnji izbor. */
function initial(): Lang {
  try {
    const url = new URL(location.href), asked = url.searchParams.get('lang');
    if (isLang(asked)) {
      // jezik vrijedi od otvaranja; u adresi ne ostaje, da osvježavanje ne poništi kasniji izbor
      url.searchParams.delete('lang');
      history.replaceState(history.state, '', url);
      localStorage.setItem(KEY, asked);
      return asked;
    }
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) return saved;
  } catch { /* bez pohrane i bez adrese: hrvatski */ }
  return 'hr';
}

let lang: Lang = initial();
export const currentLang = () => lang;
export const isEnglish = () => lang === 'en';
export const locale = () => (lang === 'en' ? 'en-GB' : 'hr-HR');
export function rememberLang(l: Lang) {
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* vrijedi do zatvaranja */ }
}

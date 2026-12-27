import type { Lang } from './i18n/locale';
const HOME = { color: '#D4342C', text: '#FFFFFF', mark: '#D4342C' } as const;
const WORK = { color: '#2B5FA8', text: '#FFFFFF', mark: '#2B5FA8' } as const;

/**
 * Brend na jednom mjestu: ime, boje, fontovi, početni prikaz karte.
 * Smjer "Polja": boja govori kakva je zemlja. Oglas, poruka i oznaka na karti preuzimaju
 * boju svoje zemlje, a sve ostalo je bijelo i tinta.
 * Boje se u CSS prenose kao varijable (--ink, --head ...).
 * Znak, natpis i slogan su crteži u public/logo/, pa ne ovise o fontu ni o veličini teksta na uređaju.
 */
export const brand = {
  name: 'zemljica',
  slogan: 'Stavi šapu na svoju zemljicu',
  /** Engleska verzija ima svoje ime i slogan; natpisi su u public/logo/*-en.svg. */
  english: { name: 'Kinland', slogan: 'Get your paws on your own land' },
  tagline: 'Zemljice na prodaju izravno od provjerenih vlasnika',
  colors: {
    ink: '#12222E',    // tekst, glavni gumb, obrub odabrane čestice
    head: '#17384F',   // zaglavlje s logom
    headText: '#F1E9D8', // natpis i ikone u zaglavlju
    headSoft: '#CDD5D9', // sporedni tekst u zaglavlju
    white: '#FFFFFF',  // čestice koje nisu na prodaju, podloga
    soft: '#55646E',   // sporedni tekst na bijelom
    road: '#E5E9EB',   // isključena vrsta zemlje, mirne plohe
    path: '#DDE2E4',   // ceste i putovi na karti
    hedge: '#C0C9CE',  // međa na karti
    off: '#EDEFF0',    // zemljica izvan odabrane vrste
    sea: '#BAD8E4',    // voda na karti
    alert: '#D4342C',
  },
  /** Vrste zemlje i nekretnina: boja plohe, boja teksta na njoj i boja uzorka (redovi loze, krošnje, brazde). */
  land: {
    maslinik: { color: '#A9BF3A', text: '#12222E', mark: '#8DA325' },
    vocnjak: { color: '#A9BF3A', text: '#12222E', mark: '#8DA325' },
    vinograd: { color: '#8C1F56', text: '#FFFFFF', mark: '#A8447A' },
    oranica: { color: '#FFC91F', text: '#12222E', mark: '#E6AE00' },
    livada: { color: '#3DBB74', text: '#12222E', mark: '#25985A' },
    suma: { color: '#0F6A50', text: '#FFFFFF', mark: '#23836A' },
    // nekretnine imaju samo dvije boje: crvena je dom, plava je posao i parkiranje
    kuca: HOME, stan: HOME, vikendica: HOME, stara: HOME, imanje: HOME,
    poslovni: WORK, hala: WORK, turizam: WORK, zgrada: WORK, garaza: WORK,
  },
  fonts: {
    sans: "'Sofia Sans', system-ui, sans-serif",
    display: "'Sofia Sans Extra Condensed', 'Arial Narrow', sans-serif",
  },
  /** Početni prikaz karte (pilot: Varaždin) */
  defaultView: { lng: 16.3366, lat: 46.3057, zoom: 15.5 },
  /**
   * Podloga ispod katastra. null = karta se crta samo iz katastra (ceste i voda
   * iz načina uporabe), što je i izgled iz dizajna. Može se dodati rasterska podloga.
   */
  basemap: null as null | { tiles: string[]; attribution: string },
} as const;

export function applyBrand() {
  const r = document.documentElement.style;
  for (const [k, v] of Object.entries(brand.colors)) r.setProperty(`--${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`, v);
  r.setProperty('--font-sans', brand.fonts.sans);
  r.setProperty('--font-display', brand.fonts.display);
}

/** Ime i slogan na jeziku aplikacije. */
export const nameIn = (lang: Lang) => (lang === 'en' ? brand.english : brand);
export function applyLang(lang: Lang) {
  document.documentElement.lang = lang;
  document.title = nameIn(lang).name;
}

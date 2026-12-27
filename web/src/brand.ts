/**
 * Brend na jednom mjestu: ime, boje, fontovi, početni prikaz karte.
 * Smjer "Polja": boja govori kakva je zemlja. Oglas, poruka i oznaka na karti preuzimaju
 * boju svoje zemlje, a sve ostalo je bijelo i tinta.
 * Boje se u CSS prenose kao varijable (--ink, --pine ...).
 */
export const brand = {
  name: 'zemljica',
  byline: 'by Landkin',
  tagline: 'Zemljice na prodaju izravno od provjerenih vlasnika',
  colors: {
    ink: '#10291F',    // tekst, glavni gumb, obrub odabrane čestice
    pine: '#0B3D2E',   // zaglavlje s logom
    pineSoft: '#C9DCD2', // sporedni tekst u zaglavlju
    white: '#FFFFFF',  // čestice koje nisu na prodaju, podloga
    soft: '#5B6B62',   // sporedni tekst na bijelom
    road: '#E3EBDC',   // isključena vrsta zemlje, mirne plohe
    path: '#DBE6D3',   // ceste i putovi na karti
    hedge: '#C3CFBE',  // međa na karti
    off: '#ECEEE6',    // zemljica izvan odabrane vrste
    sea: '#AEE0F0',    // voda na karti
    alert: '#D4342C',
  },
  /** Vrste zemlje: boja plohe, boja teksta na njoj i boja uzorka (redovi loze, krošnje, brazde). */
  land: {
    maslinik: { color: '#A9BF3A', text: '#10291F', mark: '#8DA325' },
    vocnjak: { color: '#A9BF3A', text: '#10291F', mark: '#8DA325' },
    vinograd: { color: '#8C1F56', text: '#FFFFFF', mark: '#A8447A' },
    oranica: { color: '#FFC91F', text: '#10291F', mark: '#E6AE00' },
    livada: { color: '#3DBB74', text: '#10291F', mark: '#25985A' },
    suma: { color: '#0F6A50', text: '#FFFFFF', mark: '#23836A' },
    kuca: { color: '#D4342C', text: '#FFFFFF', mark: '#D4342C' },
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
  document.title = `${brand.name} ${brand.byline}`;
}

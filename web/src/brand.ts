/**
 * Brend na jednom mjestu: ime, boje, fontovi, početni prikaz karte.
 * Smjer "Zemljica · spojeno" (B obitelj): žar + noć, maslina, breskva, tirkiz.
 * Boje se u CSS prenose kao varijable (--night, --ember ...).
 */
export const brand = {
  name: 'zemljica',
  byline: 'by Landkin',
  tagline: 'Zemljice na prodaju izravno od provjerenih vlasnika',
  colors: {
    night: '#14213D',     // tekst, trake, noć
    nightSoft: '#26355A',
    ember: '#FF5A36',     // žar: "na prodaju", glavni gumbi
    emberSoft: '#FF8A6B',
    emberDeep: '#C2361A', // rukopis na bijelom
    peach: '#FFE1D6',
    olive: '#E4E9D2',     // teren na karti
    paper: '#F1F4E6',     // obične čestice
    teal: '#0E7C7B',
    sea: '#7CC6C4',       // voda na karti
    seaSoft: '#D5EFEE',
    white: '#FFFFFF',
    muted: '#4A5570',     // sekundarni tekst na bijelom
    mutedLight: '#D8DCE6',// sekundarni tekst na noći
    line: '#D6DAE5',
    gps: '#14213D',
  },
  fonts: {
    sans: "'Bricolage Grotesque', system-ui, sans-serif",
    hand: "Caveat, 'Comic Sans MS', cursive",
    mono: "'Bricolage Grotesque', system-ui, sans-serif", // Zemljica 2: bez mono pisma, brojke poravnate (tabular-nums)
  },
  /** Početni prikaz karte (pilot: Varaždin) */
  defaultView: { lng: 16.3366, lat: 46.3057, zoom: 15.5 },
  /**
   * Podloga ispod katastra. null = karta se crta samo iz katastra (ceste, voda i šume
   * iz načina uporabe), što je i izgled iz dizajna. Može se dodati rasterska podloga.
   */
  basemap: null as null | { tiles: string[]; attribution: string },
} as const;

export function applyBrand() {
  const r = document.documentElement.style;
  for (const [k, v] of Object.entries(brand.colors)) r.setProperty(`--${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`, v);
  r.setProperty('--font-sans', brand.fonts.sans);
  r.setProperty('--font-hand', brand.fonts.hand);
  r.setProperty('--font-mono', brand.fonts.mono);
  document.title = `${brand.name} ${brand.byline}`;
}

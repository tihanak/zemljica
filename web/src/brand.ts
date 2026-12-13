/**
 * Brend na jednom mjestu: ime, slogan, boje i fontovi.
 * Kad analiza tržišta odluči ime i izgled, mijenja se samo ova datoteka
 * (+ ikone u web/public). Boje se u CSS prenose kao varijable (--ink, --lime ...).
 */
export const brand = {
  name: 'Zemljica',
  tagline: 'Katastarske čestice na prodaju izravno od provjerenih vlasnika',
  colors: {
    ink: '#101A14',      // tinta: tekst, trake, gumbi
    lime: '#C6F23A',     // jedini signal: "na prodaju"
    ground: '#E6EBE0',   // teren / pozadina
    paper: '#F7F9F3',    // kartice
    sea: '#B9D3D3',
    coral: '#FF6B4A',    // nepročitano, greške
    muted: '#A9B5AC',    // sekundarni tekst na tamnom
    mutedDark: '#4B5A50',// sekundarni tekst na svijetlom
    line: '#33443A',
    gps: '#2B59FF',
  },
  fonts: {
    sans: "Archivo, system-ui, sans-serif",
    mono: "'IBM Plex Mono', ui-monospace, monospace",
  },
  /** Početni prikaz karte (pilot: Varaždin) */
  defaultView: { lng: 16.3366, lat: 46.3057, zoom: 15 },
  /** Podloga karte. Za produkciju: MapTiler/satelit ili DGU DOF (provjeriti uvjete). */
  basemap: {
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  },
} as const;

export function applyBrand() {
  const r = document.documentElement.style;
  for (const [k, v] of Object.entries(brand.colors)) r.setProperty(`--${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`, v);
  r.setProperty('--font-sans', brand.fonts.sans);
  r.setProperty('--font-mono', brand.fonts.mono);
  document.title = brand.name;
}

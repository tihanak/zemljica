/**
 * Dnevno svjetlo (prema Ivanovoj Zemljici): izlazak i zalazak Sunca nad otvorenim horizontom,
 * po lokalnom vremenu. Bez brda, zgrada i vremena. Formule NOAA (točnost oko minute).
 */
const rad = Math.PI / 180;

export interface SunDay { sunrise: Date | null; sunset: Date | null; hours: number; noonAltitude: number }

export function sunDay(lat: number, lng: number, date: Date): SunDay {
  const start = Date.UTC(date.getFullYear(), 0, 1);
  const day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000) + 1;
  const g = ((2 * Math.PI) / 365) * (day - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const noonUtcMin = 720 - 4 * lng - eq;
  const noonAltitude = 90 - Math.abs(lat - decl / rad);
  const cosH = (Math.cos(90.833 * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
  const midnight = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  if (cosH > 1) return { sunrise: null, sunset: null, hours: 0, noonAltitude };
  if (cosH < -1) return { sunrise: null, sunset: null, hours: 24, noonAltitude };
  const h = Math.acos(cosH) / rad;
  const rise = new Date(midnight + (noonUtcMin - 4 * h) * 60000);
  const set = new Date(midnight + (noonUtcMin + 4 * h) * 60000);
  return { sunrise: rise, sunset: set, hours: (8 * h) / 60, noonAltitude };
}

/** Datum za dan u godini (1–365). */
export const dateOfDay = (day: number, year = new Date().getFullYear()) => new Date(year, 0, day);
export const dayOfYear = (d = new Date()) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 86400000) + 1;

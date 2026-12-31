/**
 * Solarni paneli na krovu: proizvodnja iz mjesečnog zračenja (ERA5) i okvirna isplativost za kućanstvo.
 * Zračenje na nagnutu plohu: Liu i Jordan s Erbsovim udjelom raspršenog i satnom raspodjelom Collares-Pereira i Rabl.
 * Provjereno prema PVGIS-u (api/test/solar.test.ts), odstupanje oko 5 %, u Gorskom kotaru do 10 %.
 */
const rad = Math.PI / 180;
/** Prosječni dan mjeseca (Klein) i broj dana. */
const MID = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Strana krova: otklon od juga u stupnjevima. */
export const ROOFS = { S: 0, SE: 45, E: 90, N: 180 } as const;
export type Roof = keyof typeof ROOFS;
export const TILT = 30;

/** kWh/m² na nagnutoj plohi po mjesecima; `ghi` je kWh/m² na vodoravnoj. */
export function onRoof(ghi: number[], lat: number, azimuth: number, tilt = TILT): number[] {
  const f = lat * rad, b = tilt * rad, a = azimuth * rad;
  return ghi.map((month, i) => {
    const n = MID[i], H = month / DAYS[i];
    const d = 23.45 * rad * Math.sin((360 / 365) * (284 + n) * rad);
    const ws = Math.acos(-Math.tan(f) * Math.tan(d));
    const H0 = (24 / Math.PI) * 1.367 * (1 + 0.033 * Math.cos((360 / 365) * n * rad)) * (Math.cos(f) * Math.cos(d) * Math.sin(ws) + ws * Math.sin(f) * Math.sin(d));
    const k = Math.min(0.8, H / H0);
    const share = ws <= 81.4 * rad ? 1.391 - 3.56 * k + 4.189 * k ** 2 - 2.137 * k ** 3 : 1.311 - 3.022 * k + 3.427 * k ** 2 - 1.821 * k ** 3;
    const pa = 0.409 + 0.5016 * Math.sin(ws - 60 * rad), pb = 0.6609 - 0.4767 * Math.sin(ws - 60 * rad);
    let sum = 0;
    const step = 5 * rad; // 20 minuta
    for (let w = -ws + step / 2; w < ws; w += step) {
      const cz = Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.cos(w);
      if (cz <= 0.02) continue;
      const rd = ((Math.PI / 24) * (Math.cos(w) - Math.cos(ws))) / (Math.sin(ws) - ws * Math.cos(ws)), hours = step / (15 * rad);
      const G = H * rd * (pa + pb * Math.cos(w)) * hours, D = Math.min(G, H * share * rd * hours);
      // smjer Sunca: jug = os x, zapad = os y
      const sx = Math.cos(d) * Math.cos(w) * Math.sin(f) - Math.sin(d) * Math.cos(f), sy = Math.cos(d) * Math.sin(w);
      const ci = Math.max(0, cz * Math.cos(b) + Math.sin(b) * (sx * Math.cos(a) + sy * Math.sin(a)));
      sum += ((G - D) * ci) / cz + (D * (1 + Math.cos(b))) / 2 + (0.2 * G * (1 - Math.cos(b))) / 2;
    }
    return sum * DAYS[i];
  });
}

/** kWh po kW panela po mjesecima: gubici sustava 14 % (kao PVGIS), odsjaj 3 % i zagrijavanje panela. */
export function yieldPerKw(ghi: number[], temp: number[], lat: number, roof: Roof): number[] {
  return onRoof(ghi, lat, ROOFS[roof]).map((h, i) => h * 0.86 * 0.97 * (1 - 0.0038 * Math.max(-10, temp[i] - 1)));
}

/** Tržišne cijene za kućanstvo, ključ u ruke, bez baterije i s PDV-om od 0 % (8. 12. 2026.). */
const PRICES: [number, number, number][] = [[3, 3500, 4500], [4, 4200, 5300], [5, 4700, 6000], [6, 5500, 7000], [7, 6300, 8000], [8, 7000, 9000], [10, 7500, 10000]];
export const SIZES = PRICES.map(([kw]) => kw);
export const priceRange = (kw: number) => { const p = PRICES.find(([k]) => k === kw)!; return [p[1], p[2]] as const; };
/** Krov u m² po kW na kosom krovu. */
export const ROOF_M2 = 4.8;
/** Struja u plavom modelu s mrežarinom, naknadom i PDV-om, i sama energija bez njih (EUR/kWh, do 31. 3. 2027.). */
export const GRID_PRICE = 0.177;
export const ENERGY_PRICE = 0.0913;

/**
 * Udio vlastite proizvodnje koji kuća odmah potroši, bez baterije: oko 30 % kad je 1 kW panela na 1.000 kWh potrošnje
 * (HTW Berlin, Weniger 2014.). Koliko udio pada s većom elektranom naša je procjena.
 */
export const selfShare = (kw: number, use: number) => Math.min(0.8, 0.3 * (kw / (use / 1000)) ** -0.75);

export interface Payback { made: number; own: number; sold: number; saving: number; price: readonly [number, number]; years: readonly [number, number] }
/** Obračun po mjesecima (Zakon o OIE, čl. 51.): višak se plaća 0,9 × cijena energije, a manje kad se preda više nego što se preuzme. */
export function payback(perKw: number[], kw: number, use: number): Payback {
  const share = selfShare(kw, use);
  let own = 0, sold = 0, saving = 0;
  for (const y of perKw) {
    const made = y * kw, mine = Math.min(made * share, (use / 12) * 0.8), out = made - mine, bought = use / 12 - mine;
    own += mine; sold += out;
    saving += mine * GRID_PRICE + out * 0.9 * ENERGY_PRICE * Math.min(1, bought / out);
  }
  const price = priceRange(kw);
  return { made: own + sold, own, sold, saving, price, years: [price[0] / saving, price[1] / saving] };
}

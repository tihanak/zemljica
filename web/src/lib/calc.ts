/** Računice za kalkulatore. Izvori i datum provjere ispisuju se uz rezultat (content/guides.ts). */

/** Porez na promet nekretnina: 3 % tržišne vrijednosti (Zakon NN 115/16, 106/18). */
export const TRANSFER_TAX = 0.03;
/** Opća stopa PDV-a, kad prodaja nekretnine ide uz PDV umjesto poreza na promet. */
export const VAT = 0.25;

const cents = (n: number) => Math.round(n * 100) / 100;

/** Kupnja: uz PDV je upisana cijena bez PDV-a. */
export function buyTax(price: number, vat: boolean) {
  const tax = cents(price * (vat ? VAT : TRANSFER_TAX));
  return { tax, total: cents(price + tax) };
}

/** Zamjena: svaka strana plaća porez na vrijednost onoga što dobiva; razlika u vrijednosti dogovara se zasebno. */
export function exchangeTax(get: number, give: number) {
  return { mine: cents(get * TRANSFER_TAX), theirs: cents(give * TRANSFER_TAX), difference: cents(get - give) };
}

/** Najveća tlocrtna i ukupna bruto površina iz koeficijenata plana. `floors` je omjer kis / kig. */
export function buildLimits(area: number, kig?: number, kis?: number) {
  const footprint = kig != null ? area * kig : null, gross = kis != null ? area * kis : null;
  return { footprint, free: footprint != null ? area - footprint : null, gross, floors: kig && kis ? kis / kig : null };
}

/** Koeficijent iz plana: "0,3" ili "0.3". Ovdje nema razdjelnika tisućica. */
export function readCoefficient(raw: string): number | undefined {
  const s = raw.trim().replace(',', '.');
  return /^\d+(\.\d*)?$|^\.\d+$/.test(s) ? Number(s) : undefined;
}

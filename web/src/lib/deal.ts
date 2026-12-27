/** Prodaja ili najam (kod zemljišta zakup): kako se piše cijena i koji uvjeti idu uz nju. Ista pravila su u api/src/lib/land.ts. */
import { fmtDate, fmtEur } from '../i18n';
import type { MessageKey } from '../i18n/hr';
import { isLand, type LandType } from './land';

export type Deal = 'prodaja' | 'najam';
export const DEALS: Deal[] = ['prodaja', 'najam'];
export interface Rent { deposit_eur?: number; available_from?: string; min_months?: number }
/** Godišnji zakup male čestice može biti i nekoliko eura. */
export const MIN_PRICE: Record<Deal, number> = { prodaja: 100, najam: 1 };

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
/** Ono po čemu se zna kako ispisati cijenu: ponuda i vrsta. */
export interface Offered { deal?: Deal | null; land_type?: LandType | string | null }
export const isRent = (x: Offered) => x.deal === 'najam';
/** Zemljište se daje u zakup na godinu, a sve ostalo iznajmljuje na mjesec. */
const yearly = (x: Offered) => isLand(x.land_type as LandType);

/** "139.000 €", "650 €/mj." ili "300 €/god."; `long` piše cijelu riječ. */
export function priceOf(n: number, x: Offered, t: T, long = false) {
  if (!isRent(x)) return fmtEur(n);
  return t(yearly(x) ? (long ? 'rent.yearLong' : 'rent.year') : long ? 'rent.monthLong' : 'rent.month', { price: fmtEur(n) });
}
const digits = (v: number, max: number) => v.toLocaleString('hr-HR', { maximumFractionDigits: v < 10 ? max : 0 });
/** Cijena po kvadratu, a godišnji zakup zemljišta po hektaru (po kvadratu bi bio nekoliko centi). */
export function unitPrice(perM2: number, x: Offered, t: T) {
  if (!isRent(x)) return `${digits(perM2, 2)} €/m²`;
  return yearly(x) ? t('rent.year', { price: `${digits(perM2 * 10_000, 0)} €/ha` }) : t('rent.month', { price: `${digits(perM2, 2)} €/m²` });
}

/** Ključ teksta za ponudu: prodaja, najam nekretnine ili zakup zemljišta. */
export const dealKey = <A extends MessageKey, B extends MessageKey, C extends MessageKey>(x: Offered, sale: A, rent: B, lease: C): A | B | C => (!isRent(x) ? sale : yearly(x) ? lease : rent);

/** Uvjeti najma za ispis u oglasu. */
export function rentFacts(r: Rent | undefined, x: Offered, t: T): [MessageKey, string][] {
  const out: [MessageKey, string][] = [];
  if (!r) return out;
  if (r.available_from) out.push(['rent.from', new Date(r.available_from) <= new Date() ? t('rent.now') : fmtDate(r.available_from)]);
  if (r.deposit_eur != null) out.push(['rent.deposit', r.deposit_eur ? fmtEur(r.deposit_eur) : t('rent.noDeposit')]);
  if (r.min_months) out.push(['rent.min', yearly(x) && r.min_months % 12 === 0 ? t('rent.years', { n: r.min_months / 12 }) : t('rent.months', { n: r.min_months })]);
  return out;
}

export interface RentDraft { deposit: string; from: string; min: string }
export const rentDraft = (r?: Rent, type?: LandType): RentDraft => ({
  deposit: r?.deposit_eur != null ? String(r.deposit_eur) : '', from: r?.available_from ?? '',
  min: r?.min_months ? String(type && isLand(type) ? Math.round(r.min_months / 12) : r.min_months) : '',
});
/** Najkraće trajanje se kod zemljišta upisuje u godinama, a kod nekretnina u mjesecima. */
export function fromRentDraft(d: RentDraft, type: LandType): Rent {
  const min = Number(d.min) * (isLand(type) ? 12 : 1);
  return { ...(d.deposit !== '' && { deposit_eur: Number(d.deposit) }), ...(d.from && { available_from: d.from }), ...(min > 0 && { min_months: min }) };
}

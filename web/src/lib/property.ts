/**
 * Podaci o nekretnini: koja polja ima koja vrsta, i kako se ispisuju.
 * Iste vrijednosti provjerava poslužitelj (Property u api/src/lib/land.ts).
 */
import { isEnglish, locale } from '../i18n';
import type { MessageKey } from '../i18n/hr';
import { isLand, isUnit, type LandType } from './land';

export interface Property {
  living_m2?: number; rooms?: number; floor?: number; floors?: number; baths?: number; units?: number; beds?: number; parking?: number; height_m?: number; year?: number;
  condition?: string; energy?: string; heating?: string; papers?: string; use?: string; spot?: string; extras?: string[];
}
export type PropertyKey = keyof Property;

export const OPTIONS = {
  condition: ['novo', 'useljivo', 'obnova', 'rusevina', 'gradnja'],
  energy: ['A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'izuzeto'],
  heating: ['plin', 'struja', 'drva', 'toplana', 'dizalica', 'nema'],
  papers: ['uporabna', 'gradevinska', 'legalizirano', 'prije1968', 'nema'],
  use: ['ured', 'trgovina', 'ugostiteljstvo', 'ordinacija', 'radionica', 'ostalo'],
  spot: ['garaza', 'mjesto', 'parking'],
} as const;
export type OptionKey = keyof typeof OPTIONS;
export const isOption = (k: PropertyKey): k is OptionKey => k in OPTIONS;

type Realty = Exclude<LandType, 'maslinik' | 'vocnjak' | 'vinograd' | 'oranica' | 'livada' | 'suma'>;
/** Polja po vrsti, redom kao u obrascu i oglasu. */
const FIELDS: Record<Realty, PropertyKey[]> = {
  kuca: ['living_m2', 'rooms', 'baths', 'floors', 'year', 'condition', 'energy', 'heating', 'parking', 'papers', 'extras'],
  stan: ['living_m2', 'rooms', 'floor', 'floors', 'baths', 'year', 'condition', 'energy', 'heating', 'parking', 'papers', 'extras'],
  vikendica: ['living_m2', 'rooms', 'baths', 'year', 'condition', 'energy', 'heating', 'parking', 'papers', 'extras'],
  stara: ['living_m2', 'floors', 'rooms', 'year', 'condition', 'energy', 'papers', 'extras'],
  imanje: ['living_m2', 'rooms', 'baths', 'year', 'condition', 'energy', 'heating', 'papers', 'extras'],
  poslovni: ['living_m2', 'use', 'floor', 'floors', 'year', 'condition', 'energy', 'heating', 'parking', 'papers', 'extras'],
  hala: ['living_m2', 'height_m', 'year', 'condition', 'energy', 'heating', 'parking', 'papers', 'extras'],
  turizam: ['living_m2', 'units', 'beds', 'year', 'condition', 'energy', 'parking', 'papers', 'extras'],
  zgrada: ['living_m2', 'units', 'floors', 'year', 'condition', 'energy', 'heating', 'parking', 'papers', 'extras'],
  garaza: ['living_m2', 'spot', 'floor', 'height_m', 'extras'],
};
const EXTRAS: Record<Realty, string[]> = {
  kuca: ['terasa', 'balkon', 'vrt', 'bazen', 'spremiste', 'klima', 'more', 'struja', 'voda', 'kanalizacija'],
  stan: ['lift', 'balkon', 'terasa', 'vrt', 'spremiste', 'klima', 'more'],
  vikendica: ['terasa', 'vrt', 'bazen', 'more', 'struja', 'voda', 'kanalizacija', 'pristup'],
  stara: ['terasa', 'vrt', 'more', 'struja', 'voda', 'kanalizacija', 'pristup'],
  imanje: ['vrt', 'terasa', 'spremiste', 'more', 'struja', 'voda', 'kanalizacija', 'pristup'],
  poslovni: ['izlog', 'lift', 'klima', 'spremiste', 'terasa', 'pristup'],
  hala: ['rampa', 'pristup', 'spremiste', 'klima', 'struja', 'voda', 'kanalizacija'],
  turizam: ['bazen', 'more', 'terasa', 'vrt', 'lift', 'klima'],
  zgrada: ['lift', 'izlog', 'vrt', 'spremiste', 'klima'],
  garaza: ['struja', 'voda', 'spremiste'],
};
export const fieldsOf = (t: LandType): PropertyKey[] => (isLand(t) ? [] : FIELDS[t as Realty]);
export const extrasOf = (t: LandType): string[] => (isLand(t) ? [] : EXTRAS[t as Realty]);
/** Oglas za prodaju, najam i zakup po zakonu mora imati energetski razred (garaže i zemljišta nemaju certifikat). */
export const needsEnergy = (t: LandType) => fieldsOf(t).includes('energy');
/** Kuće i stanovi imaju stambenu površinu, a ostalo korisnu. */
export const areaKey = (t: LandType): MessageKey => (['kuca', 'stan', 'vikendica', 'stara', 'imanje'].includes(t) ? 'prop.living' : 'prop.usable');

export type PropertyDraft = Partial<Record<Exclude<PropertyKey, 'extras'>, string>> & { extras?: string[] };
export const toDraft = (p: Property | undefined): PropertyDraft =>
  Object.fromEntries(Object.entries(p ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v : String(v).replace('.', ',')])) as PropertyDraft;
/** Upisane vrijednosti kao brojevi, samo polja koja ta vrsta ima. */
export function fromDraft(d: PropertyDraft, type: LandType): Property {
  const out: Record<string, unknown> = {};
  for (const k of fieldsOf(type)) {
    if (k === 'extras') { const xs = (d.extras ?? []).filter((x) => extrasOf(type).includes(x)); if (xs.length) out.extras = xs; continue; }
    const v = d[k]?.trim();
    if (!v) continue;
    if (isOption(k)) out[k] = v;
    else { const n = Number(v.replace(',', '.')); if (Number.isFinite(n)) out[k] = n; }
  }
  return out as Property;
}

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
const num = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });
export const floorText = (n: number, t: T) => (n < 0 ? t('prop.basement') : n === 0 ? t('prop.ground') : t('prop.floorN', { n }));
/** Vrijednost polja za ispis u oglasu. */
export function propertyText(p: Property, k: PropertyKey, t: T): string | null {
  const v = p[k];
  if (v == null || v === '' || Array.isArray(v)) return null;
  if (k === 'living_m2') return `${num(v as number)} m²`;
  if (k === 'height_m') return `${num(v as number)} m`;
  if (k === 'floor') return floorText(v as number, t);
  if (k === 'year') return isEnglish() ? String(v) : `${v}.`;
  if (k === 'energy') return v === 'izuzeto' ? t('prop.energy.izuzeto') : String(v);
  if (isOption(k)) return t(`prop.${k}.${v}` as MessageKey);
  return num(v as number);
}
/** Kratak opis: "62 m², 3 sobe, 2. kat". */
export function propertyLine(p: Property | undefined, t: T): string {
  if (!p) return '';
  const n = p.rooms;
  return [p.living_m2 != null && `${num(p.living_m2)} m²`,
    n != null && t(Number.isInteger(n) && n % 10 === 1 && n % 100 !== 11 ? 'prop.roomsShort.one' : (n % 10 >= 2 && n % 10 < 5 && (n < 10 || n > 20)) || !Number.isInteger(n) ? 'prop.roomsShort.few' : 'prop.roomsShort.many', { n: num(n) }),
    p.floor != null && floorText(p.floor, t).toLowerCase()].filter(Boolean).join(', ');
}
/** Površina po kojoj se računa cijena kvadrata. */
export const priceArea = (type: LandType, p: Property | undefined, parcel: number) => (isUnit(type) ? p?.living_m2 ?? null : p?.living_m2 ?? parcel);

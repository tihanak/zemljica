/**
 * Oznaka „Potpuni podaci": je li vlasnik ispunio sve što kupca zanima.
 * Računa se samo iz javnog sadržaja oglasa, pa kupac i vlasnik vide isto. Ne govori ništa o provjeri vlasništva.
 */
import type { MessageKey } from '../i18n/hr';
import type { ParcelListing } from './api';
import { isLand, isUnit } from './land';
import { fieldsOf, type PropertyKey } from './property';

/** Dio ekrana oglasa na kojem se stavka ispunjava (id elementa). */
export type Section = 'uredi-tekst' | 'uredi-pricu' | 'uredi-strane' | 'uredi-podatke' | 'uredi-najam';
export interface Item { key: MessageKey; done: boolean; at: Section; n?: number }

export const MIN_DESCRIPTION = 60;
/** Podaci bez kojih kupac mora pitati; ostala polja (kupaonice, parking...) nisu uvjet. */
const FACTS: PropertyKey[] = ['living_m2', 'rooms', 'floor', 'year', 'condition', 'energy', 'heating', 'papers', 'use', 'spot'];

type Source = Pick<ParcelListing, 'land_type' | 'owner_quote' | 'description' | 'photos' | 'sides' | 'property' | 'deal' | 'rent'>;

export function completeness(l: Source): { items: Item[]; done: number; full: boolean } {
  const land = isLand(l.land_type), photos = land || l.land_type === 'garaza' ? 1 : 3;
  const items: Item[] = [
    { key: 'full.quote', done: !!l.owner_quote?.trim(), at: 'uredi-pricu' },
    { key: 'full.desc', done: l.description.trim().length >= MIN_DESCRIPTION, at: 'uredi-tekst', n: MIN_DESCRIPTION },
    { key: photos === 1 ? 'full.photo' : 'full.photos', done: l.photos.length >= photos, at: 'uredi-pricu', n: photos },
  ];
  // zemljište kupac upoznaje po stranama međe, a zgradu po podacima o njoj
  if (land) items.push({ key: 'full.sides', done: l.sides.filter((s) => s.text.trim()).length >= Math.min(3, l.sides.length || 3), at: 'uredi-strane' });
  else items.push({ key: isUnit(l.land_type) ? 'full.factsUnit' : 'full.facts', done: fieldsOf(l.land_type).filter((k) => FACTS.includes(k)).every((k) => l.property[k] != null), at: 'uredi-podatke' });
  if (l.deal === 'najam') items.push({ key: 'full.rent', done: !!l.rent.available_from && l.rent.deposit_eur != null, at: 'uredi-najam' });
  const done = items.filter((x) => x.done).length;
  return { items, done, full: done === items.length };
}

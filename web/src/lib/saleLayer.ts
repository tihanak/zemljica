/** Zemljice na prodaju ili za najam kao slojevi karte: ploha u boji zemlje, uzorak i mjesto cijene. */
import { fmtEur } from '../i18n';
import type { LiveListing } from './api';
import { DOT_RADIUS, frameAt, isUnit, labelFit, marksOf, markWidth, polygonsOf, plan, type Rings } from './land';
import { brand } from '../brand';
import type { LandType } from './land';

type FC = GeoJSON.FeatureCollection;
interface Spot { lng: number; lat: number; angle: number; size: number }
/** Oznaka cijene na karti. Stanovi i prostori u istoj zgradi dijele jednu oznaku s najnižom cijenom (garaža samo ako je sama). */
export interface Tag extends Spot { listing: LiveListing; type: LandType; price: number; count: number }
interface Built { marks: GeoJSON.Feature[]; tag: Spot }
const cache = new Map<string, Built>();

/** Stan, prostor ili garaža nije cijela čestica: oboji se samo zgrada u kojoj je. */
const shapeOf = (l: LiveListing) => (isUnit(l.land_type) && l.building) || l.geometry;

/** Uzorak se računa jednom po oglasu (oblik i vrsta se rijetko mijenjaju). */
function build(l: LiveListing): Built {
  const key = `${l.id}:${l.land_type}:${l.parcel_ids.join()}:${l.price_eur}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const marks: GeoJSON.Feature[] = [];
  const color = brand.land[l.land_type].mark;
  for (const poly of polygonsOf(l.geometry)) {
    const f = frameAt(poly[0][0][0], poly[0][0][1]);
    const rings = poly.map((r) => r.slice(0, -1).map(f.to)) as Rings;
    const m = marksOf(rings, l.land_type);
    const add = (geometry: GeoJSON.Geometry, size: number) => marks.push({ type: 'Feature', geometry, properties: { color, m: size * m.scale } });
    if (m.lines.length) add({ type: 'MultiLineString', coordinates: m.lines.map((s) => s.map(f.from)) }, markWidth(l.land_type));
    if (m.dots.length) add({ type: 'MultiPoint', coordinates: m.dots.map(f.from) }, DOT_RADIUS);
    if (m.tris.length) add({ type: 'MultiPolygon', coordinates: m.tris.map((s) => [[...s, s[0]].map(f.from)]) }, 1);
  }
  const { rings, frame } = plan(shapeOf(l));
  const fit = labelFit(rings, `${fmtEur(l.price_eur)}${l.deal === 'najam' ? '/god.' : ''}`.length);
  const [lng, lat] = frame.from(fit.at);
  const out = { marks, tag: { lng, lat, angle: fit.angle, size: fit.size } };
  if (cache.size > 1500) cache.clear();
  cache.set(key, out);
  return out;
}

export function saleData(list: LiveListing[], isOn: (l: LiveListing) => boolean, withMarks: boolean): { fields: FC; marks: FC; tags: Tag[] } {
  const fields: GeoJSON.Feature[] = [], marks: GeoJSON.Feature[] = [], tags: Tag[] = [];
  const paint = (l: LiveListing, on: boolean, unit: boolean) => fields.push({ type: 'Feature', geometry: shapeOf(l),
    properties: { unit, color: on ? brand.land[l.land_type].color : brand.colors.off, line: on ? brand.colors.white : brand.colors.hedge } });
  const houses = new Map<number, LiveListing[]>();
  for (const l of list) {
    if (isUnit(l.land_type)) { houses.set(l.parcel_id, [...(houses.get(l.parcel_id) ?? []), l]); continue; }
    const on = isOn(l);
    paint(l, on, false);
    if (!on) continue;
    const b = build(l);
    tags.push({ ...b.tag, listing: l, type: l.land_type, price: l.price_eur, count: 1 });
    if (withMarks) marks.push(...b.marks);
  }
  for (const units of houses.values()) {
    const on = units.filter(isOn).sort((a, b) => Number(a.land_type === 'garaza') - Number(b.land_type === 'garaza') || a.price_eur - b.price_eur), first = on[0] ?? units[0];
    paint(first, on.length > 0, !!first.building);
    if (on.length) tags.push({ ...build(first).tag, listing: first, type: first.land_type, price: first.price_eur, count: on.length });
  }
  return { fields: { type: 'FeatureCollection', features: fields }, marks: { type: 'FeatureCollection', features: marks }, tags };
}

/** Piksela po metru na zadanoj širini i zumu (MapLibre pločice su 512 px). */
export const pxPerMetre = (lat: number, zoom: number) => (512 * 2 ** zoom) / (40075016.7 * Math.cos((lat * Math.PI) / 180));

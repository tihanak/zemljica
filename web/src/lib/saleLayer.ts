/** Zemljice na prodaju kao slojevi karte: ploha u boji zemlje, uzorak i mjesto cijene. */
import type { LiveListing } from './api';
import { DOT_RADIUS, frameAt, labelFit, marksOf, markWidth, polygonsOf, plan, type Rings } from './land';
import { brand } from '../brand';

type FC = GeoJSON.FeatureCollection;
export interface Tag { id: string; lng: number; lat: number; angle: number; size: number }
interface Built { marks: GeoJSON.Feature[]; tag: Tag }
const cache = new Map<string, Built>();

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
  const { rings, frame } = plan(l.geometry);
  const fit = labelFit(rings, `${l.price_eur.toLocaleString('hr-HR')} €`.length);
  const [lng, lat] = frame.from(fit.at);
  const out = { marks, tag: { id: l.id, lng, lat, angle: fit.angle, size: fit.size } };
  if (cache.size > 1500) cache.clear();
  cache.set(key, out);
  return out;
}

export function saleData(list: LiveListing[], isOn: (l: LiveListing) => boolean, withMarks: boolean): { fields: FC; marks: FC; tags: Map<string, Tag> } {
  const fields: GeoJSON.Feature[] = [], marks: GeoJSON.Feature[] = [], tags = new Map<string, Tag>();
  for (const l of list) {
    const on = isOn(l);
    fields.push({ type: 'Feature', geometry: l.geometry, properties: { color: on ? brand.land[l.land_type].color : brand.colors.off, line: on ? brand.colors.white : brand.colors.hedge } });
    if (!on) continue;
    const b = build(l);
    tags.set(l.id, b.tag);
    if (withMarks) marks.push(...b.marks);
  }
  return { fields: { type: 'FeatureCollection', features: fields }, marks: { type: 'FeatureCollection', features: marks }, tags };
}

/** Piksela po metru na zadanoj širini i zumu (MapLibre pločice su 512 px). */
export const pxPerMetre = (lat: number, zoom: number) => (512 * 2 ** zoom) / (40075016.7 * Math.cos((lat * Math.PI) / 180));

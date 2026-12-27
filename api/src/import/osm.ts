/**
 * OpenStreetMap → sadržaji (škola, vrtić, trgovina, ljekarna, bolnica, čvor autoceste) i cestovna mreža
 * za vrijeme vožnje. Prema Ivanovom build_mobility.py (Geofabrik izvadak za Hrvatsku).
 *
 *   osmium tags-filter croatia-latest.osm.pbf nw/highway nwr/amenity nwr/shop -o hr.osm.pbf
 *   osmium export hr.osm.pbf -f geojsonseq --add-unique-id=type_id -o hr.geojsonseq
 *   npm run import:osm -w api -- hr.geojsonseq 2026-12-11
 *
 * Izvor: © OpenStreetMap suradnici, ODbL 1.0 (navesti u aplikaciji).
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Readable } from 'node:stream';
import { pool, q, tx } from '../db.js';
import { SPEEDS } from '../lib/roads.js';
import { migrate } from '../migrate.js';

const AMENITY = new Set(['school', 'kindergarten', 'pharmacy', 'hospital']);
const SHOPS = new Set(['supermarket', 'convenience', 'grocery', 'greengrocer', 'general']);

/** Udaljenost u metrima (dovoljno točno za kratke dijelove ceste). */
function metres([x1, y1]: number[], [x2, y2]: number[]) {
  const k = Math.cos((((y1 + y2) / 2) * Math.PI) / 180);
  return Math.hypot((x2 - x1) * 111320 * k, (y2 - y1) * 110540);
}

export async function importOsm(stream: Readable, asOf: string) {
  const nodes = new Map<string, number>();
  const nodeXY: number[][] = [];
  const nodeId = (p: number[]) => {
    const k = `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
    let id = nodes.get(k);
    if (id === undefined) { id = nodeXY.length + 1; nodes.set(k, id); nodeXY.push(p); }
    return id;
  };
  const edges: [number, number, number, boolean][] = [];
  const pois: [string, string, string | null, number, number][] = [];
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const raw of rl) {
    const line = raw.replace(/^\x1e/, '').trim();
    if (!line) continue;
    const f = JSON.parse(line) as { id?: string; properties: Record<string, string>; geometry: { type: string; coordinates: any } };
    const t = f.properties ?? {};
    const kind = AMENITY.has(t.amenity) ? t.amenity : SHOPS.has(t.shop) ? 'shop' : t.highway === 'motorway_junction' ? 'junction' : null;
    if (kind) {
      const g = f.geometry;
      const pts: number[][] = g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : [];
      if (pts.length) {
        const x = pts.reduce((s, p) => s + p[0], 0) / pts.length, y = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        pois.push([f.id ?? `p${pois.length}`, kind, t.name || t.brand || t.ref || null, x, y]);
      }
    }
    const speed = SPEEDS[t.highway];
    if (speed && f.geometry.type === 'LineString' && t.area !== 'yes') {
      const c: number[][] = f.geometry.coordinates;
      const back = t.oneway === '-1';
      const oneway = back || t.oneway === 'yes' || t.highway === 'motorway' || t.junction === 'roundabout';
      for (let i = 1; i < c.length; i++) {
        const a = nodeId(c[i - 1]), b = nodeId(c[i]);
        const s = (metres(c[i - 1], c[i]) / 1000 / speed) * 3600;
        edges.push(back ? [b, a, s, true] : [a, b, s, oneway]);
      }
    }
  }
  await tx(async (c) => {
    await c.query('TRUNCATE poi, road_node, road_edge');
    for (let i = 0; i < pois.length; i += 5000) {
      const b = pois.slice(i, i + 5000);
      await c.query(
        `INSERT INTO poi (id, kind, name, geom) SELECT x.id, x.kind, x.name, ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326)
         FROM unnest($1::text[], $2::text[], $3::text[], $4::float8[], $5::float8[]) AS x(id, kind, name, lng, lat) ON CONFLICT (id) DO NOTHING`,
        [b.map((r) => r[0]), b.map((r) => r[1]), b.map((r) => r[2]), b.map((r) => r[3]), b.map((r) => r[4])]);
    }
    for (let i = 0; i < nodeXY.length; i += 20000) {
      const b = nodeXY.slice(i, i + 20000);
      await c.query(
        `INSERT INTO road_node (id, geom) SELECT x.id, ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326)
         FROM unnest($1::bigint[], $2::float8[], $3::float8[]) AS x(id, lng, lat)`,
        [b.map((_, j) => i + j + 1), b.map((p) => p[0]), b.map((p) => p[1])]);
    }
    for (let i = 0; i < edges.length; i += 20000) {
      const b = edges.slice(i, i + 20000);
      await c.query(`INSERT INTO road_edge (source, target, seconds, oneway) SELECT * FROM unnest($1::bigint[], $2::bigint[], $3::real[], $4::bool[])`,
        [b.map((e) => e[0]), b.map((e) => e[1]), b.map((e) => e[2]), b.map((e) => e[3])]);
    }
    await c.query('INSERT INTO osm_snapshot (as_of, pois, edges) VALUES ($1, $2, $3)', [asOf, pois.length, edges.length]);
  });
  return { pois: pois.length, nodes: nodeXY.length, edges: edges.length };
}

async function main() {
  const [file, asOf] = process.argv.slice(2);
  if (!file) throw new Error('Navedi .geojsonseq iz osmium exporta i datum izvatka (GGGG-MM-DD)');
  await migrate();
  console.log(await importOsm(createReadStream(file), asOf ?? new Date().toISOString().slice(0, 10)));
  await q('ANALYZE poi; ANALYZE road_node; ANALYZE road_edge');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}

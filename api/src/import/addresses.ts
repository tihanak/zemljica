/**
 * DGU INSPIRE adrese (tema AD, Registar prostornih jedinica) → tablica address za traženje po adresi.
 * Prema Ivanovom catalog.py: iz svakog ad:Address uzima oznaku (alternativeIdentifier) i točku.
 *
 *   npm run import:addresses -w api -- ./ad.zip          # paket preuzet s DGU ATOM usluge (tema Adrese)
 *   npm run import:addresses -w api -- ./Address.gml
 *
 * Datoteka se čita u komadima (cijela Hrvatska je nekoliko GB GML-a). Koordinate su po zadanom
 * u EPSG:3035 s redoslijedom osi sjever, istok (kao u Ivanovom kodu); srsName u GML-u ima prednost.
 */
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Readable } from 'node:stream';
import { pool, q } from '../db.js';
import { foldText } from '../lib/text.js';
import { migrate } from '../migrate.js';

export interface AddressRow { id: number; label: string; town: string | null; x: number; y: number; srid: number }

const unescape = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');

/** Jedan <wfs:member> s ad:Address → redak, ili null ako nema oznake ili točke. */
export function parseAddress(member: string): AddressRow | null {
  const label = member.match(/<ad:alternativeIdentifier>([^<]+)/)?.[1];
  const pos = member.match(/<gml:pos[^>]*>([^<]+)/)?.[1];
  const id = member.match(/gml:id="[^"]*?(\d+)"/)?.[1];
  if (!label || !pos || !id) return null;
  const srs = member.match(/srsName="[^"]*?(\d{4,5})"/)?.[1];
  const srid = srs ? Number(srs) : 3035;
  const [a, b] = pos.trim().split(/\s+/).map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  // EPSG:3035 i 4326 u GML-u imaju redoslijed osi sjever/širina pa istok/dužina; 3765 je istok, sjever
  const [x, y] = srid === 3765 ? [a, b] : [b, a];
  const text = unescape(label).trim();
  const town = text.includes(',') ? text.slice(text.lastIndexOf(',') + 1).trim() || null : null;
  return { id: Number(id), label: text, town, x, y, srid };
}

/** Upis u serijama; geometrija se pretvara u WGS84 u bazi. */
export async function insertAddresses(rows: AddressRow[]) {
  if (!rows.length) return;
  await q(
    `INSERT INTO address (id, label, search, town, geom)
     SELECT x.id, x.label, x.search, x.town, ST_Transform(ST_SetSRID(ST_MakePoint(x.x, x.y), x.srid), 4326)
     FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::float8[], $6::float8[], $7::int[]) AS x(id, label, search, town, x, y, srid)
     ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label, search = EXCLUDED.search, town = EXCLUDED.town, geom = EXCLUDED.geom`,
    [rows.map((r) => r.id), rows.map((r) => r.label), rows.map((r) => foldText(r.label)), rows.map((r) => r.town),
      rows.map((r) => r.x), rows.map((r) => r.y), rows.map((r) => r.srid)],
  );
}

export async function importAddressStream(stream: Readable) {
  let rest = '', n = 0;
  let batch: AddressRow[] = [];
  stream.setEncoding('utf8');
  for await (const chunk of stream) {
    const parts = (rest + chunk).split('</wfs:member>');
    rest = parts.pop() ?? '';
    for (const p of parts) {
      if (!p.includes('ad:Address')) continue;
      const r = parseAddress(p);
      if (r) batch.push(r);
      if (batch.length >= 5000) { await insertAddresses(batch); n += batch.length; batch = []; console.log(n, 'adresa'); }
    }
  }
  await insertAddresses(batch);
  return n + batch.length;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Navedi ad.zip ili Address.gml');
  await migrate();
  // zip se čita kroz "unzip -p" da se ne učita cijeli u memoriju
  const stream = file.endsWith('.zip') ? spawn('unzip', ['-p', file, '*.gml']).stdout : createReadStream(file);
  console.log('Uvezeno adresa:', await importAddressStream(stream));
  await q('ANALYZE address');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}

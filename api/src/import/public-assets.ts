/**
 * Registar državne imovine (SRDI) → popis čestica na kojima su kupnja i prodaja isključene.
 * Prema Ivanovim pull_public_assets.py i build_public_assets.py.
 *
 *   npm run import:public-assets -w api                 # preuzmi s srdi.gov.hr za sve uvezene k.o.
 *   npm run import:public-assets -w api -- --file x.json  # iz spremljenog popisa [{ko, kc}]
 *
 * Sprema se samo par (k.o., broj čestice): bez osoba, adresa i cijena. Gleda se samo
 * katastarsko stanje (kt_stanje), nikad adresa, ZK uložak ili broj zgrade.
 * Zapis ne dokazuje vlasništvo, a nepostojanje zapisa ne dokazuje privatno vlasništvo.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { pool, q, tx } from '../db.js';
import { normKo, parseRef } from '../lib/publicAssets.js';
import { migrate } from '../migrate.js';

export const SRDI_API = 'https://srdi.gov.hr/api/nekretnine';
const PAGE = 10000;

export interface Ref { ko: string; kc: string }

/** Jedan upit SRDI-ju (po nazivu k.o.), s predmemorijom na disku da se prekinuti uvoz nastavi. */
async function fetchRefs(query: string, cache: string): Promise<{ refs: Ref[]; count: number }> {
  const file = path.join(cache, createHash('sha256').update(query).digest('hex').slice(0, 20) + '.json.gz');
  try { return JSON.parse(gunzipSync(await readFile(file)).toString()); } catch { /* nije u predmemoriji */ }
  const url = `${SRDI_API}?${new URLSearchParams({ 'page.pageSize': String(PAGE), 'page.pageNum': '1', ...(query ? { search: query } : {}) })}`;
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Zemljica/1.0 (open data index)' } });
      if (res.status === 403 || res.status === 429) {
        await new Promise((r) => setTimeout(r, 1000 * Math.max(40, Number(res.headers.get('retry-after')) || 60)));
        throw new Error('HTTP ' + res.status);
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const obj = (await res.json()) as { data: { kt_stanje?: { ko?: string; kc?: string }[] }[]; totalCount: number };
      if (obj.data.length < Math.min(obj.totalCount, PAGE)) throw new Error('nepotpuna stranica');
      const seen = new Set<string>();
      const refs: Ref[] = [];
      for (const row of obj.data) for (const it of row.kt_stanje ?? []) {
        const ko = normKo(it.ko ?? ''), kc = normKo(it.kc ?? '');
        if (ko && kc && !seen.has(ko + '|' + kc)) { seen.add(ko + '|' + kc); refs.push({ ko, kc }); }
      }
      const out = { refs, count: obj.totalCount };
      await writeFile(file, gzipSync(JSON.stringify(out)));
      return out;
    } catch (e) {
      if (i === 3) throw e;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
    }
  }
}

/** Upari reference s česticama (naziv k.o. mora biti jednoznačan) i zamijeni SRDI zapise. */
export async function applyRefs(refs: Ref[], asOf: string, queries = 0) {
  const kos = await q<{ id: number; name: string }>('SELECT id, name FROM cadastral_municipality');
  const byName = new Map<string, number[]>();
  for (const k of kos) { const n = normKo(k.name); byName.set(n, [...(byName.get(n) ?? []), k.id]); }
  const want = new Map<string, { ko: number; broj: string; partial: boolean }>();
  let unmatched = 0;
  for (const r of refs) {
    const ids = byName.get(normKo(r.ko)) ?? [];
    const p = parseRef(r.kc);
    if (!p || ids.length !== 1) { unmatched++; continue; }
    const key = ids[0] + '|' + p.broj;
    const prev = want.get(key);
    // cijela čestica ima prednost pred "DIO"
    want.set(key, { ko: ids[0], broj: p.broj, partial: prev ? prev.partial && p.partial : p.partial });
  }
  const list = [...want.values()];
  return tx(async (c) => {
    await c.query(`DELETE FROM public_parcel WHERE source = 'srdi'`);
    const r = await c.query(
      `INSERT INTO public_parcel (parcel_id, source, partial)
       SELECT p.id, 'srdi', x.partial FROM unnest($1::int[], $2::text[], $3::bool[]) AS x(ko, broj, partial)
       JOIN parcel p ON p.ko_id = x.ko AND p.broj = x.broj
       ON CONFLICT (parcel_id) DO NOTHING`,
      [list.map((x) => x.ko), list.map((x) => x.broj), list.map((x) => x.partial)],
    );
    const matched = r.rowCount ?? 0;
    unmatched += list.length - matched;
    await c.query('INSERT INTO public_asset_snapshot (as_of, queries, matched, unmatched) VALUES ($1, $2, $3, $4)', [asOf, queries, matched, unmatched]);
    return { matched, unmatched };
  });
}

async function main() {
  await migrate();
  const fileArg = process.argv.indexOf('--file');
  if (fileArg > 0) {
    const refs = JSON.parse(await readFile(process.argv[fileArg + 1], 'utf8')) as Ref[];
    console.log(await applyRefs(refs, new Date().toISOString().slice(0, 10)));
    return;
  }
  const cache = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.cache/srdi-' + new Date().toISOString().slice(0, 10));
  await mkdir(cache, { recursive: true });
  const names = (await q<{ name: string }>('SELECT DISTINCT name FROM cadastral_municipality ORDER BY name')).map((r) => normKo(r.name));
  const queries = ['', ...names];
  const all: Ref[] = [];
  let capped = 0;
  for (const [i, name] of queries.entries()) {
    const r = await fetchRefs(name, cache);
    all.push(...r.refs);
    if (r.count >= PAGE) capped++;
    if (i % 50 === 0) console.log(`${i}/${queries.length} upita, ${all.length} referenci`);
    await new Promise((res) => setTimeout(res, 180));
  }
  const res = await applyRefs(all, new Date().toISOString().slice(0, 10), queries.length);
  console.log({ ...res, queries: queries.length, capped });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}

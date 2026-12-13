/**
 * Uvoz katastarskog plana DGU-a (INSPIRE ATOM, paket po k.o.) u PostGIS.
 *
 *   npm run import -w api -- --all                     # cijela Hrvatska (~3.500 k.o., ~1,6 GB preuzimanja)
 *   npm run import -w api -- --all --limit 50          # probni uvoz prvih 50 k.o. iz feeda
 *   npm run import -w api -- --preset varazdinska      # pilot k.o. u Varaždinskoj županiji
 *   npm run import -w api -- 331325 336645             # po matičnom broju k.o.
 *   npm run import -w api -- --zip ./ko-331325.zip     # iz već preuzete datoteke
 *
 * Mogućnosti uz --all:
 *   --concurrency N   koliko k.o. odjednom (zadano 3; DGU poslužitelj ne treba opterećivati više)
 *   --force           uvezi i k.o. koje su već ažurne (inače se preskaču: nastavak prekinutog uvoza i
 *                     tjedno osvježavanje uvoze samo ono što je DGU promijenio)
 *   --keep-zips       ne briši preuzete pakete nakon uvoza
 *
 * Izvor: Državna geodetska uprava, besplatna ponovna uporaba uz navođenje
 * "Sadrži podatke Državne geodetske uprave" (Pravilnik NN 56/23, čl. 19).
 */
import path from 'node:path';
import { unlink, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PRESETS, downloadKo, fetchFeed, importKoZip, type FeedEntry } from './dgu.js';
import { migrate } from '../migrate.js';
import { pool, q } from '../db.js';

const cacheDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.cache');
const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const flag = (name: string) => process.argv.includes(name);
const fmt = (s: number) => `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;

async function importOne(e: FeedEntry, keepZip: boolean, analyze: boolean) {
  const t = Date.now();
  const file = await downloadKo(e.id, cacheDir);
  try {
    const r = await importKoZip(file, e.updated || undefined, { analyze });
    return { ...r, secs: (Date.now() - t) / 1000 };
  } finally {
    if (!keepZip) await unlink(file).catch(() => {});
  }
}

/** Cijela zemlja: radni red s N paralelnih uvoza, greške se bilježe i ne prekidaju uvoz. */
async function importAll() {
  const concurrency = Number(arg('--concurrency') ?? 3);
  const limit = Number(arg('--limit') ?? Infinity);
  const feed = await fetchFeed();
  const have = new Map((await q<{ id: number; d: string | null }>('SELECT id, data_updated::text AS d FROM cadastral_municipality')).map((r) => [r.id, r.d]));
  const todo = feed
    .filter((e) => flag('--force') || !have.has(e.id) || !have.get(e.id) || new Date(e.updated) > new Date(have.get(e.id)!))
    .slice(0, limit);
  console.log(`DGU feed: ${feed.length} k.o. · već ažurno: ${feed.length - todo.length - Math.max(0, feed.length - todo.length - have.size) } · za uvoz: ${todo.length} · paralelno: ${concurrency}`);

  const started = Date.now();
  let done = 0, parcels = 0;
  const failed: { id: number; name: string; error: string }[] = [];
  const queue = [...todo];
  const worker = async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      try {
        const r = await importOne(e, flag('--keep-zips'), (done + 1) % 100 === 0);
        parcels += r.parcels;
        done++;
        const eta = ((Date.now() - started) / 1000 / done) * (todo.length - done);
        console.log(`[${done}/${todo.length}] ✓ ${r.name} (${r.koId}): ${r.parcels} čestica, ${r.buildings} zgrada, ${r.secs.toFixed(1)} s · ukupno ${parcels} · još ~${fmt(eta)}`);
      } catch (err: any) {
        done++;
        failed.push({ id: e.id, name: e.name, error: String(err?.message ?? err) });
        console.log(`[${done}/${todo.length}] ✗ ${e.name} (${e.id}): ${err?.message ?? err}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  await q('ANALYZE parcel; ANALYZE building; ANALYZE cadastral_municipality');

  const [tot] = await q<{ ko: number; parcels: number; size: string }>(
    `SELECT (SELECT count(*) FROM cadastral_municipality)::int AS ko, (SELECT count(*) FROM parcel)::int AS parcels, pg_size_pretty(pg_database_size(current_database())) AS size`,
  );
  console.log(`\nGotovo za ${fmt((Date.now() - started) / 1000)}: uvezeno ${todo.length - failed.length}, neuspjelo ${failed.length}.`);
  console.log(`Baza: ${tot.ko} k.o., ${tot.parcels} čestica, ${tot.size}.`);
  if (failed.length) {
    await mkdir(cacheDir, { recursive: true });
    const f = path.join(cacheDir, 'import-errors.json');
    await writeFile(f, JSON.stringify(failed, null, 1));
    console.log(`Neuspjele k.o. su u ${f}. Ponovno pokretanje --all uvozi samo njih i nove promjene.`);
    process.exitCode = 1;
  }
}

async function main() {
  const args = process.argv.slice(2);
  await migrate(() => {});
  if (flag('--all')) return importAll();

  const zips: { file: string; date?: string }[] = [];
  const zipPath = arg('--zip');
  if (zipPath) {
    zips.push({ file: path.resolve(zipPath) });
  } else {
    let ids: number[] = [];
    const preset = arg('--preset');
    if (preset) {
      if (!PRESETS[preset]) throw new Error(`Nepoznat preset. Dostupni: ${Object.keys(PRESETS).join(', ')}`);
      ids = PRESETS[preset].map((k) => k.id);
    }
    ids.push(...args.filter((a) => /^\d{6}$/.test(a)).map(Number));
    if (!ids.length) throw new Error('Navedi --all, --preset varazdinska, matične brojeve k.o. ili --zip datoteku.');
    const dates = new Map((await fetchFeed().catch(() => [] as FeedEntry[])).map((e) => [e.id, e.updated]));
    for (const id of ids) {
      process.stdout.write(`↓ preuzimam k.o. ${id} ... `);
      const file = await downloadKo(id, cacheDir);
      console.log('ok');
      zips.push({ file, date: dates.get(id) });
    }
  }

  for (const z of zips) {
    const t = Date.now();
    const r = await importKoZip(z.file, z.date);
    console.log(`✓ ${r.name} (${r.koId}): ${r.parcels} čestica, ${r.landUseParts} dijelova načina uporabe, ${r.buildings} zgrada [${((Date.now() - t) / 1000).toFixed(1)} s]` +
      (r.keptReferenced ? ` · ${r.keptReferenced} čestica više nije u katastru ali su dio oglasa` : ''));
  }
}

main().then(() => pool.end()).catch((e) => { console.error('✗', e.message ?? e); process.exit(1); });

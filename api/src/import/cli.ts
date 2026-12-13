/**
 * Uvoz katastarskog plana DGU-a (INSPIRE ATOM, paket po k.o.) u PostGIS.
 *
 *   npm run import -w api -- --preset varazdinska     # pilot k.o. u Varaždinskoj županiji
 *   npm run import -w api -- 331325 336645            # po matičnom broju k.o.
 *   npm run import -w api -- --zip ./ko-331325.zip    # iz već preuzete datoteke
 *
 * Izvor: Državna geodetska uprava, besplatna ponovna uporaba uz navođenje
 * "Sadrži podatke Državne geodetske uprave" (Pravilnik NN 56/23, čl. 19).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS, downloadKo, fetchFeedDates, importKoZip } from './dgu.js';
import { migrate } from '../migrate.js';
import { pool } from '../db.js';

const cacheDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.cache');

async function main() {
  const args = process.argv.slice(2);
  await migrate(() => {});
  const zips: { file: string; date?: string }[] = [];

  const zipIdx = args.indexOf('--zip');
  if (zipIdx >= 0) {
    zips.push({ file: path.resolve(args[zipIdx + 1]) });
  } else {
    let ids: number[] = [];
    const pIdx = args.indexOf('--preset');
    if (pIdx >= 0) {
      const preset = PRESETS[args[pIdx + 1]];
      if (!preset) throw new Error(`Nepoznat preset. Dostupni: ${Object.keys(PRESETS).join(', ')}`);
      ids = preset.map((k) => k.id);
    }
    ids.push(...args.filter((a) => /^\d{6}$/.test(a)).map(Number));
    if (!ids.length) throw new Error('Navedi --preset varazdinska, matične brojeve k.o. ili --zip datoteku.');
    const dates = await fetchFeedDates().catch(() => new Map<number, string>());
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

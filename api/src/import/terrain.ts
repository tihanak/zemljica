/**
 * Nagib, ekspozicija i visina za sve čestice odabranih k.o. (za pretragu "ravno", "južna strana").
 *
 *   npm run import:terrain -w api -- 331325 336645      # po matičnom broju k.o.
 *   npm run import:terrain -w api -- --all              # sve uvezene k.o. (preskače već izračunate)
 *
 * Visinske pločice: Mapzen Terrain Tiles na AWS Open Data (EU-DEM, SRTM), spremaju se u .cache/terrain.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, q } from '../db.js';
import { migrate } from '../migrate.js';
import { terrainFor } from '../routes/insight.js';

async function main() {
  await migrate();
  const all = process.argv.includes('--all');
  const kos = all ? (await q<{ id: number }>('SELECT id FROM cadastral_municipality ORDER BY id')).map((r) => r.id) : process.argv.slice(2).map(Number).filter(Boolean);
  if (!kos.length) throw new Error('Navedi matične brojeve k.o. ili --all');
  for (const ko of kos) {
    const ids = (await q<{ id: number }>('SELECT p.id FROM parcel p LEFT JOIN parcel_terrain t ON t.parcel_id = p.id WHERE p.ko_id = $1 AND t.parcel_id IS NULL', [ko])).map((r) => r.id);
    let done = 0;
    for (let i = 0; i < ids.length; i += 8) {
      await Promise.all(ids.slice(i, i + 8).map((id) => terrainFor(id).then(() => done++).catch(() => {})));
      if (i % 800 === 0) console.log(`k.o. ${ko}: ${done}/${ids.length}`);
    }
    console.log(`k.o. ${ko}: gotovo, ${done} čestica`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}

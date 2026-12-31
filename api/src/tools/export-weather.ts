/** Klima za pregled bez poslužitelja (web/public/demo/vrijeme.json): prosjeci za Varaždin. npm run export:weather -w api */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { floodAt } from '../lib/flood.js';
import { climateAt } from '../lib/weather.js';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../web/public/demo');
const [lat, lng, elevation] = [46.299, 16.335, 172];
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/vrijeme.json`, JSON.stringify({ climate: climateAt(lat, lng, elevation), flood: floodAt([[lng, lat]]) }));
console.log(`✓ ${OUT}/vrijeme.json`);

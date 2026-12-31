/** Vrijeme i klima za pregled bez poslužitelja (web/public/demo/vrijeme.json): snimka za Varaždin. npm run export:weather -w api */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { floodAt } from '../lib/flood.js';
import { airAt, climateAt, forecastAt } from '../lib/weather.js';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../web/public/demo');
const [lat, lng, elevation] = [46.299, 16.335, 172];
const [forecast, air] = await Promise.all([forecastAt(lat, lng, elevation), airAt(lat, lng)]);
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/vrijeme.json`, JSON.stringify({ climate: climateAt(lat, lng, elevation), forecast, air, flood: floodAt([[lng, lat]]) }));
console.log(`✓ ${OUT}/vrijeme.json (prognoza ${forecast.run})`);

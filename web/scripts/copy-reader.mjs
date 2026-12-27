// Čitač teksta sa snimke zaslona (Ivanov vendor/reader): tesseract.js 7 iz npm-a, samo SIMD LSTM jezgra
// i hrvatski model. Kopira se u public/reader/ da se sve učitava s istog poslužitelja, bez CDN-a.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'reader');
mkdirSync(out, { recursive: true });
const pkg = (name) => dirname(require.resolve(`${name}/package.json`));
const files = [
  [pkg('tesseract.js'), 'dist/tesseract.min.js'],
  [pkg('tesseract.js'), 'dist/worker.min.js'],
  [pkg('tesseract.js'), 'LICENSE.md', 'tesseract.js.LICENSE.md'],
  [pkg('tesseract.js-core'), 'tesseract-core-simd-lstm.js'],
  [pkg('tesseract.js-core'), 'tesseract-core-simd-lstm.wasm'],
  [pkg('tesseract.js-core'), 'LICENSE', 'tesseract.js-core.LICENSE'],
  [pkg('@tesseract.js-data/hrv'), '4.0.0_best_int/hrv.traineddata.gz'],
];
for (const [root, rel, name] of files) copyFileSync(join(root, rel), join(out, name ?? rel.split('/').pop()));
console.log(`čitač teksta: ${files.length} datoteka u public/reader/`);

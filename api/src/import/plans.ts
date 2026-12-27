/**
 * Katalog javnih WMS slojeva prostornih planova (ISPU, Ministarstvo prostornoga uređenja), po županijama.
 * Prema Ivanovom build_plans.py. Spremaju se samo nazivi slojeva, naslovi i obuhvati (EPSG:3765), ne karte.
 *
 *   npm run import:plans -w api        # osvježi api/data/ispu-plans.json
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/ispu-plans.json');
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

async function county(i: number): Promise<[string, [string, string, number, number, number, number][]]> {
  const code = String(i).padStart(2, '0');
  for (const mirror of [1, 2, 3, 4]) {
    try {
      const url = `https://gis${mirror}.mgipu.hr/srv1/PPRasterZ${code}_Public/wms?service=WMS&request=GetCapabilities&version=1.3.0`;
      const res = await fetch(url, { signal: AbortSignal.timeout(18_000) });
      if (!res.ok) continue;
      const xml = await res.text();
      if (!xml.includes('<Layer')) continue;
      const access = (xml.match(/<AccessConstraints>([^<]*)</)?.[1] ?? '').trim().toUpperCase();
      if (!['', 'NONE', 'NEMA'].includes(access)) continue;
      const entries: [string, string, number, number, number, number][] = [];
      for (const layer of xml.split('<Layer').slice(1)) {
        const name = layer.match(/<Name>([^<]+)<\/Name>/)?.[1] ?? '';
        if (!/^[\w:.-]+$/.test(name) || !/[_-](GP|KN)[_-]/.test(name)) continue;
        const box = layer.match(/<BoundingBox CRS="EPSG:3765" minx="([\d.]+)" miny="([\d.]+)" maxx="([\d.]+)" maxy="([\d.]+)"/);
        if (!box) continue;
        entries.push([name, unescape(layer.match(/<Title>([^<]*)<\/Title>/)?.[1] ?? ''), ...(box.slice(1, 5).map((v) => Math.round(Number(v))) as [number, number, number, number])]);
      }
      console.log(code, entries.length);
      return [code, entries];
    } catch (e) { console.log(code, (e as Error).message); }
  }
  return [code, []];
}

async function main() {
  const catalog: Record<string, unknown> = {};
  for (let i = 1; i <= 21; i++) { const [code, list] = await county(i); catalog[code] = list; }
  await writeFile(out, JSON.stringify(catalog));
  console.log('Spremljeno', out);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

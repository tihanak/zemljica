/**
 * Čitanje jedne točke iz .om datoteka javnog spremišta Open-Meteo na AWS Open Data (CC BY 4.0).
 * Datoteke imaju stotine MB, a za jednu točku treba nekoliko blokova po 64 KB.
 */
import { OmDataType, OmFileReader } from '@openmeteo/file-reader';

const BASE = process.env.METEO_URL ?? 'https://openmeteo.s3.amazonaws.com/data';
const BLOCK = 65536;
const TIMEOUT = 12_000;

/** Izvor bajtova za čitač: dohvaća blokove i pazi da se datoteka usred čitanja ne zamijeni novom (ETag). */
class S3File {
  private blocks = new Map<number, Promise<Uint8Array>>();
  private head: Promise<{ size: number; etag: string }> | null = null;
  constructor(private url: string) {}
  private info() {
    this.head ??= fetch(this.url, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT) }).then((r) => {
      if (!r.ok) throw new Error(`Meteo ${r.status}: ${this.url}`);
      return { size: Number(r.headers.get('content-length')), etag: r.headers.get('etag') ?? '' };
    });
    return this.head;
  }
  async count() { return (await this.info()).size; }
  private async block(i: number) {
    const { size, etag } = await this.info();
    const r = await fetch(this.url, { headers: { range: `bytes=${i * BLOCK}-${Math.min(size, (i + 1) * BLOCK) - 1}`, ...(etag && { 'if-match': etag }) }, signal: AbortSignal.timeout(TIMEOUT) });
    if (r.status !== 206) throw new Error(`Meteo ${r.status}: ${this.url}`);
    return new Uint8Array(await r.arrayBuffer());
  }
  async getBytes(offset: number, size: number) {
    const a = Math.floor(offset / BLOCK), b = Math.floor((offset + size - 1) / BLOCK);
    for (let i = a; i <= b; i++) if (!this.blocks.has(i)) this.blocks.set(i, this.block(i));
    const out = new Uint8Array(size);
    for (let i = a; i <= b; i++) {
      const d = await this.blocks.get(i)!, s = i * BLOCK;
      const from = Math.max(offset, s), to = Math.min(offset + size, s + d.length);
      out.set(d.subarray(from - s, to - s), from - offset);
    }
    return out;
  }
  async close() { this.blocks.clear(); }
}

/** Vrijednosti za zadani raspon svake dimenzije [od, do). */
export async function readOm(path: string, ranges: [number, number][]): Promise<Float32Array> {
  for (let attempt = 0; ; attempt++) {
    let reader: OmFileReader | null = null;
    try {
      reader = await OmFileReader.create(new S3File(`${BASE}/${path}`));
      return await reader.read({ type: OmDataType.FloatArray, ranges: ranges.map(([start, end]) => ({ start, end })) });
    } catch (e) {
      if (attempt >= 1) throw e; // jedan ponovni pokušaj: datoteka je možda upravo zamijenjena novijom
    } finally { reader?.dispose(); }
  }
}

export interface ModelMeta { run: number; end: number; chunk: number }
/** Kada je model zadnji put izračunat, dokle seže i koliko sati stane u jednu datoteku. */
export async function modelMeta(model: string): Promise<ModelMeta> {
  const r = await fetch(`${BASE}/${model}/static/meta.json`, { signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(`Meteo ${r.status}: ${model}`);
  const m = await r.json() as { last_run_initialisation_time: number; data_end_time: number; chunk_time_length: number };
  return { run: m.last_run_initialisation_time, end: m.data_end_time, chunk: m.chunk_time_length };
}

/** Satni niz jedne varijable u jednoj ćeliji, od sata `from` do `to` (sati od 1970.); slijedi granice datoteka. */
export async function hourly(model: string, variable: string, cell: [number, number][], from: number, to: number, chunk: number): Promise<number[]> {
  const parts: Promise<Float32Array>[] = [];
  for (let k = Math.floor(from / chunk); k * chunk < to; k++) {
    parts.push(readOm(`${model}/${variable}/chunk_${k}.om`, [...cell, [Math.max(0, from - k * chunk), Math.min(chunk, to - k * chunk)]]));
  }
  return (await Promise.all(parts)).flatMap((p) => Array.from(p));
}

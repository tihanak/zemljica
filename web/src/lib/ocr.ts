/**
 * Čitanje teksta sa snimke zaslona oglasa, na uređaju (Ivanov PKLeadImport.read).
 * tesseract.js se učitava iz /reader/ tek pri prvoj snimci (oko 5 MB); slika ne napušta preglednik.
 */
const BASE = `${import.meta.env.BASE_URL}reader/`;
let lib: Promise<any> | null = null;
let worker: Promise<any> | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let sink: ((m: any) => void) | null = null;

const simd = () => {
  try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; }
};
export const ocrSupported = () => typeof WebAssembly === 'object' && simd();

function loadLib() {
  const w = window as any;
  if (w.Tesseract?.createWorker) return Promise.resolve(w.Tesseract);
  lib ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = `${BASE}tesseract.min.js`; s.async = true;
    s.onload = () => (w.Tesseract?.createWorker ? ok(w.Tesseract) : fail(new Error('reader')));
    s.onerror = () => fail(new Error('reader'));
    document.head.appendChild(s);
  }).catch((e) => { lib = null; throw e; });
  return lib;
}
function getWorker() {
  worker ??= loadLib().then((T) => T.createWorker('hrv', 1 /* samo LSTM */, {
    workerPath: `${BASE}worker.min.js`, corePath: `${BASE}tesseract-core-simd-lstm.js`, langPath: BASE.replace(/\/$/, ''),
    workerBlobURL: false, gzip: true, cacheMethod: 'write', cachePath: 'zemljica-reader-hrv-4.0.0_best_int',
    logger: (m: any) => sink?.(m),
  })).catch((e) => { worker = null; throw e; });
  return worker;
}
export async function releaseOcr() {
  clearTimeout(idle);
  const w = worker; worker = null;
  if (w) (await w.catch(() => null))?.terminate?.();
}

/** Siva, uspravna slika primjerene veličine; tamni način se okreće u svijetli. */
async function prepare(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  let scale = bmp.width < 1000 ? Math.min(2.5, 1000 / bmp.width) : 1;
  scale = Math.min(scale, Math.sqrt(9e6 / (bmp.width * bmp.height)), 9000 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, w, h); bmp.close();
  const img = cx.getImageData(0, 0, w, h), d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000; d[i] = y; sum += y; }
  const invert = sum / (d.length / 4) < 110;
  for (let i = 0; i < d.length; i += 4) { const y = invert ? 255 - d[i] : d[i]; d[i] = d[i + 1] = d[i + 2] = y; d[i + 3] = 255; }
  cx.putImageData(img, 0, 0);
  return new Promise((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('image'))), 'image/png'));
}

/** Tekst sa snimke; napredak 0..1. */
export async function readScreenshot(file: Blob, onProgress?: (p: number) => void): Promise<string> {
  if (!ocrSupported()) throw new Error('unsupported');
  clearTimeout(idle);
  let last = 0;
  const emit = (v: number) => { if (v > last) { last = Math.min(1, v); onProgress?.(last); } };
  const R: Record<string, [number, number]> = {
    'loading tesseract core': [0.06, 0.2], 'loading language traineddata': [0.22, 0.42], 'loading language traineddata (from cache)': [0.22, 0.42],
    'initializing api': [0.42, 0.46], 'recognizing text': [0.46, 0.99],
  };
  sink = (m) => { const r = R[m?.status]; if (r) emit(r[0] + (r[1] - r[0]) * (+m.progress || 0)); };
  try {
    const png = await prepare(file);
    emit(0.05);
    const w = await getWorker();
    const res = await w.recognize(png);
    emit(1);
    return String(res?.data?.text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  } catch (e) {
    await releaseOcr();
    throw e;
  } finally {
    sink = null;
    idle = setTimeout(releaseOcr, 60000);
  }
}

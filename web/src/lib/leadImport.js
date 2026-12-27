// @ts-nocheck
/* Uvoz oglasa iz zalijepljenog teksta (preneseno iz Ivanove Zemljice, web/lead-import.js, bez izmjena pravila).
 * Sve radi na uređaju: poveznica oglasa se ne otvara, slika ne napušta preglednik.
 *
 *   parse(text, places) -> { title, place, area, price, url, pricePerM2, priceUncertain }
 *   places: popis naziva mjesta (u nas nazivi k.o.), ili objekti { n, parent?, county? }.
 */
const SPECIAL = { 'đ': 'd', 'Đ': 'd', '²': '2', '³': '3', '×': 'x', '–': '-', '—': '-', '−': '-', ' ': ' ', ' ': ' ', ' ': ' ', '’': "'", '‘': "'", '´': "'", 'ß': 's', 'ł': 'l', 'Ł': 'l', 'ø': 'o', 'æ': 'a', '„': '"', '“': '"', '”': '"' };
// Lower case, no diacritics, same length as the input so offsets map back to the original.
export function fold(s) {
  s = String(s ?? ''); let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (SPECIAL[c]) { out += SPECIAL[c]; continue }
    let m = c.toLowerCase(); if (m.length !== 1) m = c;
    const d = m.normalize('NFD'); out += d.length ? d[0] : m;
  }
  return out;
}
const keyOf = s => fold(s).replace(/[-'.,()/]/g, ' ').replace(/\s+/g, ' ').trim();

// "1.250" "1.250,50" "120 000" "120,000.00" "0,5" -> number
export function parseNumber(str) {
  let s = String(str).replace(/[\s   ']/g, '');
  const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
  if (dots && commas) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    s = s.split(dec === '.' ? ',' : '.').join('').replace(',', '.');
  } else if (dots + commas) {
    const sep = dots ? '.' : ',', parts = s.split(sep);
    if (parts.length > 2 || (parts[1].length === 3 && parts[0] !== '0')) s = parts.join('');
    else s = parts.join('.');
  }
  const v = parseFloat(s);
  return isFinite(v) ? v : NaN;
}

/* ------------------------------------------------------------------ url */
const URL_RX = /\b(?:https?:\/\/|www\.)[^\s<>"'`{}|\\^\[\]]+/i;
const TRACKING = /^(utm_[a-z]+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|mc_[a-z]+|igshid|yclid|_ga|ref|ref_src|s_cid|share|shared)$/i;
export function cleanUrl(raw) {
  let s = String(raw).replace(/[).,;:!?»”"']+$/, '');
  if (/^www\./i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) return '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hash = u.hash && /^#(utm|xtor)/i.test(u.hash) ? '' : u.hash;
    return u.href;
  } catch (e) { return '' }
}
// Readable words from the path only: ".../gradevinsko-zemljiste-split-zrnovnica-800-m2-oglas-41234567"
export function slugText(url) {
  if (!url) return '';
  let path = '';
  try { path = decodeURIComponent(new URL(url).pathname) } catch (e) { return '' }
  const segs = path.split('/').filter(Boolean)
    .map(s => s.replace(/\.(html?|php|aspx?)$/i, ''))
    .filter(s => /[a-z]/i.test(s) && (s.match(/[-_+]/g) || []).length >= 2);
  if (!segs.length) return '';
  const seg = segs.sort((a, b) => b.length - a.length)[0];
  return seg.split(/[-_+]+/)
    .filter(w => w && !/^(oglas|ad|id|detalji|detail|details|nekretnine|prodaja|sale|for|hr|en)$/i.test(w) && !/^\d{5,}$/.test(w) && !/^[a-z]*\d+[a-z]+\d*[a-z]*$/i.test(w.length > 8 ? w : ''))
    .join(' ')
    .replace(/(\d+) m2\b/gi, '$1 m2');
}

/* ------------------------------------------------------------------ numbers in text */
const NUM = String.raw`(\d{1,3}(?:[   .,'](?=\d{3}(?!\d))\d{3})+(?:[.,]\d{1,2}(?!\d))?|\d+(?:[.,]\d+)?)`;
const CUR = String.raw`(?:€|eur(?:a|o|ima)?|euros?|Є|є)`;
const SCALE = String.raw`(?:\s*(k|tis\.?|tisuc[ae]?|tisuca|thousand|mil\.?|milijuna?|milijun|million|mio\.?|m(?![2²a-z])))?`;
const PER_M2 = String.raw`\s*(?:\/|po|per|za)\s*(?:m\s?[2²?*º°]|m\^2|kvadrat\w*|sq\.?\s?m|sqm|metru? kvadratn\w*|1\s?m[2²])`;
const UNIT_AREA = String.raw`(m\s?[2²](?!\d)|m[?*º°](?![a-z])|m\^2|sq\.?\s?m\b|sqm\b|square\s+met(?:er|re)s?|kvadrat(?:a|nih metara)?\b|cetvornih metara|ha\b|hektara?\b|hektar\w*|ar[ai]?\b|km\s?[2²]|chv\b|c\.?\s?hv\b|cetvornih hvati|hvat\w*|jutr[ao]\b)`;

function scaleOf(s) {
  s = (s || '').trim().replace('.', '');
  if (!s) return 1;
  if (/^(k|tis|tisuc|tisuca|tisuce|thousand)$/.test(s)) return 1e3;
  return 1e6;
}
function areaFactor(u) {
  u = u.replace(/\s+/g, ' ');
  if (/^(ha|hektar)/.test(u)) return 1e4;
  if (/^ar/.test(u)) return 100;
  if (/^km/.test(u)) return 1e6;
  if (/^(chv|c\.? ?hv|cetvornih hvati|hvat)/.test(u)) return 3.596652;
  if (/^jutr/.test(u)) return 5754.642;
  return 1;
}
const lineStart = (L, i) => L.lastIndexOf('\n', i - 1) + 1;
const before = (L, i, n = 40) => L.slice(Math.max(lineStart(L, i), i - n), i);
// Same-line text before i; when the value starts its line, the label is usually on the line above.
function labelCtx(L, i, n = 48) {
  const own = before(L, i, n);
  if ((own.match(/[a-z]/g) || []).length >= 3) return own;
  const ls = lineStart(L, i);
  if (ls < 2) return own;
  return before(L, ls - 1, n) + ' ' + own;
}
function lastIndexOfRx(rx, s) { let m, last = -1; const g = new RegExp(rx.source, 'g'); while ((m = g.exec(s))) { last = m.index; if (!m[0].length) g.lastIndex++ } return last }

/* ------------------------------------------------------------------ area */
const LAND_LABEL = /(zemljist|parcel|cestic|plac|okucnic|okucnica|terren|teren|land|plot|lot|site|grunt|vrt|dvorist|povrsina zemlj|ukupna povrsina)/;
const BUILT_LABEL = /(stamben|neto|brutto|bruto|netto|kuc[ae]|kucu|objekt|zgrad|gradevin(?:sk)?e? povrsin|living|interior|floor|built|tlocrt|apartman|stan\b|kat\b|etaz|prizem|terasa|balkon|garaz|podrum|izgradenost|gbp)/;
function findAreas(L) {
  const rx = new RegExp(NUM + String.raw`\s*` + UNIT_AREA + `(?!\\s*\\/)`, 'g');
  const out = [];
  let m;
  while ((m = rx.exec(L))) {
    const pre = before(L, m.index, 4);
    if (/[€\/]\s*$|eur\s*$/.test(pre)) continue;                  // "€/m²" is a price
    const tail = L.slice(m.index + m[0].length, m.index + m[0].length + 6);
    if (/^\s*(?:x|×)\s*\d/.test(tail)) continue;                   // "20 m x 40 m" dimensions
    const v = parseNumber(m[1]) * areaFactor(m[2]);
    if (!(v >= 1) || v > 5e8) continue;
    const lab = labelCtx(L, m.index).replace(/.*[.;!?]\s/, '');
    const li = lastIndexOfRx(LAND_LABEL, lab), bi = lastIndexOfRx(BUILT_LABEL, lab);
    out.push({ v, i: m.index, land: li >= 0 && li >= bi, built: bi > li, labeled: /(povrsin|area|size|velicin|kvadratur|surface)/.test(lab) });
  }
  return out;
}
function pickArea(list) {
  if (!list.length) return null;
  const land = list.filter(a => a.land && !a.built);
  if (land.length) return land[0].v;
  const ok = list.filter(a => !a.built);
  const pool = ok.length ? ok : list;
  const lab = pool.filter(a => a.labeled);
  if (lab.length) return lab[0].v;
  return Math.max(...pool.map(a => a.v));
}

/* ------------------------------------------------------------------ price */
const UNC_BEFORE = /(\bod\b|\bfrom\b|\bcca\.?|\bca\.|\boko\b|\bpribliz\w*|\bapprox\w*|\baround\b|\bstarting\b|~|\bmin\.?\b|\bvise od\b|\bmore than\b|\bup to\b|\bdo\b)\s*[:\-]?\s*[€є]?\s*$/;
const UNC_AFTER = /^\s*[.,()\-]?\s*(\+\s*(pdv|vat)\b|plus (pdv|vat)\b|bez pdv|excl\.? vat|\bnegotiable\b|\bpo dogovoru\b|\bili po dogovoru\b|\bmoguc[ae]? dogovor\b|\bnije fiksn\w*|\bobo\b|\bili najbolja ponuda\b|\bor best offer\b|\bpregovar\w*|\bneg\.?\b)/;
function findPrices(L) {
  const out = [];
  const push = (num, scale, i, end, how) => {
    let v = parseNumber(num) * scaleOf(scale);
    if (!isFinite(v) || v <= 0) return;
    const after = L.slice(end, end + 22);
    const perM2 = new RegExp('^' + PER_M2).test(after) || /^\s*\/\s*m\b/.test(after);
    const ctx = labelCtx(L, i, 36);
    const label = /(cijena|price|trazen\w*|asking|prodajna)/.test(ctx);
    const labelPer = /(po m2|po kvadrat|per m2|per sqm|\/m2|cijena m2|cijena po|price per)/.test(ctx.slice(-22));
    out.push({ v, i, perM2: perM2 || labelPer, label, uncertain: UNC_BEFORE.test(ctx.slice(-18)) || UNC_AFTER.test(L.slice(end, end + 24)), how });
  };
  let m;
  // 120.000 €   120 000 eura   1,2 mil. €   85k €
  const a = new RegExp(NUM + SCALE + String.raw`\s*` + CUR + String.raw`(?![a-z])`, 'g');
  while ((m = a.exec(L))) push(m[1], m[2], m.index, m.index + m[0].length, 'cur');
  // € 120.000   EUR 120,000   €85k
  const b = new RegExp(CUR + String.raw`\s*` + NUM + SCALE + '(?![\\d])', 'g');
  while ((m = b.exec(L))) {
    if (/\d[\d.,]*\s*$/.test(before(L, m.index, 4))) continue;   // that currency belongs to the number before it
    if (new RegExp('^\\s*' + UNIT_AREA).test(L.slice(m.index + m[0].length))) continue;
    if (!out.some(p => Math.abs(p.i - m.index) < 3)) push(m[1], m[2], m.index, m.index + m[0].length, 'cur');
  }
  // Legacy kuna prices: "640.000 kn"
  const k = new RegExp(NUM + SCALE + String.raw`\s*(?:kn|kuna|hrk)\b`, 'g');
  while ((m = k.exec(L))) {
    const v = parseNumber(m[1]) * scaleOf(m[2]);
    const after = L.slice(m.index + m[0].length, m.index + m[0].length + 20);
    if (isFinite(v) && v > 0) out.push({ v: v / 7.5345, i: m.index, perM2: new RegExp('^' + PER_M2).test(after), label: /(cijena|price)/.test(labelCtx(L, m.index, 30)), uncertain: true, kuna: true, how: 'kn' });
  }
  // "Cijena: 85000" without a currency
  const c = new RegExp(String.raw`(?:cijena|price|asking price|trazena cijena)\s*[:\-]?\s*` + NUM + String.raw`(?!\d|[.,]\d)` + SCALE + String.raw`(?!\s*(?:${CUR.slice(3, -1)}|kn|kuna|%|m\s?[2²]))`, 'g');
  while ((m = c.exec(L))) {
    const start = m.index + m[0].length - m[1].length - (m[2] ? m[2].length : 0);
    if (out.some(p => Math.abs(p.i - start) < 4)) continue;
    const before = out.length;
    push(m[1], m[2], m.index, m.index + m[0].length, 'bare');
    if (out.length === before) continue;
    out[out.length - 1].uncertain = true;
    out[out.length - 1].label = true;
  }
  return out.sort((x, y) => x.i - y.i);
}

/* ------------------------------------------------------------------ places */
const COMMON = new Set(['kuce', 'kuca', 'kucu', 'kraj', 'kraju', 'dvor', 'otok', 'otoku', 'polje', 'polju', 'selo', 'selu', 'gora', 'gori', 'luka', 'luci', 'jezero', 'jezeru', 'vrh', 'vrhu', 'dol', 'potok', 'potoku', 'draga', 'meda', 'mede', 'bilo', 'velika', 'veliki', 'mala', 'mali', 'lipa', 'brdo', 'brdu', 'brijeg', 'breg', 'gaj', 'lug', 'kosa', 'kula', 'hum', 'more', 'moru', 'mora', 'obala', 'cesta', 'put', 'njiva', 'livada', 'suma', 'sumi', 'vinograd', 'vrt', 'dom', 'bazen', 'garaza', 'plac', 'land', 'plot', 'pool', 'house', 'sea', 'road', 'flat', 'near', 'park', 'sela', 'grad', 'gradu', 'lake', 'kamen', 'stara', 'nova', 'novo', 'gornji', 'donji', 'crno', 'dane', 'dani', 'jame', 'maja', 'orah', 'kip', 'kom', 'bela', 'beli', 'belo', 'bile', 'luke', 'lazi', 'laze', 'otoka', 'kras', 'sag', 'buk', 'kuk', 'brig', 'kriz', 'niza', 'prodaja', 'cijena', 'oglas', 'vila', 'vile', 'centar', 'rt', 'uvala', 'zaton', 'zala', 'vas', 'ves', 'dobra', 'dobro', 'lokva', 'lokve', 'zagorje', 'slatina', 'banja', 'loza', 'pod', 'nad', 'ploce', 'brda', 'poljana', 'ravno', 'sveti', 'sveta', 'raj', 'vrana', 'jarak', 'novi', 'stari', 'bok', 'kanal']);
const PREP = new Set(['u', 'na', 'kod', 'blizu', 'pokraj', 'pored', 'iznad', 'ispod', 'okolica', 'okolici', 'podrucje', 'podrucju', 'in', 'near', 'at', 'around', 'lokacija', 'mjesto', 'location', 'naselje', 'town', 'village', 'adresa', 'address']);
function forms(w) {
  const out = new Set([w]);
  if (w.length < 3) return out;
  const ends = ['ima', 'ama', 'oga', 'omu', 'ega', 'emu', 'om', 'em', 'oj', 'og', 'eg', 'ih', 'im', 'u', 'a', 'e', 'i', 'o'];
  for (const e of ends) {
    if (!w.endsWith(e) || w.length - e.length < 2) continue;
    const st = w.slice(0, -e.length);
    for (const add of ['', 'a', 'o', 'e', 'i']) out.add(st + add);
    if (/[^aeiou][^aeiou]$/.test(st)) { const a = st.slice(0, -1), b = st.slice(-1); out.add(a + 'a' + b); out.add(a + 'e' + b) }
    if (e === 'i' || e === 'e') { const m = { c: 'k', z: 'g', s: 'h' }[st.slice(-1)]; if (m) out.add(st.slice(0, -1) + m + 'a') }
  }
  if (w.endsWith('aca')) out.add(w.slice(0, -3) + 'ci');
  return out;
}
let indexCache = null;
function placeIndex(list) {
  if (indexCache && indexCache.src === list && indexCache.n === list.length) return indexCache;
  const names = new Map(), prefixes = new Set();
  for (const p of list) {
    const n = typeof p === 'string' ? p : p && p.n;
    if (!n) continue;
    const k = keyOf(n);
    const keys = [k, ...(String(n).includes(' - ') ? String(n).split(' - ').map(keyOf) : [])];
    for (const key of keys) {
      if (!key || key.length < 2) continue;
      if (!names.has(key)) names.set(key, []);
      const arr = names.get(key); if (!arr.includes(p)) arr.push(p);
      const parts = key.split(' ');
      for (let i = 1; i < parts.length; i++) prefixes.add(parts.slice(0, i).join(' '));
    }
  }
  indexCache = { src: list, n: list.length, names, prefixes };
  return indexCache;
}
function tokens(raw, L) {
  const out = [], rx = /[a-z]+|\n|[^\sa-z]/g;
  let m, line = 0;
  while ((m = rx.exec(L))) {
    if (m[0] === '\n') { line++; continue }
    out.push({ t: m[0], s: m.index, e: m.index + m[0].length, word: /^[a-z]/.test(m[0]), cap: /\p{Lu}/u.test(raw[m.index] || ''), line });
  }
  return out;
}
function matchAt(toks, i, idx) {
  const words = [];
  for (let j = i; j < toks.length && words.length < 5; j++) {
    const t = toks[j];
    if (!t.word) { if (t.t === '-' && words.length) continue; break }
    if (words.length && t.line !== words[0].line) break;
    words.push(t);
  }
  if (!words.length) return null;
  let best = null;
  const walk = (n, prefix) => {
    if (n >= words.length) return;
    for (const f of forms(words[n].t)) {
      const k = prefix ? prefix + ' ' + f : f;
      if (idx.names.has(k) && (!best || n + 1 > best.len || (n + 1 === best.len && f === words[n].t && best.inexact)))
        best = { key: k, len: n + 1, inexact: f !== words[n].t };
      if (idx.prefixes.has(k)) walk(n + 1, k);
    }
  };
  walk(0, '');
  if (!best || best.key.length < 3) return null;
  return { key: best.key, len: best.len, words: words.slice(0, best.len), inexact: best.inexact };
}
function findPlace(raw, slug, list) {
  if (!list || !list.length) return null;
  const idx = placeIndex(list);
  const text = raw + (slug ? '\n' + slug : '');
  const L = fold(text), toks = tokens(text, L);
  const slugLine = slug ? (raw.match(/\n/g) || []).length + 1 : -1;
  const firstLines = new Set();
  { let seen = 0; const lines = raw.split('\n'); for (let i = 0; i < lines.length && seen < 3; i++) if (lines[i].trim()) { firstLines.add(i); seen++ } }
  const cands = [];
  for (let i = 0; i < toks.length; i++) {
    if (!toks[i].word) continue;
    const m = matchAt(toks, i, idx);
    if (!m) continue;
    const first = m.words[0];
    const inSlug = first.line === slugLine;
    const capital = m.words.some(w => w.cap) || inSlug;
    if (m.len === 1 && !first.cap && !inSlug && (COMMON.has(first.t) || COMMON.has(m.key))) continue;
    if (m.len === 1 && COMMON.has(m.key) && !inSlug) {
      // A capitalised common noun at the start of a sentence is not a place on its own.
      const prev = toks[i - 1];
      if (!prev || prev.line !== first.line || /^[.!?"]$/.test(prev.t)) continue;
    }
    if (!capital && m.key.length < 5) continue;
    const prev = toks[i - 1], prev2 = toks[i - 2];
    let score = 1 + (m.len - 1) * 1.5;
    if (capital) score += 2;
    if (inSlug) score += 2;
    if (firstLines.has(first.line)) score += 1.5;
    if (prev && prev.word && PREP.has(prev.t) && prev.line === first.line) score += 2;
    else if (prev && prev.t === ':' && prev2 && PREP.has(prev2.t)) score += 3;
    if (!m.inexact) score += 0.5;
    cands.push({ key: m.key, list: idx.names.get(m.key), score, i: first.s });
    i += m.len - 1;
  }
  if (!cands.length) return null;
  // Context: a settlement whose municipality or county is named too is the better reading.
  const Lk = ' ' + keyOf(text) + ' ';
  const mentions = s => {
    if (!s) return false;
    const k = keyOf(String(s).split(' - ')[0]).replace(/ zupanija$/, '');
    if (k.length < 3) return false;
    if (k.startsWith('grad ')) return Lk.includes(' ' + k + ' ');
    const w = k.split(' ')[0], pre = w.length > 6 ? w.slice(0, w.length - 2) : w;
    return Lk.includes(' ' + pre);
  };
  let best = null;
  for (const c of cands) {
    for (const p of c.list) {
      let s = c.score;
      if (typeof p === 'object') {
        const parentKey = p.parent ? keyOf(String(p.parent).split(' - ')[0]) : '';
        if (parentKey && parentKey !== c.key && cands.some(o => o.key === parentKey || (o.list.some(q => q !== p && typeof q === 'object' && keyOf(q.n) === parentKey)))) s += 2.5;
        else if (parentKey && parentKey !== c.key && mentions(p.parent)) s += 1.5;
        if (p.county && mentions(p.county)) s += 1;
        if (parentKey === c.key) s += 0.4;                       // the municipal seat of that name
      }
      s += c.list.length > 1 ? 0 : 0.3;
      if (!best || s > best.s + 1e-9 || (Math.abs(s - best.s) < 1e-9 && c.i < best.i)) best = { p, s, i: c.i };
    }
  }
  return best ? best.p : null;
}

/* ------------------------------------------------------------------ title */
const CHROME = /^(oglasi?|natrag|back|nazad|podijeli|share|spremi|save|prijava|login|log in|izbornik|menu|pretraga|search|pocetna|home|kontakt|contact|pozovi|nazovi|call|posalji poruku|send message|poruka|message|prijavi oglas|report|vise|more|detalji|details|opis|description|karta|map|galerija|gallery|slike|photos|sponzorirano|sponsored|oglasivac|seller|prodavatelj|objavljeno|published|azurirano|updated|id oglasa|sifra|kopiraj|copy)\b/;
const LAND_WORD = /(zemljist|gradilist|parcel|plac\b|placa\b|placevi|okucnic|oranic|livad|sum[aeu]\b|vinograd|maslinik|vocnjak|teren|imanj|posjed|ruin|kuc[aeu]|vikendic|land|plot|building site|estate|property|lot\b|acre|hektar)/;
const LABEL_TITLE = /^\s*(naslov(?: oglasa)?|title|oglas)\s*[:\-]\s*(.+)$/i;
function findTitle(raw, slug) {
  const lines = raw.split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const l of lines) { const m = l.match(LABEL_TITLE); if (m && m[2].trim().length > 3) return tidyTitle(m[2]) }
  const good = lines.filter(l => {
    const f = fold(l);
    if (URL_RX.test(l) && l.replace(URL_RX, '').trim().length < 4) return false;
    if (l.length < 6 || l.length > 180) return false;
    if (CHROME.test(f) && f.length < 28) return false;
    if (/^[\d\s:.,%|€$+\-\/()]+$/.test(l)) return false;          // clock, battery, bare numbers
    if (/^(cijena|price|povrsina|area|lokacija|location|mjesto)\b/.test(f)) return false;
    const letters = (l.match(/\p{L}/gu) || []).length;
    return letters >= 5 && letters / l.length > 0.55 && /\s/.test(l);
  });
  const land = good.find(l => LAND_WORD.test(fold(l)) && l.length <= 140);
  if (land) return tidyTitle(land);
  if (good.length) return tidyTitle(good[0]);
  if (slug) return tidyTitle(slug.charAt(0).toUpperCase() + slug.slice(1));
  return '';
}
function tidyTitle(s) {
  s = String(s).replace(URL_RX, '').replace(/\s+/g, ' ').replace(/^[\s\-–—•*|:>]+|[\s\-–—•*|:]+$/g, '').trim();
  if (s.length > 140) s = s.slice(0, 139).replace(/\s+\S*$/, '') + '…';
  return s;
}

/* ------------------------------------------------------------------ parse */
export function parse(text, placesArg) {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[​‎‏﻿]/g, '');
  const out = { title: '', place: null, area: null, price: null, url: '', pricePerM2: null, priceUncertain: false };
  if (!raw.trim()) return out;
  const um = raw.match(URL_RX);
  out.url = um ? cleanUrl(um[0]) : '';
  const slug = slugText(out.url);
  const body = um ? raw.replace(um[0], ' ') : raw;
  const onlyUrl = !body.trim();
  const L = fold(body), LS = fold(slug);

  // Area
  let areas = findAreas(L);
  if (!areas.length && slug) areas = findAreas(LS);
  out.area = pickArea(areas);
  if (out.area != null) out.area = Math.round(out.area * 100) / 100;

  // Price
  let prices = findPrices(L);
  if (!prices.length && slug) prices = findPrices(LS);
  const totals = prices.filter(p => !p.perM2 && p.v >= 300 && p.v < 1e9);
  const per = prices.filter(p => p.perM2 && p.v > 0.05 && p.v < 50000);
  const prefer = list => list.find(p => p.label && !p.kuna) || list.find(p => !p.kuna && p.how === 'cur') || list.find(p => !p.kuna) || list[0];
  const total = totals.length ? prefer(totals) : null;
  const pm = per.length ? prefer(per) : null;
  out.pricePerM2 = pm ? Math.round(pm.v * 100) / 100 : null;
  if (total) {
    out.price = Math.round(total.v);
    const range = new RegExp(NUM + SCALE + String.raw`\s*(?:${CUR})?\s*(?:-|do|to)\s*(?:${CUR})?\s*` + NUM + SCALE + String.raw`\s*(?:${CUR})`).test(L.slice(Math.max(0, total.i - 24), total.i + 48));
    out.priceUncertain = !!(total.uncertain || total.kuna || total.how === 'bare' || range);
    // A total and a €/m² that disagree with the area hint at a misread.
    if (pm && out.area && Math.abs(pm.v * out.area - total.v) / total.v > 0.15 && Math.abs(pm.v * out.area - total.v) > 50) out.priceUncertain = true;
  } else if (pm && out.area) {
    out.price = Math.round(pm.v * out.area);
    out.priceUncertain = true;
  }
  if (out.price == null && /(na upit|on request|upon request|price on application|\bpoa\b|po dogovoru|cijena po dogovoru)/.test(L)) out.priceUncertain = true;
  if (out.price == null && pm && !out.area) out.priceUncertain = true;

  // Title and place
  out.title = onlyUrl ? (slug ? tidyTitle(slug.charAt(0).toUpperCase() + slug.slice(1)) : '') : findTitle(body, slug);
  const list = Array.isArray(placesArg) ? placesArg : [];
  out.place = findPlace(body, slug, list);
  return out;
}


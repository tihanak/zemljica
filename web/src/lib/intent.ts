/**
 * Pametna pretraga (prema Ivanovom smart.js): opis idealne čestice običnim riječima, na hrvatskom ili engleskom,
 * pretvara se u kriterije. "Blizu Varaždina, 800–1.500 m² do 50.000 €, ravna, južna strana, blizu škole".
 */
import type { Deal } from './deal';
import { isUnit, type LandType } from './land';

export type PoiKind = 'school' | 'kindergarten' | 'shop' | 'pharmacy' | 'hospital' | 'junction';
export interface Place { id: number; name: string; lng: number; lat: number }
export interface Intent {
  deal?: Deal;
  place?: Place;
  radiusKm?: number;
  driveMinutes?: number;
  minArea?: number;
  maxArea?: number;
  maxPrice?: number;
  landTypes?: LandType[];
  /** podaci iz oglasa nekretnine */
  minRooms?: number;
  minLiving?: number;
  maxLiving?: number;
  built?: 'empty' | 'has';
  maxSlope?: number;
  aspect?: 'N' | 'E' | 'S' | 'W';
  amenities?: Partial<Record<PoiKind, number>>;
  listedOnly?: boolean;
  /** vlasnik uz prodaju prihvaća i zamjenu */
  exchange?: boolean;
  /** klima u prosječnoj godini: sati sunca, dani s mrazom, kišni dani, dani s 30 °C i više */
  minSunHours?: number;
  maxFrostDays?: number;
  maxRainDays?: number;
  maxHotDays?: number;
  sort?: 'best' | 'small' | 'large' | 'near' | 'cheap' | 'sunny';
}
/** Klima se u blizini malo mijenja, pa se bez zadanog mjesta traži u cijeloj Hrvatskoj (među oglasima). */
export const byClimate = (i: Intent) => i.minSunHours != null || i.maxFrostDays != null || i.maxRainDays != null || i.maxHotDays != null || i.sort === 'sunny';

export const fold = (s: string) =>
  s.toLowerCase().replace(/đ/g, 'd').replace(/²/g, '2').replace(/[–—−]/g, '-').normalize('NFD').replace(/\p{M}/gu, '');

/** "1.500", "1 500", "1,5", "50k", "50 tisuća" → broj. */
function num(raw: string, mult?: string) {
  let s = raw.replace(/\s/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  let v = Number(s);
  if (mult && /^(k|tis|tisuc|tisuca|tisuce|thousand|grand)$/.test(mult)) v *= 1000;
  if (mult && /^(mil|mio|milijun|milijuna|million)$/.test(mult)) v *= 1e6;
  return v;
}
const N = String.raw`(\d{1,3}(?:[ .,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tis\w*|thousand|grand|mil\w*|mio)?`;
const AREA_UNIT = String.raw`(m2|m\^2|kvadrat\w*|cetvorn\w*|sqm|ha|hektar\w*|jutr\w*)`;
const MONEY_UNIT = String.raw`(€|eur\w*|e\b)`;
const unitFactor = (u: string) => (/^(ha|hektar)/.test(u) ? 10000 : /^jutr/.test(u) ? 5755 : 1);

const LAND: [RegExp, LandType][] = [
  [/\boranic\w*|\bnjiv\w*|\barable/, 'oranica'], [/\blivad\w*|\bpasnjak\w*|\bmeadow/, 'livada'], [/\bsum\w*\b|\bforest|\bwood/, 'suma'],
  [/\bvinograd\w*|\bvineyard/, 'vinograd'], [/\bvocnjak\w*|\borchard/, 'vocnjak'], [/\bmaslinik\w*|\bmaslin\w*|\bolive/, 'maslinik'],
  [/\b(star\w*|kamen\w*) kuc[aueio]\b|\b(stone|old) house/, 'stara'],
  [/\bkuc[aueomi]\b|\bkucom\b|\bhouses?\b|\bvillas?\b/, 'kuca'],
  [/\bstan(a|u|om|ovi|ova|ove|ovima)?\b|\bapartman\w*|\bgarsonijer\w*|\bflats\b|\bflat\b(?!\s+(?:land|plot|parcel|ground|terrain|field|meadow))|\bapartments?\b|\bstudios?\b/, 'stan'],
  [/\bvikendic\w*|\bcottage|\bholiday home/, 'vikendica'], [/\bimanj\w*|\bgospodarstv\w*|\bfarm\b|\bhomestead/, 'imanje'],
  [/\bposlovn\w*|\blokal\w*|\bured\w*|\bordinacij\w*|\boffice|\bcommercial/, 'poslovni'], [/\bhal[aeiu]\b|\bskladist\w*|\bwarehouse/, 'hala'],
  [/\bhotel\w*|\bhostel\w*|\bpansion\w*|\bkamp\w*|\bturistick\w* objek\w*/, 'turizam'], [/\b(cijel\w*|stamben\w*|poslovn\w*) zgrad\w*|\bwhole building/, 'zgrada'],
  [/\bgaraz\w*|\bparkirn\w*|\bparking\w*|\bgarage/, 'garaza'],
];
const ROOMS: [RegExp, number][] = [[/\bjednosob\w*/, 1], [/\bdvosob\w*/, 2], [/\btrosob\w*/, 3], [/\bcetverosob\w*/, 4],
  [/\bone[- ](bed)?room/, 1], [/\btwo[- ](bed)?room/, 2], [/\bthree[- ](bed)?room/, 3], [/\bfour[- ](bed)?room/, 4]];
const AMENITY: [RegExp, PoiKind, number][] = [
  [/\bskol\w*|\bschool/, 'school', 2], [/\bvrtic\w*|\bkindergarten/, 'kindergarten', 2], [/\btrgovin\w*|\bduca?n\w*|\bshop\b|\bsupermarket/, 'shop', 2],
  [/\bljekarn\w*|\bpharmacy/, 'pharmacy', 3], [/\bbolnic\w*|\bhospital/, 'hospital', 15], [/\bautocest\w*|\bmotorway|\bhighway/, 'junction', 10],
];
const ASPECT: [RegExp, Intent['aspect']][] = [[/\bjuzn\w*|\bjug\w*|\bsouth/, 'S'], [/\bsjevern\w*|\bsjever\w*|\bnorth/, 'N'], [/\bistocn\w*|\bistok\w*|\beast/, 'E'], [/\bzapadn\w*|\bzapad\w*|\bwest/, 'W']];

/** Mjesto u tekstu: naziv k.o. u bilo kojem padežu ("Varaždina", "u Biškupcu", "Varaždinske Toplice"). */
function findPlace(text: string, places: Place[]): { place: Place; at: number } | undefined {
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  let best: { place: Place; at: number; len: number } | undefined;
  for (const p of places) {
    const parts = fold(p.name).split(/[^a-z0-9]+/).filter(Boolean);
    if (!parts.length || parts[0].length < 3) continue;
    for (let i = 0; i + parts.length <= words.length; i++) {
      const ok = parts.every((part, j) => {
        const w = words[i + j];
        if (w === part) return true;
        // padeži: zajednički korijen bez zadnjeg slova ili dva (Biškupec → Biškupcu, Varaždin → Varaždina)
        const stem = part.length > 5 ? part.slice(0, -2) : part.slice(0, -1);
        return stem.length >= 4 && w.startsWith(stem) && w.length <= part.length + 3;
      });
      const len = parts.join(' ').length;
      if (ok && (!best || len > best.len)) best = { place: p, at: text.indexOf(words[i]), len };
    }
  }
  return best && { place: best.place, at: best.at };
}

export function parseIntent(raw: string, places: Place[]): Intent {
  // "€400" i "EUR 400" → "400 €", kako pišu strani kupci
  const t = ' ' + fold(raw).replace(/(\d\s*(?:k\s*)?)?(?:€|\beur)\s*(\d[\d.,]*\d|\d)(\s?k\b)?/g, (all, before, n, k = '') => (before ? all : `${n}${k} €`)) + ' ';
  const out: Intent = {};
  if (/\b(najam\w*|najmu|najmom|najmoprim\w*|iznajm\w*|unajm\w*|podstan\w*|zakup\w*|for rent|to rent|to let|rental\w*|renting|lease)\b/.test(t)) out.deal = 'najam';
  else if (/\b(kupnj\w*|kupujem|kupiti|kupim|prodaj\w*|for sale|to buy|buying)\b/.test(t)) out.deal = 'prodaja';

  // površina: raspon, "preko", "do", "oko"
  const range = t.match(new RegExp(String.raw`(?:od|between|izmedu)?\s*${N}\s*(?:-|do|to|and|i)\s*${N}\s*${AREA_UNIT}`));
  if (range) {
    const f = unitFactor(range[5]);
    out.minArea = num(range[1], range[2]) * f; out.maxArea = num(range[3], range[4]) * f;
  } else {
    const one = t.match(new RegExp(String.raw`(preko|iznad|vise od|vece od|barem|najmanje|min\w*|over|at least|more than|do|ispod|manje od|najvise|max\w*|under|up to|oko|cca|otprilike|around|about)?\s*${N}\s*${AREA_UNIT}`));
    if (one) {
      const v = num(one[2], one[3]) * unitFactor(one[4]);
      const w = one[1] ?? '';
      if (/^(preko|iznad|vise|vece|barem|najmanje|min|over|at least|more)/.test(w)) out.minArea = v;
      else if (/^(do|ispod|manje|najvise|max|under|up to)/.test(w)) out.maxArea = v;
      else { out.minArea = Math.round(v * 0.8); out.maxArea = Math.round(v * 1.2); }
    }
  }
  // cijena
  const money = t.match(new RegExp(String.raw`(?:do|ispod|max\w*|najvise|budzet\w*|under|up to|below|less than|budget)?\s*${N}\s*${MONEY_UNIT}`))
    ?? t.match(new RegExp(String.raw`(?:budzet\w*|budget|cijena do|do)\s*${N}\s*(?:${MONEY_UNIT})?(?!\s*(?:m2|ha|km|min))`));
  if (money && !(range && money.index === range.index)) out.maxPrice = num(money[1], money[2]);

  const lands = LAND.filter(([re]) => re.test(t)).map(([, l]) => l);
  if (lands.length) {
    // "stara kuća" je već posebna vrsta, a "poslovna zgrada" nije poslovni prostor
    const drop: LandType[] = [...(lands.includes('stara') ? ['kuca' as const] : []), ...(lands.includes('zgrada') ? ['poslovni' as const] : [])];
    out.landTypes = [...new Set(lands)].filter((l) => !drop.includes(l));
    // stan od 60 m²: misli se na površinu stana, a ne čestice
    if (out.landTypes.every(isUnit)) { out.minLiving = out.minArea; out.maxLiving = out.maxArea; delete out.minArea; delete out.maxArea; }
  }
  const rooms = t.match(/\b(\d+)[\s-]*(?:\+\s*)?(?:sob[aeiu]?\b|sobn\w*|-sobn\w*|bedrooms?|rooms?)/), word = ROOMS.find(([re]) => re.test(t));
  if (rooms) out.minRooms = Number(rooms[1]); else if (word) out.minRooms = word[1];
  if (/\b(neizgraden\w*|prazn\w*|bez (kuce|objekt\w*|zgrad\w*|gradevin\w*)|vacant|empty|unbuilt)\b/.test(t)) out.built = 'empty';
  else if (/\b(s|sa|with)( (postojec\w*|star\w*|mal\w*|kamen\w*|an?|old|existing))? (kucom|objektom|zgradom|vikendicom|house|building|cottage)\b|\brusevin\w*|\bruin/.test(t)) out.built = 'has';
  if (/\b(ravn\w*|bez nagiba|level|flat (?:land|plot|parcel|ground|terrain|field|meadow))\b/.test(t)) out.maxSlope = 3;
  else if (/\b(blag\w* (nagib|padin)\w*|gentle|slight slope)\b/.test(t)) out.maxSlope = 8;
  for (const [re, a] of ASPECT) if (re.test(t)) { out.aspect = a; break; }
  for (const [re, kind, km] of AMENITY) {
    const m = t.match(new RegExp(String.raw`(?:${re.source})\w*\s*(?:do|unutar|within|<)?\s*(\d+(?:[.,]\d+)?)\s*km`)) ?? t.match(new RegExp(String.raw`(\d+(?:[.,]\d+)?)\s*km\s*(?:od|do|from|to)\s*(?:${re.source})`));
    if (m || re.test(t)) (out.amenities ??= {})[kind] = m ? Number(m[1].replace(',', '.')) : km;
  }
  if (/\b(na prodaju|oglas\w*|for sale|listed)\b/.test(t)) out.listedOnly = true;
  if (out.deal !== 'najam' && /\b(zamjen\w*|zamijen\w*|mijenja\w*|kompenzacij\w*|exchange|swap\w*|part[- ]exchange)\b/.test(t)) out.exchange = true;
  if (/\bnajvec\w*|\blargest|\bbiggest/.test(t)) out.sort = 'large';
  else if (/\bnajmanj\w*|\bsmallest/.test(t)) out.sort = 'small';
  else if (/\bnajjeftinij\w*|\bcheapest/.test(t)) out.sort = 'cheap';
  else if (/\bnajbliz\w*|\bclosest|\bnearest/.test(t)) out.sort = 'near';

  // klima: riječi se pretvaraju u pragove koji se vide u oznakama i mogu se promijeniti u filtrima
  if (/\b(najvise sunca|najsuncanij\w*|sunniest|most sun)\b/.test(t)) out.sort = 'sunny';
  else if (/\b(puno|mnogo|dosta) sunca\b|\bsuncan\w*\b(?! (stran|padin|teras|dvoris))|\bsunny\b(?! (side|slope))|\blots of sun\w*/.test(t)) out.minSunHours = 2500;
  if (/\b(bez|nema) mraza\b|\bno frost\b|\bfrost[- ]free\b/.test(t)) out.maxFrostDays = 5;
  else if (/\b(malo|manje|rijet\w*) mraz\w*|\b(little|low|few) frost/.test(t)) out.maxFrostDays = 20;
  if (/\b(malo|manje) kise\b|\bsuh\w* klim\w*|\blittle rain\b|\bdry climate\b/.test(t)) out.maxRainDays = 110;
  if (/\b(bez|malo|manje) (velik\w* )?vrucin\w*|\bsvjez\w* (klim|ljet)\w*|\bcool summers?\b|\bnot too hot\b/.test(t)) out.maxHotDays = 10;

  // mjesto, udaljenost i vrijeme vožnje
  const found = findPlace(t, places);
  if (found) {
    out.place = found.place;
    const before = t.slice(Math.max(0, found.at - 40), found.at);
    const drive = before.match(/(\d+)\s*(min\w*|minuta|minutes)\s*(voznje|autom|drive|driving)?\s*(od|do|from|to)?\s*$/) ?? t.match(/(\d+)\s*(min\w*)\s*(voznje|autom|drive|driving)/);
    const km = before.match(/(\d+(?:[.,]\d+)?)\s*km\s*(od|do|from|of|around|oko)?\s*$/) ?? t.match(/(?:u krugu od|krug\w*|radius|polumjer\w*)\s*(\d+(?:[.,]\d+)?)\s*km/);
    if (drive) out.driveMinutes = Math.min(60, Number(drive[1]));
    else out.radiusKm = km ? Number(km[1].replace(',', '.')) : /\b(u|in|unutar)\s*$/.test(before) ? 3 : 5;
  }
  return out;
}

/** Je li išta prepoznato. Sama "kupnja" je polazno stanje, a ne kriterij. */
export const isEmpty = (i: Intent) => Object.entries(i).every(([k, v]) => v === undefined || (k === 'deal' && v === 'prodaja'));

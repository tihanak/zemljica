/**
 * Pregled bez poslužitelja (VITE_DEMO=1): oponaša API u pregledniku.
 * Čestice su stvaran isječak DGU katastra (public/demo/*.json, izvoz: npm run export:demo -w api),
 * a korisnici, oglasi i poruke žive u localStorage ovog uređaja.
 */
import { ApiError, demoPhotos, getToken, type DayNotes, type Note, type StoryItem } from './api';
import { landTypeFor, LAND_GROUPS, plan, sidesOf, type LandType, type SideNote } from './land';
import { bbox, contains, featureAt, labelPoint, polys } from './geo';
import { COMPARABLE, connected, distance, MAX_GROUP, median, MIN_SHARED_M, sharedEdge } from './explore';

const BASE = import.meta.env.BASE_URL;
const KEY = 'zemljica.demo.v5';
const CONFIRM_DAYS = 30;

type Feature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { id: number; broj: string; ko: number; a: number; use: string; lu: [string, number][] }>;
type BFeature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { use: string | null }>;
interface Ko { id: number; name: string; data_updated: string | null; west: number; south: number; east: number; north: number; parcels: number }
interface Example { id: string; kind: 'kuca' | 'zemljiste'; title: string; description: string; price_eur: number; owner_name: string; owner_quote: string; notes: Note[]; photo: string | null; parcel_ids: number[]; story?: StoryItem[]; day?: DayNotes | null; land_type: LandType; sides?: string[] }

interface User { id: string; email: string; password: string; display_name: string; role: 'user' | 'admin' }
interface Doc { id: string; doc_type: 'osobna' | 'zk_izvadak' | 'punomoc'; file_name: string; uploaded_at: string }
interface L {
  id: string; owner_id: string; kind: 'kuca' | 'zemljiste'; title: string; description: string; price_eur: number;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'paused' | 'sold'; review_note: string | null; verified_at: string | null;
  owner_quote: string | null; notes: Note[]; story: StoryItem[]; day: DayNotes | null; land_type: LandType; sides: SideNote[]; photos: string[]; updated_at: string; created_at: string; parcel_ids: number[]; documents: Doc[];
  confirmed_at: string | null; prices: { price_eur: number; changed_at: string }[]; reply_hours?: number | null;
}
interface Conv { id: string; listing_id: string; buyer_id: string; owner_id: string; created_at: string }
interface Msg { id: string; conversation_id: string; sender_id: string; body: string; created_at: string; read_at: string | null }
interface Search { id: string; user_id: string; name: string; kind: string | null; land_use: string | null; land_type: LandType | null; max_price: number | null; area: [number, number][] | null; created_at: string }
interface Notif { id: string; user_id: string; kind: string; title: string; listing_id: string | null; parcel_id: number | null; read_at: string | null; created_at: string }
interface State { users: User[]; listings: L[]; convs: Conv[]; msgs: Msg[]; favs: Record<string, number[]>; interests: Record<string, string[]>; searches: Search[]; notifs: Notif[] }

// ---------- statični podaci ----------
let data: Promise<{ parcels: Map<number, Feature>; list: Feature[]; buildings: BFeature[]; kos: Ko[]; examples: Example[] }> | null = null;
function load() {
  data ??= (async () => {
    const get = (f: string) => fetch(`${BASE}demo/${f}`).then((r) => r.json());
    const [p, b, kos, examples] = await Promise.all([get('cestice.json'), get('zgrade.json'), get('ko.json'), get('oglasi.json')]);
    const list = p.features as Feature[];
    // fotografije primjera kao blob: (ugrađeni pregled dopušta samo data:/blob: slike)
    await Promise.all((examples as Example[]).filter((ex) => ex.photo).map(async (ex) => {
      try { demoPhotos.set(`ex-${ex.id}`, URL.createObjectURL(await (await fetch(`${BASE}demo/${ex.photo}`)).blob())); } catch { /* bez fotografije */ }
    }));
    return { parcels: new Map(list.map((f) => [f.properties.id, f])), list, buildings: b.features, kos, examples };
  })();
  return data;
}

// ---------- geometrija (zajednička s radom bez signala) ----------
const union = (fs: Feature[]): GeoJSON.MultiPolygon => ({ type: 'MultiPolygon', coordinates: fs.flatMap((f) => polys(f.geometry)) });

// ---------- stanje ----------
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

async function seed(): Promise<State> {
  const { examples, parcels } = await load();
  const users: User[] = [
    { id: 'u-admin', email: 'admin@primjer.hr', password: '', display_name: 'Administrator Zemljice', role: 'admin' },
    { id: 'u-kupac', email: 'kupac@primjer.hr', password: '', display_name: 'Luka Perić', role: 'user' },
  ];
  const listings: L[] = examples.map((ex, i) => {
    const owner: User = { id: `u-${i}`, email: `vlasnik${i + 1}@primjer.hr`, password: '', display_name: ex.owner_name, role: 'user' };
    users.push(owner);
    return {
      id: ex.id, owner_id: owner.id, kind: ex.kind, title: ex.title, description: ex.description, price_eur: ex.price_eur,
      status: 'approved', review_note: null, verified_at: ago(3 + i * 4), owner_quote: ex.owner_quote, notes: ex.notes, story: ex.story ?? [], day: ex.day ?? null, land_type: ex.land_type, sides: ex.sides?.length ? sidesOf(plan(union(ex.parcel_ids.map((id) => parcels.get(id)!).filter(Boolean))).rings[0]).map((x, k) => ({ dir: x.dir, text: ex.sides![k] ?? '' })) : [],
      photos: ex.photo ? [`ex-${ex.id}`] : [], updated_at: ago(2), created_at: ago(10 + i), parcel_ids: ex.parcel_ids,
      // Ivanin oglas uskoro treba potvrditi (26 dana), ostali su nedavno potvrđeni
      confirmed_at: ago(i === 0 ? 26 : 2 + i * 3), reply_hours: [3, 20, 6, null, 30, 9, 2][i] ?? null,
      // prvi oglas ima sniženu cijenu, da se vidi povijest cijene
      prices: i === 0 ? [{ price_eur: 259000, changed_at: ago(40) }, { price_eur: ex.price_eur, changed_at: ago(6) }] : [{ price_eur: ex.price_eur, changed_at: ago(10 + i) }],
      documents: [{ id: uid(), doc_type: 'osobna', file_name: 'osobna.jpg', uploaded_at: ago(12) }, { id: uid(), doc_type: 'zk_izvadak', file_name: 'zk-izvadak.pdf', uploaded_at: ago(12) }],
    };
  });
  // Ivana (prvi oglas) već ima jedan upit, da se vide poruke iz perspektive vlasnice.
  const convs: Conv[] = [], msgs: Msg[] = [];
  if (listings[0]) {
    const c: Conv = { id: uid(), listing_id: listings[0].id, buyer_id: 'u-anon', owner_id: listings[0].owner_id, created_at: ago(1) };
    users.push({ id: 'u-anon', email: 'tena@primjer.hr', password: '', display_name: 'Tena Vuković', role: 'user' });
    convs.push(c);
    msgs.push({ id: uid(), conversation_id: c.id, sender_id: 'u-anon', body: 'Poštovana, je li orah stvarno toliko star? :) Možemo li doći pogledati kuću u subotu prijepodne?', created_at: ago(1), read_at: null });
  }
  // nekoliko čestica koje nisu na prodaju već ima zainteresiranih (oglasi primjera: njihove čestice nisu u popisu)
  const interests: Record<string, string[]> = {};
  const { list } = await load();
  const taken = new Set(listings.flatMap((l) => l.parcel_ids));
  list.filter((f) => !taken.has(f.properties.id) && f.properties.a > 1500).slice(40, 400).filter((_, i) => i % 9 === 0)
    .forEach((f, i) => { interests[f.properties.id] = Array.from({ length: 1 + (i % 4) }, (_, k) => `u-int-${k}`); });
  const notifs: Notif[] = [{
    id: uid(), user_id: 'u-kupac', kind: 'price_drop', title: `Cijena snižena: ${listings[0]?.title ?? ''} (259.000 € → ${listings[0]?.price_eur.toLocaleString('hr-HR')} €)`,
    listing_id: listings[0]?.id ?? null, parcel_id: listings[0]?.parcel_ids[0] ?? null, read_at: null, created_at: ago(6),
  }];
  return { users, listings, convs, msgs, favs: { 'u-kupac': listings.slice(0, 4).map((l) => l.parcel_ids[0]) }, interests, searches: [], notifs };
}

let state: State | null = null;
async function db(): Promise<State> {
  if (state) return state;
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* bez spremanja */ }
  state = raw ? JSON.parse(raw) : await seed();
  for (const l of state!.listings) for (const pid of l.photos) {
    if (!demoPhotos.has(pid)) try { const u = localStorage.getItem(`zemljica.demo.photo.${pid}`); if (u) demoPhotos.set(pid, u); } catch { /* */ }
  }
  save();
  return state!;
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* pun localStorage: radimo samo u memoriji */ } };
export function resetDemo() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('zemljica.')).forEach((k) => localStorage.removeItem(k)); } catch { /* */ }
  state = null;
}

// ---------- pomoćno ----------
const err = (status: number, msg: string) => new ApiError(status, msg);
const publicName = (n: string) => { const [f, ...r] = n.trim().split(/\s+/); return r.length ? `${f} ${r[r.length - 1][0]}.` : f; };
function me(s: State) {
  const id = getToken();
  return s.users.find((u) => u.id === id) ?? null;
}
function needMe(s: State) { const u = me(s); if (!u) throw err(401, 'Prijavi se'); return u; }
const isLive = (l: L) => l.status === 'approved' && !!l.confirmed_at && Date.now() - Date.parse(l.confirmed_at) < CONFIRM_DAYS * 86400000;
const priceHistory = (l: L) => l.prices.map((p) => ({ price_eur: p.price_eur, changed_at: p.changed_at }));

/** Obavijesti (kao api/src/lib/events.ts): pratitelji, zainteresirani i spremljene pretrage. */
function notify(s: State, userId: string, kind: string, title: string, l: L | null, parcelId: number | null = null) {
  s.notifs.unshift({ id: uid(), user_id: userId, kind, title, listing_id: l?.id ?? null, parcel_id: parcelId ?? l?.parcel_ids[0] ?? null, read_at: null, created_at: now() });
}
const watchers = (s: State, l: L) => {
  const ids = new Set<string>();
  for (const [u, ps] of Object.entries(s.favs)) if (ps.some((p) => l.parcel_ids.includes(p))) ids.add(u);
  for (const pid of l.parcel_ids) for (const u of s.interests[pid] ?? []) ids.add(u);
  ids.delete(l.owner_id);
  return ids;
};
async function searchMatches(s: Search, l: L) {
  if (s.kind && l.kind !== s.kind) return false;
  if (s.land_type && !LAND_GROUPS.some((g) => g.types.includes(s.land_type!) && g.types.includes(l.land_type))) return false;
  if (s.max_price && l.price_eur > s.max_price) return false;
  const fs = await parcelsOf(l);
  return fs.some((f) => (!s.land_use || f.properties.use === s.land_use) && (!s.area || inArea(s.area, f)));
}
const inArea = (ring: [number, number][], f: Feature) => {
  const area: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
  const [x, y] = labelPoint(f.geometry);
  return contains(area, x, y) || polys(f.geometry)[0][0].some(([px, py]) => contains(area, px, py));
};
async function listingLive(s: State, l: L) {
  const ids = watchers(s, l);
  const price = `${l.price_eur.toLocaleString('hr-HR')} €`;
  for (const u of ids) notify(s, u, 'listed', `Čestica koju pratiš je na prodaju: ${l.title}, ${price}`, l);
  for (const se of s.searches) if (se.user_id !== l.owner_id && !ids.has(se.user_id) && (await searchMatches(se, l))) {
    ids.add(se.user_id);
    notify(s, se.user_id, 'search', `Novo u pretrazi „${se.name}”: ${l.title}, ${price}`, l);
  }
}
function parcelTaken(s: State, ids: number[], except?: string) {
  return s.listings.find((l) => l.id !== except && ['pending_review', 'approved', 'paused'].includes(l.status) && l.parcel_ids.some((id) => ids.includes(id)));
}
async function replyHours(s: State, l: L) {
  const hs: number[] = [];
  for (const c of s.convs.filter((x) => x.owner_id === l.owner_id)) {
    const ms = s.msgs.filter((m) => m.conversation_id === c.id);
    const first = ms.find((m) => m.sender_id !== l.owner_id), rep = ms.find((m) => m.sender_id === l.owner_id && first && m.created_at > first.created_at);
    if (first && rep) hs.push((Date.parse(rep.created_at) - Date.parse(first.created_at)) / 3600000);
  }
  if (!hs.length) return l.reply_hours ?? null;
  hs.sort((a, b) => a - b);
  return Math.max(1, Math.round(hs[Math.floor(hs.length / 2)]));
}
async function koName(id: number) { return (await load()).kos.find((k) => k.id === id)?.name ?? String(id); }

async function parcelsOf(l: L) {
  const { parcels } = await load();
  return l.parcel_ids.map((id) => parcels.get(id)).filter(Boolean) as Feature[];
}
async function listingView(s: State, l: L) {
  const fs = await parcelsOf(l);
  return {
    id: l.id, owner_id: l.owner_id, kind: l.kind, title: l.title, description: l.description, price_eur: l.price_eur, status: l.status,
    review_note: l.review_note, verified_at: l.verified_at, paid_until: null, is_live: isLive(l), owner_quote: l.owner_quote, notes: l.notes, story: l.story ?? [], day: l.day ?? null, land_type: l.land_type, sides: l.sides,
    photos: l.photos, updated_at: l.updated_at, geometry: union(fs), documents: l.documents,
    confirmed_at: l.confirmed_at, confirm_days: CONFIRM_DAYS, price_history: priceHistory(l),
    interest_count: new Set(l.parcel_ids.flatMap((id) => s.interests[id] ?? [])).size,
    parcels: await Promise.all(fs.map(async (f) => ({ id: f.properties.id, broj: f.properties.broj, area_m2: f.properties.a, ko_name: await koName(f.properties.ko) }))),
  };
}

async function parcelView(s: State, f: Feature) {
  const { kos, buildings } = await load();
  const p = f.properties;
  const ko = kos.find((k) => k.id === p.ko);
  const [w, so, e, n] = bbox(f.geometry);
  const bs = buildings.filter((b) => {
    const [x, y] = labelPoint(b.geometry);
    return x >= w && x <= e && y >= so && y <= n && contains(f.geometry, x, y);
  }).map((b) => b.properties.use ?? 'ZGRADA');
  const l = s.listings.find((x) => isLive(x) && x.parcel_ids.includes(p.id));
  const [lng, lat] = labelPoint(f.geometry);
  let listing = null;
  if (l) {
    const fs = await parcelsOf(l);
    const owner = s.users.find((u) => u.id === l.owner_id)!;
    listing = {
      id: l.id, kind: l.kind, title: l.title, description: l.description, price_eur: l.price_eur, verified_at: l.verified_at,
      owner_name: publicName(owner.display_name), parcels: fs.map((x) => ({ id: x.properties.id, broj: x.properties.broj, area_m2: x.properties.a })),
      owner_quote: l.owner_quote, notes: l.notes, story: l.story ?? [], day: l.day ?? null, land_type: l.land_type, sides: l.sides, photos: l.photos, updated_at: l.updated_at, geometry: union(fs),
      confirmed_at: l.confirmed_at, created_at: l.created_at, price_history: priceHistory(l), reply_hours: await replyHours(s, l),
    };
  }
  return {
    id: p.id, broj: p.broj, area_m2: p.a, land_use: p.lu.map(([name, area_m2]) => ({ name, area_m2 })), ko_id: p.ko, ko_name: ko?.name ?? '',
    data_updated: ko?.data_updated ?? null, geometry: (f.geometry.type === 'Polygon' ? { type: 'MultiPolygon', coordinates: [f.geometry.coordinates] } : f.geometry),
    lng, lat, buildings: bs, listing,
    interest_count: (s.interests[p.id] ?? []).length, i_am_interested: (s.interests[p.id] ?? []).includes(getToken() ?? '-'),
  };
}

function convSummary(s: State, c: Conv, u: User) {
  const l = s.listings.find((x) => x.id === c.listing_id)!;
  const ms = s.msgs.filter((m) => m.conversation_id === c.id);
  const last = ms[ms.length - 1];
  const other = s.users.find((x) => x.id === (u.id === c.owner_id ? c.buyer_id : c.owner_id));
  return { c, l, ms, last, other: publicName(other?.display_name ?? '?'), mineOwner: u.id === c.owner_id };
}

/** Smanji fotografiju (najviše 1400 px) i spremi kao data URL. */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.8);
}

const OWNER_REPLIES = [
  'Bok! Hvala na javljanju. Može, javite koji dan vam odgovara pa se nađemo na čestici.',
  'Dobar dan, drago mi je da vam se sviđa. Rado pokažem, najbolje vikendom prijepodne.',
];

// ---------- usmjeravanje ----------
export async function demoApi<T>(path: string, opts: { method?: string; body?: any; form?: FormData } = {}): Promise<T> {
  const s = await db();
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  const url = new URL(path, 'http://demo');
  const P = url.pathname;
  const qp = url.searchParams;
  const b = opts.body ?? {};
  let m: RegExpMatchArray | null;
  const out = (v: unknown) => { save(); return v as T; };
  await new Promise((r) => setTimeout(r, 60)); // da se osjeti mreža

  // --- opće ---
  if (P === '/api/config') return out({ subscriptionsEnabled: false, subscriptionPriceEur: 0, freePhotos: 10, buildingZoneWms: '', confirmDays: CONFIRM_DAYS });
  if ((m = P.match(/^\/api\/ko\/(\d+)\/parcels\.geojson$/))) {
    const ko = Number(m[1]);
    const fs = (await load()).list.filter((f) => f.properties.ko === ko);
    return out({ type: 'FeatureCollection', features: fs.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: { id: f.properties.id, broj: f.properties.broj, a: f.properties.a, ko: f.properties.ko, use: f.properties.use } })) });
  }
  if (P === '/api/ko') return out((await load()).kos);

  // --- prijava ---
  if (P === '/api/auth/login' || P === '/api/auth/register') {
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!email.includes('@')) throw err(400, 'Upiši e-mail');
    let u = s.users.find((x) => x.email === email);
    if (!u) {
      const name = (b.displayName as string) || email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase());
      u = { id: uid(), email, password: '', display_name: name, role: 'user' };
      s.users.push(u);
    }
    return out({ token: u.id });
  }
  if (P === '/api/me') {
    const u = needMe(s);
    const unread = s.msgs.filter((x) => !x.read_at && x.sender_id !== u.id && s.convs.some((c) => c.id === x.conversation_id && (c.buyer_id === u.id || c.owner_id === u.id))).length;
    return out({ id: u.id, email: u.email, display_name: u.display_name, role: u.role, unread, notifications: s.notifs.filter((n) => n.user_id === u.id && !n.read_at).length });
  }

  // --- čestice ---
  if (P === '/api/parcels/at') {
    const x = Number(qp.get('lng')), y = Number(qp.get('lat'));
    const { list } = await load();
    const f = featureAt(list, x, y);
    if (!f) throw err(404, 'Nema čestice');
    return out(await parcelView(s, f));
  }
  if (P === '/api/parcels/search') {
    const ko = Number(qp.get('ko')), broj = (qp.get('broj') ?? '').trim().toLowerCase();
    const { list } = await load();
    const hits = list.filter((f) => f.properties.ko === ko && f.properties.broj.toLowerCase().startsWith(broj))
      .sort((a, c) => (a.properties.broj.toLowerCase() === broj ? -1 : c.properties.broj.toLowerCase() === broj ? 1 : a.properties.broj.length - c.properties.broj.length)).slice(0, 10);
    return out(await Promise.all(hits.map(async (f) => ({ id: f.properties.id, broj: f.properties.broj, area_m2: f.properties.a, ko_name: await koName(f.properties.ko) }))));
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/interest$/))) {
    const u = needMe(s);
    const id = Number(m[1]);
    const f = (await load()).parcels.get(id);
    if (!f) throw err(404, 'Nema čestice');
    const cur = new Set(s.interests[id] ?? []);
    if (method === 'DELETE') cur.delete(u.id); else cur.add(u.id);
    s.interests[id] = [...cur];
    return out(await parcelView(s, f));
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)$/))) {
    const f = (await load()).parcels.get(Number(m[1]));
    if (!f) throw err(404, 'Nema čestice');
    return out(await parcelView(s, f));
  }
  if (P === '/api/around') {
    const [w, so, e, n] = (qp.get('bbox') ?? '').split(',').map(Number);
    const near = (fs: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, any>[]) => fs.filter((f) => { const [a, b1, c, d] = bbox(f.geometry); return a < e && c > w && b1 < n && d > so; }).slice(0, 600).map((f) => f.geometry);
    const { list, buildings } = await load();
    return out({ parcels: near(list), buildings: near(buildings) });
  }
  if (P === '/api/listings/live') {
    const [w, so, e, n] = (qp.get('bbox') ?? '').split(',').map(Number);
    const res = [];
    for (const l of s.listings.filter(isLive)) {
      const fs = await parcelsOf(l);
      if (!fs.length) continue;
      const [lng, lat] = labelPoint(fs[0].geometry);
      if (lng < w || lng > e || lat < so || lat > n) continue;
      const big = [...fs].sort((a, c) => c.properties.a - a.properties.a)[0];
      res.push({ id: l.id, kind: l.kind, land_type: l.land_type, geometry: union(fs), title: l.title, price_eur: l.price_eur, lng, lat, parcel_id: l.parcel_ids[0], parcel_ids: l.parcel_ids,
        area_m2: fs.reduce((t, f) => t + f.properties.a, 0), use: big.properties.use || null });
    }
    return out(res);
  }

  // --- istraživanje karte (krug, susjedne, usporedive cijene, izvoz) ---
  const liveCentres = async () => {
    const res = [];
    for (const l of s.listings.filter(isLive)) {
      const fs = await parcelsOf(l);
      if (!fs.length) continue;
      const big = [...fs].sort((a, c) => c.properties.a - a.properties.a)[0];
      res.push({ l, centre: labelPoint(union(fs)) as [number, number], area: fs.reduce((t, f) => t + f.properties.a, 0), use: big.properties.use || null });
    }
    return res;
  };
  if (P === '/api/listings/radius') {
    const c: [number, number] = [Number(qp.get('lng')), Number(qp.get('lat'))], r = Number(qp.get('r'));
    if (!(r >= 10 && r <= 50000)) throw err(400, 'Neispravan polumjer');
    const offset = Number(qp.get('offset') ?? 0), limit = Number(qp.get('limit') ?? 30);
    const hits = (await liveCentres()).map((x) => ({ ...x, d: Math.round(distance(c, x.centre)) })).filter((x) => x.d <= r).sort((a, z) => a.d - z.d);
    return out({ total: hits.length, items: hits.slice(offset, offset + limit).map(({ l, centre, area, use, d }) => ({
      id: l.id, title: l.title, kind: l.kind, land_type: l.land_type, price_eur: l.price_eur, area_m2: area, parcel_id: l.parcel_ids[0], use, lng: centre[0], lat: centre[1], dist_m: d })) });
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/adjacent$/))) {
    const { parcels, list } = await load();
    const f = parcels.get(Number(m[1]));
    if (!f) throw err(404, 'Nema čestice');
    const [w, so, e, n] = bbox(f.geometry), pad = 1e-6;
    const near = list.filter((g) => { if (g === f) return false; const [a, b1, c2, d] = bbox(g.geometry); return a <= e + pad && c2 >= w - pad && b1 <= n + pad && d >= so - pad; });
    return out(near.map((g) => ({ id: g.properties.id, broj: g.properties.broj, area_m2: g.properties.a, use: g.properties.use || null, shared_m: Math.round(sharedEdge(f.geometry, g.geometry) * 10) / 10, geometry: g.geometry }))
      .filter((x) => x.shared_m > MIN_SHARED_M).sort((a, z) => z.shared_m - a.shared_m));
  }
  if (P === '/api/parcels/group') {
    const ids: number[] = [...new Set<number>(b.ids ?? [])];
    if (!ids.length || ids.length > MAX_GROUP) throw err(400, `Odaberi od 1 do ${MAX_GROUP} čestica`);
    const { parcels } = await load();
    const fs = ids.map((id) => parcels.get(id));
    if (fs.some((f) => !f)) throw err(404, 'Neka čestica nije pronađena');
    const edges: [number, number][] = [];
    fs.forEach((a, i) => fs.slice(i + 1).forEach((c) => { if (sharedEdge(a!.geometry, c!.geometry) > MIN_SHARED_M) edges.push([a!.properties.id, c!.properties.id]); }));
    if (!connected(ids, edges)) throw err(400, 'Čestice moraju biti povezane zajedničkim rubom');
    return out({ parcels: await Promise.all(fs.map(async (f) => ({ id: f!.properties.id, broj: f!.properties.broj, area_m2: f!.properties.a, ko_name: await koName(f!.properties.ko) }))),
      area_m2: fs.reduce((t, f) => t + f!.properties.a, 0), geometry: union(fs as Feature[]) });
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/comparables$/))) {
    const id = Number(m[1]);
    const f = (await load()).parcels.get(id);
    if (!f) throw err(404, 'Nema čestice');
    const all = await liveCentres();
    const own = all.find((x) => x.l.parcel_ids.includes(id));
    const base = own ? { area: own.area, use: own.use, centre: own.centre } : { area: f.properties.a, use: f.properties.use || null, centre: labelPoint(f.geometry) as [number, number] };
    const rows = all.filter((x) => x !== own && x.use === base.use && x.area >= base.area * COMPARABLE.minRatio && x.area <= base.area * COMPARABLE.maxRatio)
      .map((x) => ({ ...x, d: Math.round(distance(base.centre, x.centre)) })).filter((x) => x.d <= COMPARABLE.radiusM).sort((a, z) => a.d - z.d);
    const per = rows.map((x) => x.l.price_eur / x.area), enough = rows.length >= COMPARABLE.minCount, r2 = (v: number) => Math.round(v * 100) / 100;
    return out({ use: base.use, count: rows.length, enough, median_eur_m2: enough ? r2(median(per)) : null, min_eur_m2: enough ? r2(Math.min(...per)) : null, max_eur_m2: enough ? r2(Math.max(...per)) : null,
      this_eur_m2: own ? r2(own.l.price_eur / own.area) : null,
      items: enough ? rows.slice(0, 8).map((x) => ({ id: x.l.id, title: x.l.title, price_eur: x.l.price_eur, area_m2: x.area, dist_m: x.d, parcel_id: x.l.parcel_ids[0] })) : [] });
  }
  if (P === '/api/parcels/export') {
    const { parcels } = await load();
    const fs = (b.ids as number[] ?? []).map((id) => parcels.get(id)).filter(Boolean) as Feature[];
    return out({ type: 'FeatureCollection', features: await Promise.all(fs.map(async (f) => ({ type: 'Feature', geometry: f.geometry, properties: {
      id: f.properties.id, broj: f.properties.broj, ko: await koName(f.properties.ko), ko_id: f.properties.ko, povrsina_m2: Math.round(f.properties.a), namjena: f.properties.use || null,
      cijena_eur: s.listings.find((l) => isLive(l) && l.parcel_ids.includes(f.properties.id))?.price_eur ?? null } }))) });
  }

  // --- oglasi vlasnika ---
  if (P === '/api/listings/mine') {
    const u = needMe(s);
    const ls = s.listings.filter((l) => l.owner_id === u.id).sort((a, c) => c.created_at.localeCompare(a.created_at));
    return out(await Promise.all(ls.map((l) => listingView(s, l))));
  }
  if (P === '/api/listings' && method === 'POST') {
    const u = needMe(s);
    const ids: number[] = b.parcelIds ?? [];
    if (!ids.length) throw err(400, 'Odaberi barem jednu česticu');
    if (!b.title || String(b.title).trim().length < 3) throw err(400, 'Naslov je prekratak');
    if (!(Number(b.priceEur) >= 100)) throw err(400, 'Upiši cijenu (najmanje 100 €)');
    const taken = parcelTaken(s, ids);
    if (taken) throw err(409, `Čestica ${(await parcelsOf(taken))[0]?.properties.broj ?? ''} već ima aktivan oglas`);
    const l: L = {
      id: uid(), owner_id: u.id, kind: b.kind, title: String(b.title).trim(), description: b.description ?? '', price_eur: Number(b.priceEur),
      status: 'draft', review_note: null, verified_at: null, owner_quote: b.ownerQuote || null, notes: [], story: [], day: null, photos: [], sides: [],
      land_type: b.landType ?? landTypeFor(b.kind, [...(await parcelsOf({ parcel_ids: ids } as L))].sort((x, y) => y.properties.a - x.properties.a)[0]?.properties.use),
      updated_at: now(), created_at: now(), parcel_ids: ids, documents: [], confirmed_at: null, prices: [{ price_eur: Number(b.priceEur), changed_at: now() }],
    };
    s.listings.push(l);
    return out(await listingView(s, l));
  }
  if ((m = P.match(/^\/api\/listings\/([\w-]+)(\/[a-z]+)?$/)) && m[1] !== 'live') {
    const l = s.listings.find((x) => x.id === m![1]);
    if (!l) throw err(404, 'Oglas ne postoji');
    const sub = m[2] ?? '';
    const u = needMe(s);

    if (sub === '/inquiries') {
      if (!isLive(l)) throw err(400, 'Oglas nije objavljen');
      if (l.owner_id === u.id) throw err(400, 'Ovo je tvoj oglas');
      let c = s.convs.find((x) => x.listing_id === l.id && x.buyer_id === u.id);
      const first = !c;
      if (!c) { c = { id: uid(), listing_id: l.id, buyer_id: u.id, owner_id: l.owner_id, created_at: now() }; s.convs.push(c); }
      s.msgs.push({ id: uid(), conversation_id: c.id, sender_id: u.id, body: String(b.body).trim(), created_at: now(), read_at: null });
      if (first && l.owner_id.startsWith('u-')) {
        const cid = c.id, owner = l.owner_id;
        setTimeout(() => {
          if (!state) return;
          state.msgs.push({ id: uid(), conversation_id: cid, sender_id: owner, body: OWNER_REPLIES[state.convs.length % OWNER_REPLIES.length], created_at: now(), read_at: null });
          save();
        }, 6000);
      }
      return out({ conversationId: c.id });
    }

    if (l.owner_id !== u.id && u.role !== 'admin') throw err(403, 'Nije tvoj oglas');
    if (sub === '' && method === 'GET') return out(await listingView(s, l));
    if (sub === '' && method === 'PATCH') {
      if (b.title !== undefined) l.title = b.title;
      if (b.description !== undefined) l.description = b.description;
      if (b.priceEur !== undefined && Number(b.priceEur) !== l.price_eur) {
        if (!(Number(b.priceEur) >= 100)) throw err(400, 'Najmanja cijena je 100 €');
        const from = l.price_eur;
        l.price_eur = Number(b.priceEur);
        l.prices.push({ price_eur: l.price_eur, changed_at: now() });
        if (l.price_eur < from && isLive(l)) for (const w of watchers(s, l)) notify(s, w, 'price_drop', `Cijena snižena: ${l.title} (${from.toLocaleString('hr-HR')} € → ${l.price_eur.toLocaleString('hr-HR')} €)`, l);
      }
      if (b.ownerQuote !== undefined) l.owner_quote = b.ownerQuote.trim() || null;
      if (b.notes !== undefined) l.notes = b.notes;
      if (b.story !== undefined) l.story = b.story;
      if (b.day !== undefined) l.day = b.day;
      if (b.sides !== undefined) l.sides = b.sides;
      if (b.landType !== undefined) { l.land_type = b.landType; l.kind = b.landType === 'kuca' ? 'kuca' : 'zemljiste'; }
      if (b.status) {
        const allowed: Record<string, string[]> = { approved: ['paused', 'sold'], paused: ['approved', 'sold'] };
        if (!allowed[l.status]?.includes(b.status)) throw err(400, 'Ta promjena statusa nije moguća');
        const was = l.status;
        l.status = b.status;
        if (b.status === 'sold') for (const w of watchers(s, l)) notify(s, w, 'sold', `Prodano: ${l.title}`, l);
        if (was === 'paused' && b.status === 'approved') { l.confirmed_at = now(); await listingLive(s, l); }
      }
      l.updated_at = now();
      return out(await listingView(s, l));
    }
    if (sub === '/documents') {
      const f = opts.form?.get('file') as File | null;
      const t = opts.form?.get('doc_type') as Doc['doc_type'];
      if (!f) throw err(400, 'Nema datoteke');
      l.documents.push({ id: uid(), doc_type: t, file_name: f.name, uploaded_at: now() });
      return out(await listingView(s, l));
    }
    if (sub === '/confirm') {
      if (l.status !== 'approved') throw err(400, 'Potvrditi se može samo objavljen oglas');
      const hidden = !isLive(l);
      l.confirmed_at = now(); l.updated_at = now();
      if (hidden) await listingLive(s, l);
      return out(await listingView(s, l));
    }
    if (sub === '/submit') {
      const t = parcelTaken(s, l.parcel_ids, l.id);
      if (t) throw err(409, 'Čestica već ima aktivan oglas');
      if (!l.documents.some((d) => d.doc_type === 'osobna') || !l.documents.some((d) => d.doc_type === 'zk_izvadak')) throw err(400, 'Učitaj osobnu i ZK izvadak');
      l.status = 'pending_review'; l.review_note = null;
      return out(await listingView(s, l));
    }
    if (sub === '/photos' || sub === '/photo') {
      if (l.photos.length >= 10) throw err(400, 'Osnovni oglas ima najviše 10 fotografija');
      const f = opts.form?.get('file') as File | null;
      if (!f || !/^image\/(jpeg|png|webp)$/.test(f.type)) throw err(400, 'Fotografija mora biti JPG, PNG ili WebP');
      const url = await shrink(f);
      const pid = uid();
      demoPhotos.set(pid, url);
      try { localStorage.setItem(`zemljica.demo.photo.${pid}`, url); } catch { /* ostaje do zatvaranja stranice */ }
      l.photos.push(pid); l.updated_at = now();
      return out(await listingView(s, l));
    }
  }
  if ((m = P.match(/^\/api\/listings\/([\w-]+)\/photos\/([\w-]+)$/)) && method === 'DELETE') {
    const u = needMe(s);
    const l = s.listings.find((x) => x.id === m![1] && x.owner_id === u.id);
    if (!l) throw err(404, 'Oglas ne postoji');
    l.photos = l.photos.filter((p) => p !== m![2]);
    try { localStorage.removeItem(`zemljica.demo.photo.${m[2]}`); } catch { /* */ }
    l.updated_at = now();
    return out(await listingView(s, l));
  }

  // --- poruke ---
  if (P === '/api/conversations') {
    const u = needMe(s);
    const rows = s.convs.filter((c) => c.buyer_id === u.id || c.owner_id === u.id).map((c) => {
      const x = convSummary(s, c, u);
      return {
        id: c.id, listing_id: c.listing_id, listing_title: x.l.title, price_eur: x.l.price_eur, land_type: x.l.land_type, i_am_owner: x.mineOwner, other_name: x.other,
        parcel_broj: '', last_body: x.last?.body ?? '', last_at: x.last?.created_at ?? c.created_at,
        unread: x.ms.filter((mm) => !mm.read_at && mm.sender_id !== u.id).length, _ids: x.l.parcel_ids,
        reply_due: x.mineOwner && x.last && x.last.sender_id !== u.id ? new Date(Date.parse(x.last.created_at) + 48 * 3600000).toISOString() : null,
      };
    });
    const { parcels } = await load();
    rows.forEach((r) => { r.parcel_broj = parcels.get(r._ids[0])?.properties.broj ?? ''; delete (r as any)._ids; });
    return out(rows.sort((a, c) => c.last_at.localeCompare(a.last_at)));
  }
  if ((m = P.match(/^\/api\/conversations\/([\w-]+)(\/messages)?$/))) {
    const u = needMe(s);
    const c = s.convs.find((x) => x.id === m![1] && (x.buyer_id === u.id || x.owner_id === u.id));
    if (!c) throw err(404, 'Razgovor ne postoji');
    if (m[2]) {
      const msg: Msg = { id: uid(), conversation_id: c.id, sender_id: u.id, body: String(b.body).trim(), created_at: now(), read_at: null };
      if (!msg.body) throw err(400, 'Poruka je prazna');
      s.msgs.push(msg);
      return out({ id: msg.id, body: msg.body, created_at: msg.created_at, read_at: null, mine: true });
    }
    const x = convSummary(s, c, u);
    x.ms.forEach((mm) => { if (mm.sender_id !== u.id && !mm.read_at) mm.read_at = now(); });
    return out({
      id: c.id, listing_id: c.listing_id, listing_title: x.l.title, price_eur: x.l.price_eur, land_type: x.l.land_type, i_am_owner: x.mineOwner, other_name: x.other,
      messages: x.ms.map((mm) => ({ id: mm.id, body: mm.body, created_at: mm.created_at, read_at: mm.read_at, mine: mm.sender_id === u.id })),
    });
  }

  // --- spremljeno ---
  if (P === '/api/favorites') {
    const u = needMe(s);
    const { parcels } = await load();
    return out(await Promise.all((s.favs[u.id] ?? []).map(async (id) => {
      const f = parcels.get(id)!;
      const l = s.listings.find((x) => isLive(x) && x.parcel_ids.includes(id));
      const owner = l && s.users.find((x) => x.id === l.owner_id);
      return { id, broj: f.properties.broj, area_m2: f.properties.a, ko_name: await koName(f.properties.ko), geometry: f.geometry, price_eur: l?.price_eur ?? null, land_type: l?.land_type ?? null, owner_name: owner ? publicName(owner.display_name) : null };
    })));
  }
  if ((m = P.match(/^\/api\/favorites\/(\d+)$/))) {
    const u = needMe(s);
    const id = Number(m[1]);
    const cur = new Set(s.favs[u.id] ?? []);
    if (method === 'DELETE') cur.delete(id); else cur.add(id);
    s.favs[u.id] = [...cur];
    return out({ ok: true });
  }

  // --- spremljene pretrage i obavijesti ---
  if (P === '/api/searches' && method === 'GET') {
    const u = needMe(s);
    const live = s.listings.filter(isLive);
    return out(await Promise.all(s.searches.filter((x) => x.user_id === u.id).map(async (x) => {
      let matches = 0;
      for (const l of live) if (await searchMatches(x, l)) matches++;
      return { id: x.id, name: x.name, kind: x.kind, land_use: x.land_use, land_type: x.land_type, max_price: x.max_price, created_at: x.created_at,
        area: x.area ? { type: 'Polygon', coordinates: [[...x.area, x.area[0]]] } : null, matches };
    })));
  }
  if (P === '/api/searches' && method === 'POST') {
    const u = needMe(s);
    if (!String(b.name ?? '').trim()) throw err(400, 'Upiši naziv pretrage');
    if (s.searches.filter((x) => x.user_id === u.id).length >= 20) throw err(400, 'Najviše 20 spremljenih pretraga');
    const x: Search = { id: uid(), user_id: u.id, name: String(b.name).trim(), kind: b.kind ?? null, land_use: b.landUse ?? null, land_type: b.landType ?? null, max_price: b.maxPrice ?? null, area: b.area ?? null, created_at: now() };
    s.searches.unshift(x);
    return out({ id: x.id });
  }
  if ((m = P.match(/^\/api\/searches\/([\w-]+)$/)) && method === 'DELETE') {
    const u = needMe(s);
    s.searches = s.searches.filter((x) => !(x.id === m![1] && x.user_id === u.id));
    return out({ ok: true });
  }
  if (P === '/api/notifications') {
    const u = needMe(s);
    return out(s.notifs.filter((n) => n.user_id === u.id).slice(0, 50).map(({ user_id, ...n }) => n));
  }
  if (P === '/api/notifications/read') {
    const u = needMe(s);
    s.notifs.forEach((n) => { if (n.user_id === u.id && !n.read_at) n.read_at = now(); });
    return out({ ok: true });
  }

  // --- administracija ---
  if (P === '/api/admin/reviews') {
    const u = needMe(s);
    if (u.role !== 'admin') throw err(403, 'Samo za administratore');
    const ls = s.listings.filter((l) => l.status === 'pending_review');
    return out(await Promise.all(ls.map(async (l) => {
      const o = s.users.find((x) => x.id === l.owner_id)!;
      return { ...(await listingView(s, l)), owner: { display_name: o.display_name, email: o.email } };
    })));
  }
  if ((m = P.match(/^\/api\/admin\/listings\/([\w-]+)\/decision$/))) {
    const u = needMe(s);
    if (u.role !== 'admin') throw err(403, 'Samo za administratore');
    const l = s.listings.find((x) => x.id === m![1]);
    if (!l || l.status !== 'pending_review') throw err(400, 'Oglas nije na provjeri');
    if (b.approve) {
      if (parcelTaken(s, l.parcel_ids, l.id)?.status === 'approved') throw err(409, 'Čestica već ima aktivan oglas');
      l.status = 'approved'; l.verified_at = now(); l.confirmed_at = now(); l.review_note = null;
      notify(s, l.owner_id, 'approved', `Tvoj oglas je objavljen: ${l.title}`, l);
      await listingLive(s, l);
    } else { l.status = 'rejected'; l.review_note = b.note ?? 'Dokumenti nisu dovoljni'; }
    l.updated_at = now();
    return out({ ok: true });
  }

  throw err(404, `Pregled ne podržava ${method} ${P}`);
}

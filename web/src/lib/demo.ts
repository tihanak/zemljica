/**
 * Pregled bez poslužitelja (VITE_DEMO=1): oponaša API u pregledniku.
 * Čestice su stvaran isječak DGU katastra (public/demo/*.json, izvoz: npm run export:demo -w api),
 * a korisnici, oglasi i poruke žive u localStorage ovog uređaja.
 */
import { isEnglish } from '../i18n/locale';
import { ApiError, demoPhotos, getToken, type DayNotes, type Lead, type Note, type StoryItem } from './api';
import { isLand, isUnit, kindOf, landMatches, landTypeFor, plan, sidesOf, type LandType, type SideNote } from './land';
import { MIN_PRICE, type Deal, type Rent } from './deal';
import { needsEnergy, type Property } from './property';
import { bbox, contains, featureAt, labelPoint, polys } from './geo';
import { COMPARABLE, connected, distance, MAX_GROUP, median, MIN_SHARED_M, sharedEdge } from './explore';
import { toHtrs } from './htrs';
import { maskOf, similarity, variants } from './shapeMatch';

const BASE = import.meta.env.BASE_URL;
const KEY = 'zemljica.demo.v5';
const CONFIRM_DAYS = 30;

type Feature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { id: number; broj: string; ko: number; a: number; use: string; lu: [string, number][]; sl?: number | null; asp?: number | null; h?: [number, number] | null; w?: number; l?: number; ax?: string; rd?: number | null; sea?: number | null }>;
type BFeature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { use: string | null }>;
interface Ko { id: number; name: string; data_updated: string | null; west: number; south: number; east: number; north: number; parcels: number }
type Kind = 'kuca' | 'zemljiste' | 'nekretnina';
interface Example { id: string; kind: Kind; title: string; description: string; price_eur: number; owner_name: string; owner_quote: string; notes: Note[]; photo: string | null; parcel_ids: number[]; story?: StoryItem[]; day?: DayNotes | null; land_type: LandType; sides?: string[]; property?: Property; unit_label?: string | null; deal?: Deal; rent?: Rent; exchange?: boolean; exchange_note?: string | null }

interface User { id: string; email: string; password: string; display_name: string; role: 'user' | 'admin'; recovery?: string | null; phone?: string | null }
interface Doc { id: string; doc_type: 'osobna' | 'zk_izvadak' | 'punomoc'; file_name: string; uploaded_at: string }
interface L {
  id: string; owner_id: string; kind: Kind; title: string; description: string; price_eur: number;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'paused' | 'sold'; review_note: string | null; verified_at: string | null;
  owner_quote: string | null; notes: Note[]; story: StoryItem[]; day: DayNotes | null; land_type: LandType; sides: SideNote[]; photos: string[]; updated_at: string; created_at: string; parcel_ids: number[]; documents: Doc[];
  owner_full_name?: string | null; name_match_at?: string | null; id_sent_at?: string | null;
  confirmed_at: string | null; prices: { price_eur: number; changed_at: string }[]; reply_hours?: number | null; property: Property; unit_label: string | null; deal: Deal; rent: Rent; exchange: boolean; exchange_note: string | null;
}
interface Conv { id: string; listing_id: string | null; buyer_id: string; owner_id: string; created_at: string; parcel_id?: number; title?: string; private?: boolean; ended_at?: string | null }
interface OwnerLand { id: string; user_id: string; parcel_id: number; mode: 'curious' | 'private' | 'public'; min_price_eur: number | null; exchange: boolean; created_at: string }
interface BuyerReq { id: string; user_id: string; name: string; area: [number, number][] | null; ko_id: number | null; min_area_m2: number | null; max_area_m2: number | null; budget_eur: number | null; land_type: LandType | null; note: string; include_private: boolean; share_demand: boolean; paused: boolean; created_at: string }
interface Inquiry { id: string; request_id: string; land_id: string; note: string; budget_from: number | null; budget_to: number | null; status: 'pending' | 'accepted' | 'declined'; conversation_id: string | null; created_at: string }
interface Offer { id: string; conversation_id: string; sender_id: string; price_eur: number; conditions: string; expires_at: string | null; status: string; created_at: string; responded_at: string | null }
interface Market { land: OwnerLand[]; requests: BuyerReq[]; inquiries: Inquiry[]; offers: Offer[]; blocks: [string, string][]; reports: { id: string; reporter_id: string; reported_id: string; reason: string; evidence: unknown; status: string; created_at: string }[] }
interface Msg { id: string; conversation_id: string; sender_id: string; body: string; created_at: string; read_at: string | null }
interface Search { id: string; user_id: string; name: string; deal?: Deal; kind: string | null; land_use: string | null; land_type: LandType | null; max_price: number | null; area: [number, number][] | null; created_at: string }
interface Notif { id: string; user_id: string; kind: string; title: string; listing_id: string | null; parcel_id: number | null; read_at: string | null; created_at: string }
interface State { users: User[]; listings: L[]; convs: Conv[]; msgs: Msg[]; favs: Record<string, number[]>; interests: Record<string, string[]>; searches: Search[]; notifs: Notif[]; market?: Market; publicParcels?: { parcel_id: number; note: string | null; added_at: string }[]; leads?: DemoLead[]; codes?: Record<string, string>; adReports?: AdReport[] }

interface AdReport { id: string; listing_id: string; reason: string; note: string; contact: string; created_at: string; closed?: boolean }
type DemoLead = Omit<Lead, 'link_active' | 'broj' | 'ko_name' | 'ko_id' | 'parcel_geom'> & { user_id: string; token: string | null };

/** PROBNE točke sadržaja za pregled (izmišljene, iz središta odabranih izgrađenih čestica); prava aplikacija ih uvozi iz OpenStreetMapa. */
let probe: Promise<{ kind: string; c: [number, number]; name: string }[]> | null = null;
function probePois() {
  probe ??= load().then(({ list }) => {
    const built = list.filter((f) => /^(KUĆA|DVORIŠTE|ZGRADA|STAMBENA)/.test(f.properties.use) && f.properties.a > 400);
    const every: Record<string, number> = { school: 211, kindergarten: 173, shop: 97, pharmacy: 263, hospital: 4001 };
    return Object.entries(every).flatMap(([kind, n]) => built.filter((f) => f.properties.id % n === 7 % n).slice(0, 12)
      .map((f, i) => ({ kind, c: labelPoint(f.geometry) as [number, number], name: `${isEnglish() ? 'Sample point' : 'Probni podatak'} ${i + 1}` })));
  });
  return probe;
}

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

/** Ovaj primjer nema provjereno vlasništvo, da se u pregledu vide obje oznake. */
const UNVERIFIED = 1;
function fromExample(ex: Example, i: number, parcels: Map<number, Feature>): { owner: User; listing: L } {
  const owner: User = { id: `u-${i}`, email: `vlasnik${i + 1}@primjer.hr`, password: '', display_name: ex.owner_name, role: 'user' };
  const listing: L = {
    id: ex.id, owner_id: owner.id, kind: ex.kind, title: ex.title, description: ex.description, price_eur: ex.price_eur,
    status: 'approved', review_note: null, verified_at: i === UNVERIFIED ? null : ago(3 + i * 4), owner_full_name: ex.owner_name, owner_quote: ex.owner_quote, notes: ex.notes, story: ex.story ?? [], day: ex.day ?? null, land_type: ex.land_type, sides: ex.sides?.length ? sidesOf(plan(union(ex.parcel_ids.map((id) => parcels.get(id)!).filter(Boolean))).rings[0]).map((x, k) => ({ dir: x.dir, text: ex.sides![k] ?? '' })) : [],
    photos: ex.photo ? [`ex-${ex.id}`] : [], updated_at: ago(2), created_at: ago(10 + i), parcel_ids: ex.parcel_ids,
    // Ivanin oglas uskoro treba potvrditi (26 dana), ostali su nedavno potvrđeni
    confirmed_at: ago(i === 0 ? 26 : 2 + ((i * 3) % 24)), reply_hours: [3, 20, 6, null, 30, 9, 2][i] ?? null,
    // prvi oglas ima sniženu cijenu, da se vidi povijest cijene
    prices: i === 0 ? [{ price_eur: 259000, changed_at: ago(40) }, { price_eur: ex.price_eur, changed_at: ago(6) }] : [{ price_eur: ex.price_eur, changed_at: ago(10 + i) }],
    property: ex.property ?? {}, unit_label: ex.unit_label ?? null, deal: ex.deal ?? 'prodaja', rent: ex.rent ?? {}, exchange: ex.exchange ?? false, exchange_note: ex.exchange_note ?? null,
    documents: i === UNVERIFIED ? [] : [{ id: uid(), doc_type: 'osobna', file_name: 'osobna.jpg', uploaded_at: ago(12) }, { id: uid(), doc_type: 'zk_izvadak', file_name: 'zk-izvadak.pdf', uploaded_at: ago(12) }],
  };
  return { owner, listing };
}

async function seed(): Promise<State> {
  const { examples, parcels } = await load();
  const users: User[] = [
    { id: 'u-admin', email: 'admin@primjer.hr', password: '', display_name: 'Administrator Zemljice', role: 'admin' },
    { id: 'u-kupac', email: 'kupac@primjer.hr', password: '', display_name: 'Luka Perić', role: 'user' },
  ];
  const listings: L[] = examples.map((ex, i) => {
    const { owner, listing } = fromExample(ex, i, parcels);
    users.push(owner);
    return listing;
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
let opening: Promise<State> | null = null;
/** Karta, popisi i profil pitaju istodobno: svi čekaju isto, do kraja dopunjeno stanje. */
function db(): Promise<State> {
  return (opening ??= open().catch((e) => { opening = null; throw e; }));
}
async function open(): Promise<State> {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* bez spremanja */ }
  let next: State;
  try { next = raw ? JSON.parse(raw) : await seed(); } catch { raw = null; next = await seed(); }
  if (raw) {
    // stanje spremljeno prije novih vrsta: dodaj nove primjere i podatke o nekretnini, a sve svoje ostaje
    const { examples, parcels } = await load();
    for (const l of next.listings) {
      const ex = examples.find((x) => x.id === l.id);
      l.property ??= ex?.property ?? {}; l.unit_label ??= null; l.deal ??= 'prodaja'; l.rent ??= {};
      l.exchange_note ??= l.exchange === undefined ? ex?.exchange_note ?? null : null; l.exchange ??= ex?.exchange ?? false;
      // primjeri u pregledu ne smiju isteći dok netko isprobava danima
      if (ex && l.confirmed_at && Date.now() - Date.parse(l.confirmed_at) > (CONFIRM_DAYS - 2) * 86400000) l.confirmed_at = ago(CONFIRM_DAYS - 4);
      if (ex && l.owner_full_name === undefined) { l.owner_full_name = ex.owner_name; if (examples.indexOf(ex) === UNVERIFIED) { l.verified_at = null; l.documents = []; } }
      if (ex?.photo && !l.photos.length) l.photos = [`ex-${ex.id}`];
    }
    examples.forEach((ex, i) => {
      if (next.listings.some((l) => l.id === ex.id)) return;
      const { owner, listing } = fromExample(ex, i, parcels);
      if (parcelTaken(next, listing.parcel_ids, listing.deal, undefined, listing.unit_label)) return;
      if (!next.users.some((u) => u.id === owner.id)) next.users.push(owner);
      next.listings.push(listing);
    });
  }
  for (const l of next.listings) for (const pid of l.photos) {
    if (!demoPhotos.has(pid)) try { const u = localStorage.getItem(`zemljica.demo.photo.${pid}`); if (u) demoPhotos.set(pid, u); } catch { /* */ }
  }
  state = next;
  save();
  return next;
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* pun localStorage: radimo samo u memoriji */ } };
export function resetDemo() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('zemljica.') && k !== 'zemljica.lang').forEach((k) => localStorage.removeItem(k)); } catch { /* */ }
  state = null;
  opening = null;
}

// ---------- pomoćno ----------
const err = (status: number, msg: string) => new ApiError(status, msg);
const publicName = (n: string) => { const [f, ...r] = n.trim().split(/\s+/); return r.length ? `${f} ${r[r.length - 1][0]}.` : f; };
function me(s: State) {
  const id = getToken();
  return s.users.find((u) => u.id === id) ?? null;
}
/** Kao normalizePhone() na poslužitelju, bez popisa zemalja. */
function demoPhone(x: string) {
  const n = x.replace(/[\s()/.-]/g, '').replace(/^00/, '+').replace(/^0/, '+385');
  if (!/^\+\d{9,15}$/.test(n)) throw err(400, 'Upiši ispravan broj mobitela, npr. 091 234 5678');
  return n;
}
function needMe(s: State) { const u = me(s); if (!u) throw err(401, 'Prijavi se'); return u; }
const isLive = (l: L) => l.status === 'approved' && !!l.confirmed_at && Date.now() - Date.parse(l.confirmed_at) < CONFIRM_DAYS * 86400000;
const priceHistory = (l: L) => l.prices.map((p) => ({ price_eur: p.price_eur, changed_at: p.changed_at }));

/** Obavijesti (kao api/src/lib/events.ts): pratitelji, zainteresirani i spremljene pretrage. */
function notify(s: State, userId: string, kind: string, title: string, l: L | null, parcelId: number | null = null) {
  s.notifs.unshift({ id: uid(), user_id: userId, kind, title, listing_id: l?.id ?? null, parcel_id: parcelId ?? l?.parcel_ids[0] ?? null, read_at: null, created_at: now() });
}
/** Kao priceText() i offered() na poslužitelju. */
const priceText = (n: number, l: { deal?: Deal; land_type: LandType }) => `${n.toLocaleString('hr-HR')} €${l.deal === 'najam' ? (isLand(l.land_type) ? ' godišnje' : ' mjesečno') : ''}`;
const offered = (l: L) => (l.deal !== 'najam' ? 'na prodaju' : isLand(l.land_type) ? 'za zakup' : 'za najam');
const watchers = (s: State, l: L) => {
  const ids = new Set<string>();
  for (const [u, ps] of Object.entries(s.favs)) if (ps.some((p) => l.parcel_ids.includes(p))) ids.add(u);
  for (const pid of l.parcel_ids) for (const u of s.interests[pid] ?? []) ids.add(u);
  ids.delete(l.owner_id);
  return ids;
};
async function searchMatches(s: Search, l: L) {
  if ((s.deal ?? 'prodaja') !== l.deal) return false;
  if (s.kind && l.kind !== s.kind) return false;
  if (s.land_type && !landMatches(s.land_type, l.land_type)) return false;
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
  const price = priceText(l.price_eur, l);
  for (const u of ids) notify(s, u, 'listed', `Čestica koju pratiš je ${offered(l)}: ${l.title}, ${price}`, l);
  for (const se of s.searches) if (se.user_id !== l.owner_id && !ids.has(se.user_id) && (await searchMatches(se, l))) {
    ids.add(se.user_id);
    notify(s, se.user_id, 'search', `Novo u pretrazi „${se.name}”: ${l.title}, ${price}`, l);
  }
}
/** Kao parcelTaken() na poslužitelju: dijelovi zgrade dijele česticu dok im se oznake razlikuju. */
function parcelTaken(s: State, ids: number[], deal: Deal, except?: string, unit?: string | null) {
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return s.listings.find((l) => l.id !== except && l.deal === deal && ['pending_review', 'approved', 'paused'].includes(l.status) && l.parcel_ids.some((id) => ids.includes(id))
    && (!unit || !l.unit_label || norm(unit) === norm(l.unit_label)));
}
const takenText = (broj: string, unit: boolean) => (unit ? `Na čestici ${broj} već postoji aktivan oglas za taj dio ili za cijelu česticu. Ako si ti vlasnik, otvori ga i prijavi.` : `Čestica ${broj} već ima aktivan oglas. Ako si ti vlasnik, otvori ga i prijavi.`);
const NO_LABEL = 'Upiši oznaku stana, prostora ili garaže iz ZK izvatka';
/** Zgrade na čestici: stan, prostor ili garaža na karti oboji samo njih. */
async function buildingsOn(f: Feature) {
  const { buildings } = await load();
  const [w, so, e, n] = bbox(f.geometry);
  return buildings.filter((b) => {
    const [x, y] = labelPoint(b.geometry);
    return x >= w && x <= e && y >= so && y <= n && contains(f.geometry, x, y);
  });
}
async function buildingOf(l: L): Promise<GeoJSON.MultiPolygon | null> {
  const f = isUnit(l.land_type) ? (await parcelsOf(l))[0] : undefined;
  const bs = f ? await buildingsOn(f) : [];
  return bs.length ? { type: 'MultiPolygon', coordinates: bs.flatMap((b) => polys(b.geometry)) } : null;
}
/** Površina koju kupac uspoređuje: kod dijela zgrade njegova, inače čestica. */
const listingArea = (l: L, parcel: number) => (isUnit(l.land_type) ? l.property.living_m2 ?? null : parcel);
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
    id: l.id, owner_id: l.owner_id, kind: l.kind, title: l.title, description: l.description, deal: l.deal, rent: l.rent, exchange: l.exchange, exchange_note: l.exchange_note, price_eur: l.price_eur, status: l.status,
    review_note: l.review_note, owner_full_name: l.owner_full_name ?? null, name_match_at: l.name_match_at ?? null, id_sent_at: l.id_sent_at ?? null, verified_at: l.verified_at, paid_until: null, is_live: isLive(l), owner_quote: l.owner_quote, notes: l.notes, story: l.story ?? [], day: l.day ?? null, land_type: l.land_type, property: l.property, unit_label: l.unit_label, sides: l.sides,
    photos: l.photos, updated_at: l.updated_at, geometry: union(fs), documents: l.documents,
    confirmed_at: l.confirmed_at, confirm_days: CONFIRM_DAYS, price_history: priceHistory(l),
    interest_count: new Set(l.parcel_ids.flatMap((id) => s.interests[id] ?? [])).size,
    parcels: await Promise.all(fs.map(async (f) => ({ id: f.properties.id, broj: f.properties.broj, area_m2: f.properties.a, ko_name: await koName(f.properties.ko) }))),
  };
}

async function parcelView(s: State, f: Feature, oglas?: string | null) {
  const { kos } = await load();
  const p = f.properties;
  const ko = kos.find((k) => k.id === p.ko);
  const bs = (await buildingsOn(f)).map((b) => b.properties.use ?? 'ZGRADA');
  const here = s.listings.filter((x) => isLive(x) && x.parcel_ids.includes(p.id)).sort((x, y) => y.deal.localeCompare(x.deal) || x.land_type.localeCompare(y.land_type) || x.price_eur - y.price_eur);
  const l = here.find((x) => x.id === oglas) ?? (here.length === 1 ? here[0] : undefined);
  const [lng, lat] = labelPoint(f.geometry);
  let listing = null;
  if (l) {
    const fs = await parcelsOf(l);
    const owner = s.users.find((u) => u.id === l.owner_id)!;
    listing = {
      id: l.id, kind: l.kind, title: l.title, description: l.description, deal: l.deal, rent: l.rent, exchange: l.exchange, exchange_note: l.exchange_note, price_eur: l.price_eur, verified_at: l.verified_at,
      owner_name: publicName(owner.display_name), parcels: fs.map((x) => ({ id: x.properties.id, broj: x.properties.broj, area_m2: x.properties.a })),
      owner_quote: l.owner_quote, notes: l.notes, story: l.story ?? [], day: l.day ?? null, land_type: l.land_type, property: l.property, building: await buildingOf(l), sides: l.sides, photos: l.photos, updated_at: l.updated_at, geometry: union(fs),
      confirmed_at: l.confirmed_at, created_at: l.created_at, price_history: priceHistory(l), reply_hours: await replyHours(s, l),
    };
  }
  return {
    id: p.id, broj: p.broj, area_m2: p.a, land_use: p.lu.map(([name, area_m2]) => ({ name, area_m2 })), ko_id: p.ko, ko_name: ko?.name ?? '',
    data_updated: ko?.data_updated ?? null, geometry: (f.geometry.type === 'Polygon' ? { type: 'MultiPolygon', coordinates: [f.geometry.coordinates] } : f.geometry),
    lng, lat, buildings: bs, listing, listings: here.map((x) => ({ id: x.id, title: x.title, land_type: x.land_type, deal: x.deal, price_eur: x.price_eur, property: x.property })),
    open_to_sell: here.some((x) => x.deal === 'prodaja') ? [] : (s.market?.land ?? []).filter((x) => x.parcel_id === p.id && x.mode === 'public' && x.user_id !== getToken())
      .map((x) => ({ id: x.id, name: publicName(s.users.find((u) => u.id === x.user_id)?.display_name ?? '?'), exchange: x.exchange })),
    my_land: (() => { const x = (s.market?.land ?? []).find((y) => y.parcel_id === p.id && y.user_id === getToken()); return x ? { mode: x.mode, min_price_eur: x.min_price_eur, exchange: x.exchange } : null; })(),
    interest_count: (s.interests[p.id] ?? []).length, i_am_interested: (s.interests[p.id] ?? []).includes(getToken() ?? '-'),
    public_asset: publicDemo(s, f) ? { status: 'public' as const, partial: false, as_of: null, source: null } : { status: 'unverified' as const, partial: false, as_of: null, source: null },
  };
}

function convSummary(s: State, c: Conv, u: User) {
  // razgovor bez oglasa (javna oznaka ili privatni upit) nosi naslov i česticu sam
  const l = s.listings.find((x) => x.id === c.listing_id) ?? { title: c.title ?? '', price_eur: null as unknown as number, deal: 'prodaja' as Deal, land_type: 'livada' as LandType, parcel_ids: c.parcel_id ? [c.parcel_id] : [] };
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

// ---------- tržište (moje zemljište, zahtjevi kupaca, ponude) ----------
const mk = (s: State): Market => (s.market ??= { land: [], requests: [], inquiries: [], offers: [], blocks: [], reports: [] });
// Demo nema snimku registra državne imovine: putovi i vodotoci te ručna isključenja vrijede kao javna imovina.
const PUBLIC_USE = /\b(PUT|CESTA|ULICA|VODOTOK|POTOK|KANAL)\b/;
function publicDemo(s: State, f: Feature | undefined) {
  if (!f) return false;
  return PUBLIC_USE.test(f.properties.use ?? '') || (s.publicParcels ?? []).some((x) => x.parcel_id === f.properties.id);
}
function assertTradableDemo(s: State, fs: (Feature | undefined)[]) {
  const hit = fs.find((f) => publicDemo(s, f));
  if (hit) throw err(403, `Čestica ${hit.properties.broj} je javna imovina. Kupnja i prodaja ovdje nisu dostupne.`);
}
const recoveryCode = () => Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('')).join('-');
const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

function blockedDemo(s: State, a: string, b: string) { return (s.market?.blocks ?? []).some(([x, y]) => (x === a && y === b) || (x === b && y === a)); }
const DEMAND_MIN = 3;
const demandRange = (n: number) => (n < DEMAND_MIN ? null : n <= 5 ? '3–5' : n <= 10 ? '6–10' : n <= 20 ? '11–20' : '20+');
/** Uz oglas `l` vrijede njegova vrsta i površina, inače podaci iz katastra. */
function reqMatches(r: BuyerReq, f: Feature, l?: L) {
  const [x, y] = labelPoint(f.geometry), area = l ? listingArea(l, f.properties.a) : f.properties.a;
  return (!r.area || contains({ type: 'Polygon', coordinates: [[...r.area, r.area[0]]] }, x, y)) && (!r.ko_id || f.properties.ko === r.ko_id)
    && (!r.min_area_m2 || (area != null && area >= r.min_area_m2)) && (!r.max_area_m2 || (area != null && area <= r.max_area_m2))
    && (!r.land_type || landMatches(r.land_type, l?.land_type ?? landTypeFor('zemljiste', f.properties.use)));
}
const priceOk = (r: BuyerReq, ol: OwnerLand) => !r.budget_eur || !ol.min_price_eur || ol.min_price_eur <= r.budget_eur;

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
  // mobitel: pregled ne šalje SMS, nego kod pokaže na zaslonu
  if (P === '/api/auth/phone/start' || P === '/api/auth/phone/verify') {
    const phone = demoPhone(String(b.phone ?? ''));
    s.codes ??= {};
    if (P.endsWith('start')) {
      s.codes[phone] = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
      return out({ phone, minutes: 10, testCode: s.codes[phone] });
    }
    if (!s.codes[phone] || s.codes[phone] !== b.code) throw err(400, 'Kod nije točan');
    const mine = me(s), owner = s.users.find((x) => x.phone === phone);
    if (!mine && !owner && !b.name) return out({ needName: true });
    delete s.codes[phone];
    if (mine && owner && owner.id !== mine.id) throw err(409, 'Taj broj već ima svoj račun. Odjavi se i prijavi tim brojem.');
    let u = mine ?? owner;
    if (!u) { u = { id: uid(), email: '', password: '', display_name: String(b.name), role: 'user' }; s.users.push(u); }
    u.phone = phone;
    return out({ token: u.id });
  }
  if (P === '/api/me') {
    const u = needMe(s);
    const unread = s.msgs.filter((x) => !x.read_at && x.sender_id !== u.id && s.convs.some((c) => c.id === x.conversation_id && (c.buyer_id === u.id || c.owner_id === u.id))).length;
    if (method === 'DELETE') {
      if (!u.email) { if (!b.code || s.codes?.[u.phone ?? ''] !== b.code) throw err(400, 'Kod nije točan'); }
      else if (u.password && b.password !== u.password) throw err(400, 'Pogrešna lozinka');
      s.users = s.users.filter((x) => x.id !== u.id);
      s.listings = s.listings.filter((x) => x.owner_id !== u.id);
      s.convs = s.convs.filter((c) => c.buyer_id !== u.id && c.owner_id !== u.id);
      delete s.favs[u.id];
      return out({ ok: true });
    }
    return out({ id: u.id, email: u.email || null, phone: u.phone ?? null, has_password: !!u.email, display_name: u.display_name, role: u.role, unread, notifications: s.notifs.filter((n) => n.user_id === u.id && !n.read_at).length, has_recovery: !!u.recovery });
  }
  // --- račun (faza 3) ---
  if (P === '/api/auth/recovery/issue') {
    const u = needMe(s);
    if (u.password && b.password !== u.password) throw err(400, 'Pogrešna lozinka');
    const code = recoveryCode();
    u.recovery = normCode(code);
    return out({ code });
  }
  if (P === '/api/auth/recover') {
    const u = s.users.find((x) => x.email === String(b.email ?? '').trim().toLowerCase());
    if (!u || !u.recovery || u.recovery !== normCode(String(b.code ?? ''))) throw err(400, 'Pogrešan e-mail ili kod za oporavak');
    if (String(b.password ?? '').length < 8) throw err(400, 'Lozinka mora imati barem 8 znakova');
    u.password = String(b.password); u.recovery = null;
    return out({ token: u.id, user: { id: u.id, email: u.email, display_name: u.display_name, role: u.role } });
  }
  if (P === '/api/auth/password') {
    const u = needMe(s);
    if (u.password && b.old !== u.password) throw err(400, 'Pogrešna lozinka');
    if (String(b.password ?? '').length < 8) throw err(400, 'Lozinka mora imati barem 8 znakova');
    u.password = String(b.password); u.recovery = null;
    return out({ token: u.id });
  }
  if (P === '/api/favorites/sync') {
    const u = needMe(s);
    const { parcels } = await load();
    s.favs[u.id] = [...new Set([...(s.favs[u.id] ?? []), ...((b.ids ?? []) as number[]).filter((id) => parcels.has(id))])];
    return out({ ids: s.favs[u.id] });
  }
  // demo nema adresni registar (DGU INSPIRE adrese uvozi pravi poslužitelj)
  if (P === '/api/addresses') {
    // PROBNE adrese (izmišljena "Probna ulica" uz stvarne kuće), da se tražilica adresa može isprobati
    const { list, kos } = await load();
    const fold = (x: string) => x.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const words = fold(qp.get('q') ?? '').split(/[\s,]+/).filter(Boolean);
    if (!words.length) return out([]);
    const houses = list.filter((f) => /^(KUĆA|DVORIŠTE|ZGRADA|STAMBENA)/.test(f.properties.use)).slice(0, 400);
    const hits = houses.map((f, i) => {
      const town = kos.find((k) => k.id === f.properties.ko)?.name ?? '';
      const t = town.charAt(0) + town.slice(1).toLowerCase();
      const c = labelPoint(f.geometry);
      return { id: f.properties.id, label: `Probna ulica ${i + 1}, ${t}`, town: t, lng: c[0], lat: c[1] };
    }).filter((h) => words.every((w) => fold(h.label).split(/[\s,]+/).some((x) => x.startsWith(w))));
    return out(hits.slice(0, 8));
  }
  if (P === '/api/public-assets') return out({ source: null, snapshot: null, operator: (s.publicParcels ?? []).length });
  if (P === '/api/admin/public-parcels') {
    needMe(s);
    const { parcels } = await load();
    if (method === 'POST') {
      const f = [...parcels.values()].find((x) => x.properties.ko === Number(b.koId) && x.properties.broj === String(b.broj ?? '').trim());
      if (!f) throw err(404, 'Čestica nije pronađena');
      s.publicParcels = [...(s.publicParcels ?? []).filter((x) => x.parcel_id !== f.properties.id), { parcel_id: f.properties.id, note: b.note ?? null, added_at: now() }];
      return out({ ok: true, parcel_id: f.properties.id });
    }
    return out(await Promise.all((s.publicParcels ?? []).map(async (x) => ({ ...x, broj: parcels.get(x.parcel_id)?.properties.broj ?? '', ko_name: await koName(parcels.get(x.parcel_id)?.properties.ko ?? 0) }))));
  }
  if ((m = P.match(/^\/api\/admin\/public-parcels\/(\d+)$/))) {
    needMe(s);
    s.publicParcels = (s.publicParcels ?? []).filter((x) => x.parcel_id !== Number(m![1]));
    return out({ ok: true });
  }

  // --- privatna karta (oglasi s drugih stranica) i jednokratna poveznica za prodavatelja ---
  if (P.startsWith('/api/leads') || P.startsWith('/api/lead-link/')) {
    s.leads ??= [];
    const { parcels } = await load();
    const { kos } = await load();
    const view = async (l: DemoLead): Promise<Lead> => {
      const f = l.parcel_id ? parcels.get(l.parcel_id) : undefined;
      const { user_id: _u, token: _t, ...rest } = l;
      return { ...rest, link_active: !!l.token && !l.revoked_at && !l.answered_at && Date.parse(l.expires_at!) > Date.now(),
        broj: f?.properties.broj ?? null, ko_id: f?.properties.ko ?? null, ko_name: f ? kos.find((k) => k.id === f.properties.ko)?.name ?? null : null,
        parcel_geom: f ? (f.geometry.type === 'Polygon' ? { type: 'MultiPolygon', coordinates: [f.geometry.coordinates] } : f.geometry) : null } as Lead;
    };
    if ((m = P.match(/^\/api\/lead-link\/([\w-]+)$/))) {
      const l = s.leads.find((x) => x.token === m![1]);
      if (!l) throw err(404, 'Poveznica ne postoji');
      if (l.revoked_at) throw err(410, 'Kupac je povukao poveznicu');
      if (Date.parse(l.expires_at!) < Date.now()) throw err(410, 'Poveznica je istekla');
      if (method === 'GET') return out({ title: l.title, place: l.place, lng: l.lng, lat: l.lat, area_m2: l.area_m2, expires_at: l.expires_at, near_m: 120 });
      const f = parcels.get(Number(b.parcel_id));
      if (!f) throw err(400, 'Nema te čestice');
      l.parcel_id = f.properties.id; l.entrance_lng = b.entrance.lng; l.entrance_lat = b.entrance.lat; l.answered_at = now(); l.seen = false; l.token = null;
      return out({ ok: true });
    }
    const u = needMe(s);
    const mine = s.leads.filter((l) => l.user_id === u.id);
    if (P === '/api/leads' && method === 'GET') {
      const list = await Promise.all(mine.sort((a, c) => c.created_at.localeCompare(a.created_at)).map(view));
      return out({ leads: list, unread: list.filter((l) => l.answered_at && !l.seen).length, max: 200 });
    }
    if (P === '/api/leads') {
      if (!String(b.title ?? '').trim()) throw err(400, 'Upiši naslov');
      if (mine.length >= 200) throw err(400, 'Najviše 200 spremljenih oglasa');
      const l: DemoLead = { id: uid(), user_id: u.id, url: b.url ?? null, title: String(b.title).trim(), place: b.place ?? null, lng: b.lng ?? null, lat: b.lat ?? null, area_m2: b.area_m2 ?? null, price_eur: b.price_eur ?? null, note: b.note ?? null,
        created_at: now(), updated_at: now(), linked_at: null, expires_at: null, revoked_at: null, answered_at: null, seen: false, parcel_id: null, entrance_lng: null, entrance_lat: null, token: null };
      s.leads.push(l);
      return out(await view(l));
    }
    if ((m = P.match(/^\/api\/leads\/([\w-]+)(?:\/(link|revoke|seen))?$/))) {
      const l = mine.find((x) => x.id === m![1]);
      if (!l) throw err(404, 'Nema tog oglasa');
      if (m[2] === 'link') {
        if (l.answered_at) throw err(409, 'Prodavatelj je već odgovorio');
        l.token = Array.from(crypto.getRandomValues(new Uint8Array(18)), (x) => x.toString(16).padStart(2, '0')).join('');
        l.linked_at = now(); l.expires_at = new Date(Date.now() + 14 * 86400000).toISOString(); l.revoked_at = null;
        return out({ token: l.token, path: `/odgovor/${l.token}`, expires_at: l.expires_at });
      }
      if (m[2] === 'revoke') { if (!l.answered_at) l.revoked_at = now(); return out({ ok: true }); }
      if (m[2] === 'seen') { l.seen = b.seen !== false; return out({ ok: true }); }
      if (method === 'DELETE') { s.leads = s.leads.filter((x) => x !== l); return out({ ok: true }); }
      if (l.answered_at && ['url', 'title', 'place', 'lng', 'lat', 'area_m2'].some((k) => k in b && b[k] !== (l as any)[k])) throw err(409, 'Prodavatelj je već odgovorio: mijenjati se mogu samo cijena i bilješka');
      Object.assign(l, Object.fromEntries(Object.entries(b).filter(([k]) => ['url', 'title', 'place', 'lng', 'lat', 'area_m2', 'price_eur', 'note'].includes(k))), { updated_at: now() });
      return out(await view(l));
    }
  }
  // GURS (Slovenija) dohvaća samo pravi poslužitelj
  if (P === '/api/si/parcels') throw err(502, 'GURS u pregledu nije dostupan');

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
    if (method !== 'DELETE') assertTradableDemo(s, [f]);
    const cur = new Set(s.interests[id] ?? []);
    if (method === 'DELETE') cur.delete(u.id); else cur.add(u.id);
    s.interests[id] = [...cur];
    return out(await parcelView(s, f));
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)$/))) {
    const f = (await load()).parcels.get(Number(m[1]));
    if (!f) throw err(404, 'Nema čestice');
    return out(await parcelView(s, f, qp.get('oglas')));
  }
  if (P === '/api/around') {
    const [w, so, e, n] = (qp.get('bbox') ?? '').split(',').map(Number);
    const near = (fs: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, any>[]) => fs.filter((f) => { const [a, b1, c, d] = bbox(f.geometry); return a < e && c > w && b1 < n && d > so; }).slice(0, 600).map((f) => f.geometry);
    const { list, buildings } = await load();
    return out({ parcels: near(list), buildings: near(buildings) });
  }
  if (P === '/api/listings/live') {
    const [w, so, e, n] = (qp.get('bbox') ?? '').split(',').map(Number), deal = qp.get('deal') ?? 'prodaja';
    const res = [];
    for (const l of s.listings.filter((x) => isLive(x) && x.deal === deal)) {
      const fs = await parcelsOf(l);
      if (!fs.length) continue;
      const [lng, lat] = labelPoint(fs[0].geometry);
      if (lng < w || lng > e || lat < so || lat > n) continue;
      const big = [...fs].sort((a, c) => c.properties.a - a.properties.a)[0];
      res.push({ id: l.id, kind: l.kind, land_type: l.land_type, deal: l.deal, property: l.property, building: await buildingOf(l), geometry: union(fs), title: l.title, price_eur: l.price_eur, lng, lat, parcel_id: l.parcel_ids[0], parcel_ids: l.parcel_ids,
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
      res.push({ l, centre: labelPoint(union(fs)) as [number, number], area: listingArea(l, fs.reduce((t, f) => t + f.properties.a, 0)),
        use: isLand(l.land_type) || (l.land_type === 'kuca' && l.deal === 'prodaja') ? big.properties.use || null : l.land_type as string });
    }
    return res;
  };
  if (P === '/api/listings/radius') {
    const c: [number, number] = [Number(qp.get('lng')), Number(qp.get('lat'))], r = Number(qp.get('r'));
    if (!(r >= 10 && r <= 50000)) throw err(400, 'Neispravan polumjer');
    const offset = Number(qp.get('offset') ?? 0), limit = Number(qp.get('limit') ?? 30);
    const deal = qp.get('deal') ?? 'prodaja';
    const hits = (await liveCentres()).filter((x) => x.l.deal === deal).map((x) => ({ ...x, d: Math.round(distance(c, x.centre)) })).filter((x) => x.d <= r).sort((a, z) => a.d - z.d);
    return out({ total: hits.length, items: hits.slice(offset, offset + limit).map(({ l, centre, area, use, d }) => ({
      id: l.id, title: l.title, kind: l.kind, land_type: l.land_type, deal: l.deal, price_eur: l.price_eur, area_m2: area, parcel_id: l.parcel_ids[0], use, lng: centre[0], lat: centre[1], dist_m: d })) });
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
  // --- faza 4: teren, okolica, planovi, slični oblici, pametna pretraga ---
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/terrain$/))) {
    const f = (await load()).parcels.get(Number(m[1]));
    if (!f) throw err(404, 'Čestica nije pronađena');
    const pr = f.properties;
    return out({ terrain: pr.sl == null ? null : { slope_pct: pr.sl, aspect_deg: pr.asp ?? null, elev_min: pr.h?.[0] ?? 0, elev_max: pr.h?.[1] ?? 0 }, source: 'Mapzen Terrain Tiles' });
  }
  // klima je izračun za isječak, a prognoza i zrak su snimka s datumom izvoza (npm run export:weather -w api)
  if ((m = P.match(/^\/api\/parcels\/\d+\/(climate|weather)$/))) {
    const { climate, forecast, air, flood } = await fetch(`${BASE}demo/vrijeme.json`).then((r) => r.json());
    return out(m[1] === 'climate' ? { climate, sea: null, flood: flood ?? null } : { forecast, air, sea: null });
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/nearby$/))) {
    // PROBNI sadržaji (izmišljene točke), da se okolica može isprobati
    const f = (await load()).parcels.get(Number(m[1]));
    if (!f) throw err(404, 'Čestica nije pronađena');
    const c = labelPoint(f.geometry) as [number, number];
    const pois = await probePois();
    const items = ['school', 'kindergarten', 'shop', 'pharmacy', 'hospital'].map((kind) => {
      const best = pois.filter((x) => x.kind === kind).map((x) => ({ ...x, d: distance(c, x.c) })).sort((a, b) => a.d - b.d)[0];
      return best ? { kind, name: best.name, distance_m: Math.round(best.d) } : null;
    }).filter(Boolean);
    return out({ as_of: 'probni podaci', items });
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/plans$/))) {
    const f = (await load()).parcels.get(Number(m[1]));
    if (!f) throw err(404, 'Čestica nije pronađena');
    const [x, y] = toHtrs(labelPoint(f.geometry) as [number, number]);
    const catalog: Record<string, [string, string, number, number, number, number][]> = await fetch(`${import.meta.env.BASE_URL}demo/planovi.json`).then((r) => r.json()).catch(() => ({}));
    const ko = await koName(f.properties.ko);
    const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    const hits = Object.entries(catalog).flatMap(([county, list]) => list.filter(([, , a, b, c, d]) => a <= x && x <= c && b <= y && y <= d).map(([id, title, a, b, c, d]) => {
      const rev = id.match(/[_-]R(\d+)[_-]/);
      return { key: [fold(title).includes(fold(ko)) ? 0 : 1, /[_-]GP[_-]/.test(id) ? 0 : 1, rev ? -Number(rev[1]) : 0, (c - a) * (d - b)], county, id, title, wms: `https://gis1.mgipu.hr/srv1/PPRasterZ${county}_Public/wms` };
    }));
    hits.sort((p, r) => p.key[0] - r.key[0] || p.key[1] - r.key[1] || p.key[2] - r.key[2] || p.key[3] - r.key[3]);
    return out({ source: 'https://ispu.mgipu.hr/', plans: hits.slice(0, 35).map(({ key: _k, ...rest }) => rest) });
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/similar$/)) || P === '/api/parcels/find') {
    const { list, parcels } = await load();
    const local = (f: Feature) => polys(f.geometry).map((rings) => rings.map((r) => r.map((c) => toHtrs(c as [number, number]))));
    let q = b as any;
    let target: ReturnType<typeof variants> | null = null;
    let self: number | null = null;
    if (m) {
      const f = parcels.get(Number(m[1]));
      if (!f) throw err(404, 'Čestica nije pronađena');
      self = f.properties.id;
      const c = labelPoint(f.geometry);
      const tol = (q.tolerance ?? 20) / 100;
      q = { near: { lng: c[0], lat: c[1], radiusM: q.radiusM ?? 3000 }, minArea: f.properties.a * (1 - tol), maxArea: f.properties.a * (1 + tol), shapeThreshold: q.threshold ?? 0.7, limit: q.limit ?? 20 };
      target = variants(maskOf(local(f)));
    } else if (q.shape?.length >= 3) target = variants(maskOf([[[...q.shape, q.shape[0]]]]));
    const near = q.near ?? (q.drive ? { lng: q.drive.lng, lat: q.drive.lat, radiusM: q.drive.minutes * 1750 } : null);
    if (!near && !q.koIds?.length && !q.bbox && !q.area && !q.everywhere) throw err(400, 'Odaberi mjesto, katastarsku općinu ili dio karte');
    // klima je u pregledu jedna za cijeli isječak oko Varaždina
    const wish = q.minSunHours ?? q.maxFrostDays ?? q.maxRainDays ?? q.maxHotDays;
    const year = wish != null || q.sort === 'sunny' ? (await fetch(`${BASE}demo/vrijeme.json`).then((r) => r.json())).climate.year : null;
    if (year && !(year.sun_hours >= (q.minSunHours ?? 0) && year.frost_days <= (q.maxFrostDays ?? 366) && year.rain_days <= (q.maxRainDays ?? 366) && year.hot_days <= (q.maxHotDays ?? 366))) return out({ total: 0, capped: false, items: [] });
    // OpenStreetMap u pregledu nema: PROBNE točke sadržaja i vrijeme vožnje iz zračne udaljenosti
    const pois = q.amenities ? await probePois() : null;
    const ring = q.area ? [...q.area, q.area[0]] as [number, number][] : null;
    const ASP: Record<string, [number, number]> = { N: [315, 45], E: [45, 135], S: [135, 225], W: [225, 315] };
    const deal: Deal = q.deal ?? 'prodaja';
    const live = s.listings.filter((x) => isLive(x) && x.deal === deal).sort((x, y) => x.price_eur - y.price_eur);
    /** Najjeftiniji oglas na čestici koji zadovoljava uvjete nekretnine, najprije tražene vrste. */
    const listingOn = (id: number) => {
      const fit = live.filter((x) => x.parcel_ids.includes(id) && (q.minLiving == null || (x.property.living_m2 ?? -1) >= q.minLiving) && (q.maxLiving == null || (x.property.living_m2 ?? Infinity) <= q.maxLiving)
        && (q.minRooms == null || (x.property.rooms ?? -1) >= q.minRooms) && (!q.exchange || x.exchange));
      const best = fit.find((x) => q.landTypes?.includes(x.land_type)) ?? fit[0];
      return best && { ...best, more: fit.length - 1 };
    };
    let items = list.filter((f) => {
      const pr = f.properties;
      if (pr.id === self || /^(PUT|CESTA|ULICA|NERAZVRSTANA|VODOTOK|POTOK|KANAL)/.test(pr.use)) return false;
      if (q.koIds?.length && !q.koIds.includes(pr.ko)) return false;
      if (q.minArea != null && pr.a < q.minArea) return false;
      if (q.maxArea != null && pr.a > q.maxArea) return false;
      const built = /^(KUĆA|DVORIŠTE|ZGRADA|STAMBENA)/.test(pr.use);
      if (q.built === 'empty' && built) return false;
      if (q.built === 'has' && !built) return false;
      const l = listingOn(pr.id);
      if (q.landTypes?.length && !q.landTypes.includes(l?.land_type ?? landTypeFor(built ? 'kuca' : 'zemljiste', pr.use))) return false;
      if (q.maxSlope != null && !(pr.sl != null && pr.sl <= q.maxSlope)) return false;
      if (q.aspect && pr.asp != null) { const [lo, hi] = ASP[q.aspect]; if (lo > hi ? !(pr.asp >= lo || pr.asp < hi) : !(pr.asp >= lo && pr.asp < hi)) return false; }
      if ((q.listedOnly || q.everywhere || deal === 'najam' || q.maxPrice != null || q.minLiving != null || q.maxLiving != null || q.minRooms != null || q.exchange) && !l) return false;
      if (q.maxPrice != null && l!.price_eur > q.maxPrice) return false;
      if (q.maxPricePerM2 != null && (!l || !(l.price_eur / (listingArea(l, pr.a) ?? 0) <= q.maxPricePerM2))) return false;
      if (q.minWidth != null && !((pr.w ?? 0) >= q.minWidth)) return false;
      if (q.minLength != null && !((pr.l ?? 0) >= q.minLength)) return false;
      if (q.axis && pr.ax !== q.axis) return false;
      if (q.maxRoadM != null && !(pr.rd != null && pr.rd <= q.maxRoadM)) return false;
      if (q.maxCoastKm != null && !(pr.sea != null && pr.sea <= q.maxCoastKm)) return false;
      if (!q.includePublic && publicDemo(s, f)) return false;
      const c = labelPoint(f.geometry) as [number, number];
      if (q.bbox && !(c[0] >= q.bbox[0] && c[0] <= q.bbox[2] && c[1] >= q.bbox[1] && c[1] <= q.bbox[3])) return false;
      if (ring && !contains(ring as any, c[0], c[1])) return false;
      if (pois) for (const [kind, km] of Object.entries(q.amenities as Record<string, number>)) {
        if (!pois.filter((p) => p.kind === kind).some((p) => distance(c, p.c) <= km * 1000)) return false;
      }
      return true;
    }).map((f) => {
      const c = labelPoint(f.geometry) as [number, number];
      const l = listingOn(f.properties.id);
      const built = /^(KUĆA|DVORIŠTE|ZGRADA|STAMBENA)/.test(f.properties.use);
      return { f, id: f.properties.id, broj: f.properties.broj, area_m2: f.properties.a, ko: f.properties.ko, ko_name: '', use: f.properties.use || null,
        land_type: l?.land_type ?? landTypeFor(built ? 'kuca' : 'zemljiste', f.properties.use), built, lng: c[0], lat: c[1], slope_pct: f.properties.sl ?? null, aspect_deg: f.properties.asp ?? null,
        distance_m: near ? Math.round(distance(c, [near.lng, near.lat])) : null, listing: l ? { id: l.id, title: l.title, deal: l.deal, price_eur: l.price_eur, property: l.property, more: l.more } : null, score: undefined as number | undefined,
        climate: year ?? undefined, width_m: f.properties.w ?? null, length_m: f.properties.l ?? null, axis: f.properties.ax ?? null,
        // PROBNO: vožnja ~45 km/h po cestama koje su oko 1,3 puta dulje od zračne crte
        minutes: q.drive ? Math.round((distance(c, [q.drive.lng, q.drive.lat]) * 1.3) / 750) : undefined };
    }).filter((x) => (!near || x.distance_m! <= near.radiusM) && (!q.drive || x.minutes! <= q.drive.minutes));
    if (target) {
      for (const x of items) x.score = Math.round(similarity(target, maskOf(local(x.f))) * 100);
      items = items.filter((x) => x.score! >= (q.shapeThreshold ?? 0.7) * 100).sort((a, c) => c.score! - a.score!);
    } else {
      const sort = q.sort ?? 'best';
      const by: Record<string, (a: typeof items[0], c: typeof items[0]) => number> = {
        best: (a, c) => Number(!a.listing) - Number(!c.listing) || (a.distance_m ?? 0) - (c.distance_m ?? 0),
        small: (a, c) => a.area_m2 - c.area_m2, large: (a, c) => c.area_m2 - a.area_m2,
        near: (a, c) => (a.distance_m ?? 0) - (c.distance_m ?? 0), cheap: (a, c) => (a.listing?.price_eur ?? Infinity) - (c.listing?.price_eur ?? Infinity),
      };
      items.sort(by[sort] ?? by.best);
    }
    const page = items.slice(q.offset ?? 0, (q.offset ?? 0) + (q.limit ?? 20));
    for (const x of page) x.ko_name = await koName(x.ko);
    return out({ total: items.length, capped: false, items: page.map(({ f: _f, ko: _k, ...rest }) => rest) });
  }
  if ((m = P.match(/^\/api\/parcels\/(\d+)\/comparables$/))) {
    const id = Number(m[1]);
    const f = (await load()).parcels.get(id);
    if (!f) throw err(404, 'Nema čestice');
    const all = await liveCentres();
    const oglas = qp.get('oglas');
    const own = all.sort((x, y) => y.l.deal.localeCompare(x.l.deal)).find((x) => x.l.parcel_ids.includes(id) && (!oglas || x.l.id === oglas));
    const deal = own?.l.deal ?? 'prodaja';
    const base = own?.area ? { area: own.area, use: own.use, centre: own.centre } : { area: f.properties.a, use: f.properties.use || null, centre: labelPoint(f.geometry) as [number, number] };
    const rows = all.flatMap((x) => (x.area ? [{ ...x, area: x.area }] : [])).filter((x) => x.l !== own?.l && x.l.deal === deal && x.use === base.use && x.area >= base.area * COMPARABLE.minRatio && x.area <= base.area * COMPARABLE.maxRatio)
      .map((x) => ({ ...x, d: Math.round(distance(base.centre, x.centre)) })).filter((x) => x.d <= COMPARABLE.radiusM).sort((a, z) => a.d - z.d);
    const per = rows.map((x) => x.l.price_eur / x.area), enough = rows.length >= COMPARABLE.minCount, k = deal === 'najam' ? 1e4 : 100, r2 = (v: number) => Math.round(v * k) / k;
    return out({ use: base.use, deal, land_type: own?.l.land_type ?? null, count: rows.length, enough, median_eur_m2: enough ? r2(median(per)) : null, min_eur_m2: enough ? r2(Math.min(...per)) : null, max_eur_m2: enough ? r2(Math.max(...per)) : null,
      this_eur_m2: own?.area ? r2(own.l.price_eur / own.area) : null,
      items: enough ? rows.slice(0, 8).map((x) => ({ id: x.l.id, title: x.l.title, price_eur: x.l.price_eur, area_m2: x.area, dist_m: x.d, parcel_id: x.l.parcel_ids[0] })) : [] });
  }
  if (P === '/api/parcels/export') {
    const { parcels } = await load();
    const fs = (b.ids as number[] ?? []).map((id) => parcels.get(id)).filter(Boolean) as Feature[];
    return out({ type: 'FeatureCollection', features: await Promise.all(fs.map(async (f) => ({ type: 'Feature', geometry: f.geometry, properties: {
      id: f.properties.id, broj: f.properties.broj, ko: await koName(f.properties.ko), ko_id: f.properties.ko, povrsina_m2: Math.round(f.properties.a), namjena: f.properties.use || null,
      najam_eur: s.listings.find((l) => isLive(l) && l.deal === 'najam' && l.parcel_ids.includes(f.properties.id))?.price_eur ?? null,
      cijena_eur: s.listings.find((l) => isLive(l) && l.deal === 'prodaja' && l.parcel_ids.includes(f.properties.id))?.price_eur ?? null } }))) });
  }

  // --- tržište ---
  if (P.startsWith('/api/land') || P.startsWith('/api/requests') || P.startsWith('/api/inquiries') || P.startsWith('/api/offers') || P === '/api/demand/cells' || P === '/api/admin/reports'
      || /^\/api\/conversations\/[\w-]+\/(offers|end|block|report)$/.test(P)) {
    const M = mk(s);
    const { parcels } = await load();
    const viewReq = async (r: BuyerReq) => ({ id: r.id, name: r.name, ko_id: r.ko_id, ko_name: r.ko_id ? await koName(r.ko_id) : null, min_area_m2: r.min_area_m2, max_area_m2: r.max_area_m2, budget_eur: r.budget_eur,
      land_type: r.land_type, note: r.note, include_private: r.include_private, share_demand: r.share_demand, paused: r.paused, created_at: r.created_at,
      area: r.area ? { type: 'Polygon', coordinates: [[...r.area, r.area[0]]] } : null });
    const demandFor = (f: Feature, uid0: string) => new Set(M.requests.filter((r) => r.share_demand && !r.paused && r.user_id !== uid0 && reqMatches(r, f)).map((r) => r.user_id)).size;
    const convOf = (id: string, u: User) => {
      const c = s.convs.find((x) => x.id === id);
      if (!c) throw err(404, 'Razgovor nije pronađen');
      if (c.owner_id !== u.id && c.buyer_id !== u.id) throw err(403, 'Nemaš pristup');
      return c;
    };
    const offersOf = (cid: string, u: User) => {
      M.offers.filter((o) => o.conversation_id === cid && o.status === 'open' && o.expires_at && Date.parse(o.expires_at) < Date.now()).forEach((o) => { o.status = 'expired'; });
      return M.offers.filter((o) => o.conversation_id === cid).map((o) => ({ id: o.id, price_eur: o.price_eur, conditions: o.conditions, expires_at: o.expires_at, status: o.status, created_at: o.created_at, responded_at: o.responded_at, mine: o.sender_id === u.id }));
    };
    const newConv = (parcelId: number, owner: string, buyer: string, priv: boolean, title: string) => {
      let c = s.convs.find((x) => !x.listing_id && x.parcel_id === parcelId && x.owner_id === owner && x.buyer_id === buyer);
      if (!c) { c = { id: uid(), listing_id: null, parcel_id: parcelId, owner_id: owner, buyer_id: buyer, created_at: now(), title, private: priv, ended_at: null }; s.convs.push(c); }
      else { c.ended_at = null; if (priv) c.private = true; }
      return c;
    };
    const parcelTitle = async (id: number) => { const f = parcels.get(id)!; return `k.č. ${f.properties.broj}, K.O. ${(await koName(f.properties.ko)).replace(/\p{L}+/gu, (w) => w[0] + w.slice(1).toLowerCase())}`; };

    if (P === '/api/land' && method === 'GET') {
      const u = needMe(s);
      return out(await Promise.all(M.land.filter((x) => x.user_id === u.id).map(async (x) => {
        const f = parcels.get(x.parcel_id)!;
        return { id: x.id, parcel_id: x.parcel_id, mode: x.mode, min_price_eur: x.min_price_eur, exchange: x.exchange, created_at: x.created_at, broj: f.properties.broj, area_m2: f.properties.a,
          ko_name: await koName(f.properties.ko), use: f.properties.use || null, geometry: f.geometry, interested: (s.interests[x.parcel_id] ?? []).filter((y) => y !== u.id).length,
          demand: demandRange(demandFor(f, u.id)), pending: M.inquiries.filter((i) => i.land_id === x.id && i.status === 'pending').length };
      })));
    }
    if ((m = P.match(/^\/api\/land\/(\d+)$/))) {
      const u = needMe(s);
      const pid = Number(m[1]);
      if (!parcels.get(pid)) throw err(404, 'Čestica nije pronađena');
      if (method === 'PUT' && b.mode !== 'curious') assertTradableDemo(s, [parcels.get(pid)]);
      if (method === 'DELETE') {
        s.convs.filter((c) => !c.listing_id && c.parcel_id === pid && c.owner_id === u.id && c.private).forEach((c) => { c.ended_at ??= now(); });
        const gone = M.land.find((x) => x.parcel_id === pid && x.user_id === u.id);
        M.land = M.land.filter((x) => x !== gone);
        M.inquiries = M.inquiries.filter((i) => i.land_id !== gone?.id);
        return out({ ok: true });
      }
      if (!['curious', 'private', 'public'].includes(b.mode)) throw err(400, 'Odaberi način');
      let x = M.land.find((y) => y.parcel_id === pid && y.user_id === u.id);
      const was = x?.mode;
      if (!x) { x = { id: uid(), user_id: u.id, parcel_id: pid, mode: b.mode, min_price_eur: null, exchange: false, created_at: now() }; M.land.push(x); }
      x.mode = b.mode; x.min_price_eur = b.minPriceEur ?? null; x.exchange = !!b.exchange;
      if (x.mode === 'curious') M.inquiries.filter((i) => i.land_id === x!.id && i.status === 'pending').forEach((i) => { i.status = 'declined'; });
      if (x.mode === 'public' && was !== 'public') for (const w of new Set([...Object.entries(s.favs).filter(([, ids]) => ids.includes(pid)).map(([k]) => k), ...(s.interests[pid] ?? [])])) {
        if (w !== u.id) notify(s, w, 'listed', `Vlasnik čestice k.č. ${parcels.get(pid)!.properties.broj} koju pratiš otvoren je za prodaju`, null, pid);
      }
      return out({ id: x.id, mode: x.mode });
    }
    if ((m = P.match(/^\/api\/land\/(\d+)\/demand$/))) {
      const u = needMe(s);
      const f = parcels.get(Number(m[1]));
      if (!f) throw err(404, 'Čestica nije pronađena');
      return out({ requests: demandRange(demandFor(f, u.id)), trend: null, interested: (s.interests[f.properties.id] ?? []).filter((y) => y !== u.id).length });
    }
    if ((m = P.match(/^\/api\/land\/([\w-]+)\/contact$/))) {
      const u = needMe(s);
      const ol = M.land.find((x) => x.id === m![1] && x.mode === 'public');
      if (!ol) throw err(404, 'Vlasnik više nije otvoren za prodaju');
      if (ol.user_id === u.id) throw err(400, 'Ne možeš pisati sam sebi');
      if (blockedDemo(s, ol.user_id, u.id)) throw err(403, 'Ne možeš pisati ovom korisniku');
      if (!String(b.body ?? '').trim()) throw err(400, 'Poruka je prazna');
      const c = newConv(ol.parcel_id, ol.user_id, u.id, false, await parcelTitle(ol.parcel_id));
      s.msgs.push({ id: uid(), conversation_id: c.id, sender_id: u.id, body: String(b.body).trim(), created_at: now(), read_at: null });
      notify(s, ol.user_id, 'message', `Nova poruka za k.č. ${parcels.get(ol.parcel_id)!.properties.broj}`, null, ol.parcel_id);
      return out({ conversationId: c.id });
    }
    if (P === '/api/requests') {
      const u = needMe(s);
      if (method === 'GET') return out(await Promise.all(M.requests.filter((r) => r.user_id === u.id).sort((a, z) => z.created_at.localeCompare(a.created_at)).map(viewReq)));
      if (!String(b.name ?? '').trim()) throw err(400, 'Upiši naziv');
      if (!b.area && !b.koId) throw err(400, 'Odaberi područje ili katastarsku općinu');
      const r: BuyerReq = { id: uid(), user_id: u.id, name: String(b.name).trim(), area: b.area ?? null, ko_id: b.koId ?? null, min_area_m2: b.minAreaM2 ?? null, max_area_m2: b.maxAreaM2 ?? null,
        budget_eur: b.budgetEur ?? null, land_type: b.landType ?? null, note: b.note ?? '', include_private: b.includePrivate ?? true, share_demand: b.shareDemand ?? true, paused: false, created_at: now() };
      M.requests.push(r);
      return out(await viewReq(r));
    }
    if ((m = P.match(/^\/api\/requests\/([\w-]+)$/))) {
      const u = needMe(s);
      const r = M.requests.find((x) => x.id === m![1] && x.user_id === u.id);
      if (!r) throw err(404, 'Zahtjev nije pronađen');
      if (method === 'DELETE') { M.requests = M.requests.filter((x) => x !== r); M.inquiries = M.inquiries.filter((i) => i.request_id !== r.id); return out({ ok: true }); }
      if (b.paused !== undefined) r.paused = b.paused;
      if (b.shareDemand !== undefined) r.share_demand = b.shareDemand;
      if (b.includePrivate !== undefined) r.include_private = b.includePrivate;
      if (b.budgetEur !== undefined) r.budget_eur = b.budgetEur;
      return out(await viewReq(r));
    }
    if ((m = P.match(/^\/api\/requests\/([\w-]+)\/matches$/))) {
      const u = needMe(s);
      const r = M.requests.find((x) => x.id === m![1] && x.user_id === u.id);
      if (!r) throw err(404, 'Zahtjev nije pronađen');
      const listings = [];
      for (const l of s.listings.filter((x) => isLive(x) && x.deal === 'prodaja' && x.owner_id !== u.id && (!r.budget_eur || x.price_eur <= r.budget_eur))) {
        const f = l.parcel_ids.map((id) => parcels.get(id)!).find((x) => x && reqMatches(r, x, l));
        if (f) listings.push({ id: l.id, title: l.title, price_eur: l.price_eur, land_type: l.land_type, parcel_id: f.properties.id, broj: f.properties.broj, ko_name: await koName(f.properties.ko) });
      }
      const marks = await Promise.all(M.land.filter((x) => x.mode === 'public' && x.user_id !== u.id && reqMatches(r, parcels.get(x.parcel_id)!) && !s.listings.some((l) => isLive(l) && l.deal === 'prodaja' && l.parcel_ids.includes(x.parcel_id))).map(async (x) => {
        const f = parcels.get(x.parcel_id)!;
        return { land_id: x.id, parcel_id: x.parcel_id, broj: f.properties.broj, area_m2: f.properties.a, ko_name: await koName(f.properties.ko), owner_name: publicName(s.users.find((y) => y.id === x.user_id)?.display_name ?? '?'), exchange: x.exchange };
      }));
      const priv = !r.include_private ? [] : await Promise.all(M.land.filter((x) => x.mode === 'private' && x.user_id !== u.id && reqMatches(r, parcels.get(x.parcel_id)!) && priceOk(r, x) && !blockedDemo(s, x.user_id, u.id)).map(async (x) => {
        const f = parcels.get(x.parcel_id)!;
        const i = M.inquiries.find((y) => y.land_id === x.id && y.request_id === r.id);
        return { land_id: x.id, ko_name: await koName(f.properties.ko), approx_area_m2: Math.round(f.properties.a / 50) * 50, land_type: landTypeFor('zemljiste', f.properties.use), exchange: x.exchange, inquiry_status: i?.status ?? null, conversation_id: i?.conversation_id ?? null };
      }));
      return out({ listings, marks, private: priv });
    }
    if ((m = P.match(/^\/api\/requests\/([\w-]+)\/matches\/([\w-]+)\/interest$/))) {
      const u = needMe(s);
      const r = M.requests.find((x) => x.id === m![1] && x.user_id === u.id);
      const ol = M.land.find((x) => x.id === m![2] && x.mode === 'private');
      if (!r || !ol || ol.user_id === u.id || !reqMatches(r, parcels.get(ol.parcel_id)!) || !priceOk(r, ol)) throw err(404, 'Ova prilika više ne odgovara zahtjevu');
      if (M.inquiries.some((i) => i.request_id === r.id && i.land_id === ol.id)) throw err(409, 'Interes je već poslan');
      const i: Inquiry = { id: uid(), request_id: r.id, land_id: ol.id, note: b.note ?? '', budget_from: b.budgetFrom ?? null, budget_to: b.budgetTo ?? null, status: 'pending', conversation_id: null, created_at: now() };
      M.inquiries.push(i);
      notify(s, ol.user_id, 'private_inquiry', `Kupac se zanima za tvoju česticu k.č. ${parcels.get(ol.parcel_id)!.properties.broj} (privatno)`, null, ol.parcel_id);
      return out({ id: i.id, status: 'pending' });
    }
    if (P === '/api/inquiries') {
      const u = needMe(s);
      const mine = new Map(M.land.filter((x) => x.user_id === u.id).map((x) => [x.id, x]));
      return out(await Promise.all(M.inquiries.filter((i) => mine.has(i.land_id)).sort((a, z) => z.created_at.localeCompare(a.created_at)).map(async (i) => {
        const ol = mine.get(i.land_id)!, f = parcels.get(ol.parcel_id)!, r = M.requests.find((x) => x.id === i.request_id);
        return { id: i.id, note: i.note, budget_from: i.budget_from, budget_to: i.budget_to, status: i.status, conversation_id: i.conversation_id, created_at: i.created_at, parcel_id: ol.parcel_id, broj: f.properties.broj,
          ko_name: await koName(f.properties.ko), buyer_name: publicName(s.users.find((y) => y.id === r?.user_id)?.display_name ?? '?'), land_type: r?.land_type ?? null, min_area_m2: r?.min_area_m2 ?? null, max_area_m2: r?.max_area_m2 ?? null };
      })));
    }
    if ((m = P.match(/^\/api\/inquiries\/([\w-]+)\/(accept|decline)$/))) {
      const u = needMe(s);
      const i = M.inquiries.find((x) => x.id === m![1]);
      const ol = i && M.land.find((x) => x.id === i.land_id);
      const r = i && M.requests.find((x) => x.id === i.request_id);
      if (!i || !ol || !r || ol.user_id !== u.id) throw err(404, 'Upit nije pronađen');
      if (i.status !== 'pending') throw err(400, 'Na upit je već odgovoreno');
      if (m[2] === 'decline') { i.status = 'declined'; notify(s, r.user_id, 'private_inquiry', 'Vlasnik je odbio privatni upit', null); return out({ status: 'declined' }); }
      const c = newConv(ol.parcel_id, ol.user_id, r.user_id, true, await parcelTitle(ol.parcel_id));
      const budget = i.budget_from || i.budget_to ? `\n\nBudžet: ${[i.budget_from, i.budget_to].filter(Boolean).map((n) => `${n!.toLocaleString('hr-HR')} €`).join(' do ')}` : '';
      s.msgs.push({ id: uid(), conversation_id: c.id, sender_id: r.user_id, body: (i.note || 'Zanima me vaše zemljište.') + budget, created_at: now(), read_at: null });
      i.status = 'accepted'; i.conversation_id = c.id;
      notify(s, r.user_id, 'private_inquiry', `Vlasnik je prihvatio privatni upit za k.č. ${parcels.get(ol.parcel_id)!.properties.broj}`, null, ol.parcel_id);
      return out({ status: 'accepted', conversationId: c.id });
    }
    if ((m = P.match(/^\/api\/conversations\/([\w-]+)\/offers$/))) {
      const u = needMe(s);
      const c = convOf(m[1], u);
      if (method === 'POST') {
        if (c.ended_at) throw err(400, 'Razgovor je završen');
        if (blockedDemo(s, c.owner_id, c.buyer_id)) throw err(403, 'Razgovor je blokiran');
        const l = s.listings.find((x) => x.id === c.listing_id), least = MIN_PRICE[l?.deal ?? 'prodaja'];
        if (!(Number(b.priceEur) >= least)) throw err(400, `Upiši iznos (najmanje ${least} €)`);
        M.offers.filter((o) => o.conversation_id === c.id && o.status === 'open').forEach((o) => { o.status = 'replaced'; o.responded_at = now(); });
        M.offers.push({ id: uid(), conversation_id: c.id, sender_id: u.id, price_eur: Number(b.priceEur), conditions: b.conditions ?? '', expires_at: b.days ? new Date(Date.now() + b.days * 86400000).toISOString() : null, status: 'open', created_at: now(), responded_at: null });
        notify(s, u.id === c.owner_id ? c.buyer_id : c.owner_id, 'offer', `Nova ponuda: ${priceText(Number(b.priceEur), l ?? { land_type: 'livada' })}`, null, c.parcel_id ?? null);
      }
      return out(offersOf(c.id, u));
    }
    if ((m = P.match(/^\/api\/offers\/([\w-]+)\/(accept|decline|withdraw)$/))) {
      const u = needMe(s);
      const o = M.offers.find((x) => x.id === m![1]);
      if (!o) throw err(404, 'Ponuda nije pronađena');
      convOf(o.conversation_id, u);
      if (o.status !== 'open' || (o.expires_at && Date.parse(o.expires_at) < Date.now())) throw err(400, 'Ponuda više nije otvorena');
      const mine = o.sender_id === u.id;
      if (m[2] === 'withdraw' ? !mine : mine) throw err(403, m[2] === 'withdraw' ? 'Možeš povući samo svoju ponudu' : 'Na vlastitu ponudu ne možeš odgovoriti');
      o.status = { accept: 'accepted', decline: 'declined', withdraw: 'withdrawn' }[m[2]]!; o.responded_at = now();
      return out(offersOf(o.conversation_id, u));
    }
    if ((m = P.match(/^\/api\/conversations\/([\w-]+)\/(end|block|report)$/))) {
      const u = needMe(s);
      const c = convOf(m[1], u);
      const other = u.id === c.owner_id ? c.buyer_id : c.owner_id;
      if (m[2] === 'end') { c.ended_at ??= now(); M.offers.filter((o) => o.conversation_id === c.id && o.status === 'open').forEach((o) => { o.status = 'withdrawn'; }); return out({ ok: true }); }
      if (m[2] === 'block') {
        if (method === 'DELETE') M.blocks = M.blocks.filter(([a, z]) => !(a === u.id && z === other));
        else if (!M.blocks.some(([a, z]) => a === u.id && z === other)) M.blocks.push([u.id, other]);
        return out({ blocked: method !== 'DELETE' });
      }
      if (String(b.reason ?? '').trim().length < 3) throw err(400, 'Napiši razlog prijave');
      const rep = { id: uid(), reporter_id: u.id, reported_id: other, reason: String(b.reason).trim(), status: 'open', created_at: now(),
        evidence: { messages: s.msgs.filter((x) => x.conversation_id === c.id).slice(-50), offers: M.offers.filter((o) => o.conversation_id === c.id).slice(-30) } };
      M.reports.push(rep);
      return out({ id: rep.id });
    }
    if (P === '/api/admin/reports') {
      const u = needMe(s);
      if (u.role !== 'admin') throw err(403, 'Nemaš pristup');
      return out(M.reports.map((r) => ({ ...r, reporter: s.users.find((x) => x.id === r.reporter_id)?.display_name, reported: s.users.find((x) => x.id === r.reported_id)?.display_name })));
    }
    if (P === '/api/demand/cells') {
      const [w, so, e, n] = (qp.get('bbox') ?? '').split(',').map(Number);
      const cells = new Map<string, { buy: number; sell: number; x: number; y: number }>();
      const kx = 111320 * Math.cos(((so + n) / 2) * Math.PI / 180), ky = 110574, size = 500;
      const add = (id: number, k: 'buy' | 'sell') => {
        const f = parcels.get(id); if (!f) return;
        const [x, y] = labelPoint(f.geometry);
        if (x < w || x > e || y < so || y > n) return;
        const cx = Math.round((x * kx) / size), cy = Math.round((y * ky) / size), key = `${cx}:${cy}`;
        const c = cells.get(key) ?? { buy: 0, sell: 0, x: cx, y: cy };
        c[k]++; cells.set(key, c);
      };
      for (const [id, us] of Object.entries(s.interests)) us.forEach(() => add(Number(id), 'buy'));
      M.land.filter((x) => x.mode === 'public').forEach((x) => add(x.parcel_id, 'sell'));
      s.listings.filter((l) => isLive(l) && l.deal === 'prodaja').forEach((l) => add(l.parcel_ids[0], 'sell'));
      return out([...cells.values()].map((c) => {
        const x0 = ((c.x - 0.5) * size) / kx, x1 = ((c.x + 0.5) * size) / kx, y0 = ((c.y - 0.5) * size) / ky, y1 = ((c.y + 0.5) * size) / ky;
        return { buy: c.buy, sell: c.sell, geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] } };
      }));
    }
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
    const deal: Deal = b.deal ?? 'prodaja';
    if (!(Number(b.priceEur) >= MIN_PRICE[deal])) throw err(400, `Upiši cijenu (najmanje ${MIN_PRICE[deal]} €)`);
    { const { parcels } = await load(); assertTradableDemo(s, ids.map((id) => parcels.get(id))); }
    const unit = !!b.landType && isUnit(b.landType), label = String(b.unitLabel ?? '').trim();
    if (unit && !label) throw err(400, NO_LABEL);
    if (unit && ids.length > 1) throw err(400, 'Stan, poslovni prostor i garaža mogu biti samo na jednoj čestici');
    const taken = parcelTaken(s, ids, deal, undefined, unit ? label : null);
    if (taken) throw err(409, takenText((await parcelsOf(taken))[0]?.properties.broj ?? '', unit));
    const l: L = {
      id: uid(), owner_id: u.id, kind: b.landType ? kindOf(b.landType) : b.kind, property: b.property ?? {}, unit_label: unit ? label : null, deal, rent: deal === 'najam' ? b.rent ?? {} : {}, exchange: deal === 'prodaja' && !!b.exchange, exchange_note: (deal === 'prodaja' && b.exchange && b.exchangeNote?.trim()) || null, title: String(b.title).trim(), description: b.description ?? '', price_eur: Number(b.priceEur),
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
    if (sub === '/report') {
      if (b.reason === 'vlasnik' && String(b.contact ?? '').trim().length < 5) throw err(400, 'Upiši broj mobitela ili e-mail, da ti se možemo javiti');
      (s.adReports ??= []).push({ id: uid(), listing_id: l.id, reason: b.reason, note: String(b.note ?? '').trim(), contact: String(b.contact ?? '').trim(), created_at: now() });
      return out({ ok: true });
    }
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
      const type: LandType = b.landType ?? l.land_type, unit = isUnit(type), label = unit ? String(b.unitLabel ?? l.unit_label ?? '').trim() : null;
      if (unit && !label) throw err(400, NO_LABEL);
      const deal: Deal = b.deal ?? l.deal, early = ['draft', 'rejected'].includes(l.status);
      const newPrice = deal !== l.deal || (deal === 'najam' && isLand(type) !== isLand(l.land_type));
      if (newPrice && !early) throw err(400, 'Nakon objave ne može se promijeniti nudi li se prodaja, najam ili zakup. Napravi novi oglas.');
      if (deal !== l.deal && !b.priceEur) throw err(400, 'Uz promjenu ponude upiši i novu cijenu');
      if (b.priceEur !== undefined && !(Number(b.priceEur) >= MIN_PRICE[deal])) throw err(400, `Najmanja cijena je ${MIN_PRICE[deal]} €`);
      if (type !== l.land_type || label !== l.unit_label || deal !== l.deal) {
        if (unit && l.parcel_ids.length > 1) throw err(400, 'Stan, poslovni prostor i garaža mogu biti samo na jednoj čestici');
        if (!early && (unit !== isUnit(l.land_type) || label !== l.unit_label)) throw err(400, 'Nakon objave ne može se promijeniti što se prodaje. Napravi novi oglas.');
        const t = parcelTaken(s, l.parcel_ids, deal, l.id, label);
        if (t) throw err(409, takenText((await parcelsOf(t))[0]?.properties.broj ?? '', unit));
      }
      if (b.property !== undefined) l.property = b.property;
      l.unit_label = label;
      l.deal = deal;
      l.rent = deal === 'najam' ? b.rent ?? l.rent : {};
      l.exchange = deal === 'prodaja' && (b.exchange ?? l.exchange);
      l.exchange_note = l.exchange ? (b.exchangeNote ?? l.exchange_note)?.trim() || null : null;
      if (b.title !== undefined) l.title = b.title;
      if (b.description !== undefined) l.description = b.description;
      if (newPrice) {
        l.price_eur = Number(b.priceEur ?? l.price_eur);
        l.prices = [{ price_eur: l.price_eur, changed_at: now() }];
      } else if (b.priceEur !== undefined && Number(b.priceEur) !== l.price_eur) {
        const from = l.price_eur;
        l.price_eur = Number(b.priceEur);
        l.prices.push({ price_eur: l.price_eur, changed_at: now() });
        if (l.price_eur < from && isLive(l)) for (const w of watchers(s, l)) notify(s, w, 'price_drop', `Cijena snižena: ${l.title} (${priceText(from, l)} → ${priceText(l.price_eur, l)})`, l);
      }
      if (b.ownerQuote !== undefined) l.owner_quote = b.ownerQuote.trim() || null;
      if (b.notes !== undefined) l.notes = b.notes;
      if (b.story !== undefined) l.story = b.story;
      if (b.day !== undefined) l.day = b.day;
      if (b.sides !== undefined) l.sides = b.sides;
      if (b.landType !== undefined) { l.land_type = b.landType; l.kind = kindOf(b.landType); }
      if (b.status) {
        const allowed: Record<string, string[]> = { approved: ['paused', 'sold'], paused: ['approved', 'sold'] };
        if (!allowed[l.status]?.includes(b.status)) throw err(400, 'Ta promjena statusa nije moguća');
        const was = l.status;
        l.status = b.status;
        if (b.status === 'sold') for (const w of watchers(s, l)) notify(s, w, 'sold', `${l.deal === 'najam' ? 'Iznajmljeno' : 'Prodano'}: ${l.title}`, l);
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
    if (sub === '/publish' || sub === '/submit') {
      if (sub === '/publish') {
        if (l.status !== 'draft') throw err(400, 'Oglas je već objavljen ili čeka provjeru');
        if (!u.phone) throw err(400, 'Prvo potvrdi broj mobitela');
        if (!/\S{2,}\s+\S{2,}/.test(String(b.ownerName ?? ''))) throw err(400, 'Upiši ime i prezime kako piše u zemljišnoj knjizi');
      } else {
        if (l.status === 'draft') throw err(400, 'Prvo objavi oglas');
        if (!['approved', 'paused', 'rejected'].includes(l.status) || l.verified_at || l.id_sent_at) throw err(400, 'Oglas je već poslan na provjeru');
        if (!l.documents.some((d) => d.doc_type === 'osobna')) throw err(400, 'Za provjeru treba osobna iskaznica');
      }
      if (['draft', 'rejected'].includes(l.status)) {
        if (isUnit(l.land_type) && !l.property.living_m2) throw err(400, 'Upiši površinu u podatke o nekretnini');
        if (needsEnergy(l.land_type) && !l.property.energy) throw err(400, 'Upiši energetski razred u podatke o nekretnini. Oglas ga po zakonu mora imati, i za prodaju i za najam.');
        const t = parcelTaken(s, l.parcel_ids, l.deal, l.id, l.unit_label);
        if (t) throw err(409, takenText((await parcelsOf(t))[0]?.properties.broj ?? '', isUnit(l.land_type)));
      }
      l.updated_at = now(); l.review_note = null;
      if (sub === '/publish') { l.status = 'approved'; l.confirmed_at = now(); l.owner_full_name = String(b.ownerName).trim(); await listingLive(s, l); }
      else { l.id_sent_at = now(); if (l.status === 'rejected') l.status = 'pending_review'; }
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
        id: c.id, listing_id: c.listing_id, listing_title: x.l.title, price_eur: x.l.price_eur, land_type: x.l.land_type, deal: x.l.deal, i_am_owner: x.mineOwner, other_name: x.other,
        parcel_id: c.parcel_id ?? null, private: !!c.private, ended_at: c.ended_at ?? null, parcel_broj: '', last_body: x.last?.body ?? '', last_at: x.last?.created_at ?? c.created_at,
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
      if (blockedDemo(s, c.owner_id, c.buyer_id)) throw err(403, 'Razgovor je blokiran');
      if (c.ended_at) throw err(400, 'Razgovor je završen');
      const msg: Msg = { id: uid(), conversation_id: c.id, sender_id: u.id, body: String(b.body).trim(), created_at: now(), read_at: null };
      if (!msg.body) throw err(400, 'Poruka je prazna');
      s.msgs.push(msg);
      return out({ id: msg.id, body: msg.body, created_at: msg.created_at, read_at: null, mine: true });
    }
    const x = convSummary(s, c, u);
    x.ms.forEach((mm) => { if (mm.sender_id !== u.id && !mm.read_at) mm.read_at = now(); });
    return out({
      id: c.id, listing_id: c.listing_id, listing_title: x.l.title, price_eur: x.l.price_eur, land_type: x.l.land_type, deal: x.l.deal, i_am_owner: x.mineOwner, other_name: x.other,
      parcel_id: c.parcel_id ?? x.l.parcel_ids[0] ?? null, private: !!c.private, ended_at: c.ended_at ?? null,
      blocked: blockedDemo(s, c.owner_id, c.buyer_id), i_blocked: (s.market?.blocks ?? []).some(([a, z]) => a === u.id && z === (x.mineOwner ? c.buyer_id : c.owner_id)),
      messages: x.ms.map((mm) => ({ id: mm.id, body: mm.body, created_at: mm.created_at, read_at: mm.read_at, mine: mm.sender_id === u.id })),
    });
  }

  // --- spremljeno ---
  if (P === '/api/favorites') {
    const u = needMe(s);
    const { parcels } = await load();
    return out(await Promise.all((s.favs[u.id] ?? []).map(async (id) => {
      const f = parcels.get(id)!;
      const l = s.listings.filter((x) => isLive(x) && x.parcel_ids.includes(id)).sort((x, y) => y.deal.localeCompare(x.deal) || x.price_eur - y.price_eur)[0];
      const owner = l && s.users.find((x) => x.id === l.owner_id);
      return { id, broj: f.properties.broj, area_m2: f.properties.a, ko_name: await koName(f.properties.ko), geometry: f.geometry, price_eur: l?.price_eur ?? null, land_type: l?.land_type ?? null, deal: l?.deal ?? null, owner_name: owner ? publicName(owner.display_name) : null };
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
      return { id: x.id, name: x.name, deal: x.deal ?? 'prodaja', kind: x.kind, land_use: x.land_use, land_type: x.land_type, max_price: x.max_price, created_at: x.created_at,
        area: x.area ? { type: 'Polygon', coordinates: [[...x.area, x.area[0]]] } : null, matches };
    })));
  }
  if (P === '/api/searches' && method === 'POST') {
    const u = needMe(s);
    if (!String(b.name ?? '').trim()) throw err(400, 'Upiši naziv pretrage');
    if (s.searches.filter((x) => x.user_id === u.id).length >= 20) throw err(400, 'Najviše 20 spremljenih pretraga');
    const x: Search = { id: uid(), user_id: u.id, name: String(b.name).trim(), deal: b.deal ?? 'prodaja', kind: b.kind ?? null, land_use: b.landUse ?? null, land_type: b.landType ?? null, max_price: b.maxPrice ?? null, area: b.area ?? null, created_at: now() };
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
  const openReports = (l: L) => (s.adReports ?? []).filter((r) => r.listing_id === l.id && !r.closed);
  if (P === '/api/admin/reviews') {
    const u = needMe(s);
    if (u.role !== 'admin') throw err(403, 'Samo za administratore');
    const rank = (l: L) => (openReports(l).length ? 0 : l.id_sent_at || l.status === 'pending_review' ? 1 : 2);
    const ls = s.listings.filter((l) => l.status === 'pending_review' || (['approved', 'paused'].includes(l.status) && (openReports(l).length || (!l.verified_at && (l.id_sent_at || !l.name_match_at)))))
      .sort((x, y) => rank(x) - rank(y) || x.updated_at.localeCompare(y.updated_at));
    return out(await Promise.all(ls.map(async (l) => {
      const o = s.users.find((x) => x.id === l.owner_id)!;
      return { ...(await listingView(s, l)), owner: { display_name: o.display_name, email: o.email || null, phone: o.phone ?? null }, reports: openReports(l) };
    })));
  }
  if ((m = P.match(/^\/api\/admin\/listings\/([\w-]+)\/(decision|name-match|reports\/close)$/))) {
    const u = needMe(s);
    if (u.role !== 'admin') throw err(403, 'Samo za administratore');
    const l = s.listings.find((x) => x.id === m![1]);
    if (!l || !['pending_review', 'approved', 'paused'].includes(l.status)) throw err(400, 'Oglas nije na čekanju za provjeru');
    if (m[2] === 'name-match') { l.name_match_at = now(); return out({ ok: true }); }
    if (m[2] === 'decision') {
      const hidden = l.status === 'pending_review';
      if (b.approve) {
        if (!hidden && !l.id_sent_at) throw err(400, 'Vlasnik još nije poslao osobnu iskaznicu');
        if (parcelTaken(s, l.parcel_ids, l.deal, l.id, l.unit_label)) throw err(409, 'Čestica već ima aktivan oglas');
        l.verified_at = now(); l.review_note = null;
        if (hidden) { l.status = 'approved'; l.confirmed_at = now(); await listingLive(s, l); }
      } else {
        if (!b.note) throw err(400, 'Upiši razlog, vidi ga vlasnik');
        l.status = 'rejected'; l.review_note = b.note; l.verified_at = null; l.name_match_at = null;
      }
      l.id_sent_at = null;
      notify(s, l.owner_id, 'review', b.approve ? `Oglas "${l.title}" ima oznaku provjerenog vlasnika` : `Oglas "${l.title}" je skriven dok ne pošalješ osobnu iskaznicu`, l);
      l.updated_at = now();
    }
    openReports(l).forEach((r) => { r.closed = true; });
    return out({ ok: true });
  }

  throw err(404, `Pregled ne podržava ${method} ${P}`);
}

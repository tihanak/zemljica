/**
 * Pregled bez poslužitelja (VITE_DEMO=1): oponaša API u pregledniku.
 * Čestice su stvaran isječak DGU katastra (public/demo/*.json, izvoz: npm run export:demo -w api),
 * a korisnici, oglasi i poruke žive u localStorage ovog uređaja.
 */
import { ApiError, demoPhotos, getToken, type Note } from './api';

const BASE = import.meta.env.BASE_URL;
const KEY = 'zemljica.demo.v3';

type Feature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { id: number; broj: string; ko: number; a: number; use: string; lu: [string, number][] }>;
type BFeature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { use: string | null }>;
interface Ko { id: number; name: string; data_updated: string | null; west: number; south: number; east: number; north: number; parcels: number }
interface Example { id: string; kind: 'kuca' | 'zemljiste'; title: string; description: string; price_eur: number; owner_name: string; owner_quote: string; notes: Note[]; photo: string | null; parcel_ids: number[] }

interface User { id: string; email: string; password: string; display_name: string; role: 'user' | 'admin' }
interface Doc { id: string; doc_type: 'osobna' | 'zk_izvadak' | 'punomoc'; file_name: string; uploaded_at: string }
interface L {
  id: string; owner_id: string; kind: 'kuca' | 'zemljiste'; title: string; description: string; price_eur: number;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'paused' | 'sold'; review_note: string | null; verified_at: string | null;
  owner_quote: string | null; notes: Note[]; photos: string[]; updated_at: string; created_at: string; parcel_ids: number[]; documents: Doc[];
}
interface Conv { id: string; listing_id: string; buyer_id: string; owner_id: string; created_at: string }
interface Msg { id: string; conversation_id: string; sender_id: string; body: string; created_at: string; read_at: string | null }
interface State { users: User[]; listings: L[]; convs: Conv[]; msgs: Msg[]; favs: Record<string, number[]> }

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

// ---------- geometrija ----------
const polys = (g: GeoJSON.Polygon | GeoJSON.MultiPolygon): number[][][][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
function inRing(x: number, y: number, r: number[][]) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
}
const contains = (g: GeoJSON.Polygon | GeoJSON.MultiPolygon, x: number, y: number) =>
  polys(g).some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)));
function bbox(g: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of polys(g)) for (const [x, y] of p[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return [w, s, e, n];
}
/** Točka sigurno unutar čestice (za oznaku cijene): središte okvira ili najbliži vrh prema njemu. */
function labelPoint(g: GeoJSON.Polygon | GeoJSON.MultiPolygon): [number, number] {
  const [w, s, e, n] = bbox(g);
  const cx = (w + e) / 2, cy = (s + n) / 2;
  if (contains(g, cx, cy)) return [cx, cy];
  const ring = polys(g)[0][0];
  for (let k = 0.1; k < 1; k += 0.1) for (const [x, y] of ring) {
    const px = x + (cx - x) * k, py = y + (cy - y) * k;
    if (contains(g, px, py)) return [px, py];
  }
  return [ring[0][0], ring[0][1]];
}
const union = (fs: Feature[]): GeoJSON.MultiPolygon => ({ type: 'MultiPolygon', coordinates: fs.flatMap((f) => polys(f.geometry)) });

// ---------- stanje ----------
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

async function seed(): Promise<State> {
  const { examples } = await load();
  const users: User[] = [
    { id: 'u-admin', email: 'admin@primjer.hr', password: '', display_name: 'Administrator Zemljice', role: 'admin' },
    { id: 'u-kupac', email: 'kupac@primjer.hr', password: '', display_name: 'Luka Perić', role: 'user' },
  ];
  const listings: L[] = examples.map((ex, i) => {
    const owner: User = { id: `u-${i}`, email: `vlasnik${i + 1}@primjer.hr`, password: '', display_name: ex.owner_name, role: 'user' };
    users.push(owner);
    return {
      id: ex.id, owner_id: owner.id, kind: ex.kind, title: ex.title, description: ex.description, price_eur: ex.price_eur,
      status: 'approved', review_note: null, verified_at: ago(3 + i * 4), owner_quote: ex.owner_quote, notes: ex.notes,
      photos: ex.photo ? [`ex-${ex.id}`] : [], updated_at: ago(2), created_at: ago(10 + i), parcel_ids: ex.parcel_ids,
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
  return { users, listings, convs, msgs, favs: {} };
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
const isLive = (l: L) => l.status === 'approved';
async function koName(id: number) { return (await load()).kos.find((k) => k.id === id)?.name ?? String(id); }

async function parcelsOf(l: L) {
  const { parcels } = await load();
  return l.parcel_ids.map((id) => parcels.get(id)).filter(Boolean) as Feature[];
}
async function listingView(s: State, l: L) {
  const fs = await parcelsOf(l);
  return {
    id: l.id, owner_id: l.owner_id, kind: l.kind, title: l.title, description: l.description, price_eur: l.price_eur, status: l.status,
    review_note: l.review_note, verified_at: l.verified_at, paid_until: null, is_live: isLive(l), owner_quote: l.owner_quote, notes: l.notes,
    photos: l.photos, updated_at: l.updated_at, geometry: union(fs), documents: l.documents,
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
      owner_quote: l.owner_quote, notes: l.notes, photos: l.photos, updated_at: l.updated_at, geometry: union(fs),
    };
  }
  return {
    id: p.id, broj: p.broj, area_m2: p.a, land_use: p.lu.map(([name, area_m2]) => ({ name, area_m2 })), ko_id: p.ko, ko_name: ko?.name ?? '',
    data_updated: ko?.data_updated ?? null, geometry: (f.geometry.type === 'Polygon' ? { type: 'MultiPolygon', coordinates: [f.geometry.coordinates] } : f.geometry),
    lng, lat, buildings: bs, listing,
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
  if (P === '/api/config') return out({ subscriptionsEnabled: false, subscriptionPriceEur: 0, freePhotos: 10 });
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
    return out({ id: u.id, email: u.email, display_name: u.display_name, role: u.role, unread });
  }

  // --- čestice ---
  if (P === '/api/parcels/at') {
    const x = Number(qp.get('lng')), y = Number(qp.get('lat'));
    const { list } = await load();
    const f = list.find((f) => { const [w, so, e, n] = bbox(f.geometry); return x >= w && x <= e && y >= so && y <= n && contains(f.geometry, x, y); });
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
  if ((m = P.match(/^\/api\/parcels\/(\d+)$/))) {
    const f = (await load()).parcels.get(Number(m[1]));
    if (!f) throw err(404, 'Nema čestice');
    return out(await parcelView(s, f));
  }
  if (P === '/api/listings/live') {
    const [w, so, e, n] = (qp.get('bbox') ?? '').split(',').map(Number);
    const res = [];
    for (const l of s.listings.filter(isLive)) {
      const fs = await parcelsOf(l);
      if (!fs.length) continue;
      const [lng, lat] = labelPoint(fs[0].geometry);
      if (lng < w || lng > e || lat < so || lat > n) continue;
      res.push({ id: l.id, kind: l.kind, title: l.title, price_eur: l.price_eur, lng, lat, parcel_id: l.parcel_ids[0], parcel_ids: l.parcel_ids });
    }
    return out(res);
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
    if (!(Number(b.priceEur) > 0)) throw err(400, 'Upiši cijenu');
    const taken = s.listings.find((l) => !['sold', 'rejected'].includes(l.status) && l.parcel_ids.some((id) => ids.includes(id)) && l.owner_id !== u.id);
    if (taken) throw err(409, 'Za tu česticu već postoji oglas');
    const l: L = {
      id: uid(), owner_id: u.id, kind: b.kind, title: String(b.title).trim(), description: b.description ?? '', price_eur: Number(b.priceEur),
      status: 'draft', review_note: null, verified_at: null, owner_quote: b.ownerQuote || null, notes: [], photos: [],
      updated_at: now(), created_at: now(), parcel_ids: ids, documents: [],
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
      if (b.priceEur !== undefined) l.price_eur = Number(b.priceEur);
      if (b.ownerQuote !== undefined) l.owner_quote = b.ownerQuote.trim() || null;
      if (b.notes !== undefined) l.notes = b.notes;
      if (b.status) {
        const allowed: Record<string, string[]> = { approved: ['paused', 'sold'], paused: ['approved', 'sold'] };
        if (!allowed[l.status]?.includes(b.status)) throw err(400, 'Ta promjena statusa nije moguća');
        l.status = b.status;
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
    if (sub === '/submit') {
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
        id: c.id, listing_id: c.listing_id, listing_title: x.l.title, price_eur: x.l.price_eur, i_am_owner: x.mineOwner, other_name: x.other,
        parcel_broj: '', last_body: x.last?.body ?? '', last_at: x.last?.created_at ?? c.created_at,
        unread: x.ms.filter((mm) => !mm.read_at && mm.sender_id !== u.id).length, _ids: x.l.parcel_ids,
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
      id: c.id, listing_id: c.listing_id, listing_title: x.l.title, price_eur: x.l.price_eur, i_am_owner: x.mineOwner, other_name: x.other,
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
      return { id, broj: f.properties.broj, area_m2: f.properties.a, ko_name: await koName(f.properties.ko), price_eur: l?.price_eur ?? null };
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
    if (b.approve) { l.status = 'approved'; l.verified_at = now(); l.review_note = null; } else { l.status = 'rejected'; l.review_note = b.note ?? 'Dokumenti nisu dovoljni'; }
    l.updated_at = now();
    return out({ ok: true });
  }

  throw err(404, `Pregled ne podržava ${method} ${P}`);
}

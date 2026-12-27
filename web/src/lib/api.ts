import type { LandType, SideNote } from './land';

const TOKEN_KEY = 'zemljica.token';

// localStorage može biti nedostupan (privatni način, ugrađeni pregled): tada token čuvamo samo u memoriji
let memToken: string | null = null;
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return memToken; } };
export const setToken = (t: string | null) => {
  memToken = t;
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* samo memorija */ }
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const DEMO = import.meta.env.VITE_DEMO === '1';

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  if (DEMO) {
    const { demoApi } = await import('./demo');
    return demoApi<T>(path, opts);
  }
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.body); }
  const res = await fetch(path, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && token) setToken(null);
    throw new ApiError(res.status, data?.error ?? 'Greška');
  }
  return data as T;
}

/** Otvori zaštićenu datoteku (npr. dokument za provjeru) u novoj kartici. */
export async function openProtected(path: string) {
  if (DEMO) return;
  const res = await fetch(path, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, 'Dokument nije dostupan');
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank', 'noopener');
}

/** Fotografije u pregledu (blob:/data: URL po ID-u fotografije). */
export const demoPhotos = new Map<string, string>();

/** URL fotografije iz galerije oglasa (za neobjavljene oglase vlasnik šalje token). */
export function photoUrl(listingId: string, photoId: string, own = false): string {
  if (DEMO) return demoPhotos.get(photoId) ?? '';
  const q = own && getToken() ? `?t=${getToken()}` : '';
  return `/api/listings/${listingId}/photos/${photoId}${q}`;
}

// ---- tipovi ----
export type Note = { t: 'line'; pts: [number, number][] } | { t: 'text'; x: number; y: number; s: string };
export interface AppConfig { subscriptionsEnabled: boolean; subscriptionPriceEur: number; freePhotos: number; buildingZoneWms: string; confirmDays: number }
export interface StoryItem { year: string; text: string }
export interface DayNotes { morning: string; noon: string; evening: string }
export interface PricePoint { price_eur: number; changed_at: string }
export interface LandUse { name: string; area_m2: number }
export interface ParcelListing {
  id: string; kind: 'zemljiste' | 'kuca'; title: string; description: string; price_eur: number;
  verified_at: string; owner_name: string; parcels: { id: number; broj: string; area_m2: number }[];
  owner_quote: string | null; notes: Note[]; story: StoryItem[]; day: DayNotes | null; land_type: LandType; sides: SideNote[]; photos: string[]; updated_at: string; geometry: GeoJSON.Geometry;
  confirmed_at: string | null; created_at: string; price_history: PricePoint[]; reply_hours: number | null;
}
export interface Parcel {
  id: number; broj: string; area_m2: number; land_use: LandUse[]; ko_id: number; ko_name: string; data_updated: string | null;
  geometry: GeoJSON.MultiPolygon; lng: number; lat: number; buildings: string[]; listing: ParcelListing | null;
  interest_count: number; i_am_interested: boolean; offline?: boolean;
}
export interface Ko { id: number; name: string; data_updated: string | null; west: number; south: number; east: number; north: number; parcels: number }
export interface LiveListing { id: string; kind: 'zemljiste' | 'kuca'; land_type: LandType; geometry: GeoJSON.Geometry; title: string; price_eur: number; lng: number; lat: number; parcel_id: number; parcel_ids: number[]; area_m2: number; use: string | null }
export interface Me { id: string; email: string; display_name: string; role: 'user' | 'admin'; unread: number; notifications: number }
export interface Listing {
  id: string; owner_id: string; kind: 'zemljiste' | 'kuca'; title: string; description: string; price_eur: number;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'paused' | 'sold'; review_note: string | null;
  verified_at: string | null; paid_until: string | null; is_live: boolean;
  owner_quote: string | null; notes: Note[]; story: StoryItem[]; day: DayNotes | null; land_type: LandType; sides: SideNote[]; photos: string[]; updated_at: string; geometry: GeoJSON.Geometry;
  confirmed_at: string | null; confirm_days: number; price_history: PricePoint[]; interest_count: number;
  parcels: { id: number; broj: string; area_m2: number; ko_name: string }[];
  documents: { id: string; doc_type: 'osobna' | 'zk_izvadak' | 'punomoc'; file_name: string; uploaded_at: string }[];
}
export interface ConversationSummary {
  id: string; listing_id: string; listing_title: string; price_eur: number; land_type: LandType; i_am_owner: boolean; other_name: string;
  parcel_broj: string; last_body: string; last_at: string; unread: number; reply_due: string | null;
}
export interface Message { id: string; body: string; created_at: string; read_at: string | null; mine: boolean }
export interface Conversation { id: string; listing_id: string; listing_title: string; price_eur: number; land_type: LandType; i_am_owner: boolean; other_name: string; messages: Message[] }
export interface SavedSearch { id: string; name: string; kind: string | null; land_use: string | null; land_type: LandType | null; max_price: number | null; area: GeoJSON.Polygon | null; matches: number; created_at: string }
export interface Notification { id: string; kind: string; title: string; listing_id: string | null; parcel_id: number | null; read_at: string | null; created_at: string }
export interface Favorite { id: number; broj: string; area_m2: number; ko_name: string; geometry: GeoJSON.Geometry; price_eur: number | null; land_type: LandType | null; owner_name: string | null }

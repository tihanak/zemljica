import { isEnglish } from '../i18n/locale';
import { serverText } from '../i18n/server';
import type { LandType, SideNote } from './land';
import type { Property } from './property';
import type { Deal, Rent } from './deal';

const TOKEN_KEY = 'zemljica.token';

// localStorage može biti nedostupan (privatni način, ugrađeni pregled): tada token čuvamo samo u memoriji
let memToken: string | null = null;
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return memToken; } };
export const setToken = (t: string | null) => {
  memToken = t;
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* samo memorija */ }
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(isEnglish() ? serverText(message) : message); }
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
  id: string; kind: 'zemljiste' | 'kuca' | 'nekretnina'; title: string; description: string; deal: Deal; rent: Rent; exchange: boolean; exchange_note: string | null; price_eur: number;
  verified_at: string | null; owner_name: string; parcels: { id: number; broj: string; area_m2: number }[];
  owner_quote: string | null; notes: Note[]; story: StoryItem[]; day: DayNotes | null; land_type: LandType; property: Property; sides: SideNote[]; photos: string[]; updated_at: string; geometry: GeoJSON.Geometry;
  confirmed_at: string | null; created_at: string; price_history: PricePoint[]; reply_hours: number | null; building?: GeoJSON.Geometry | null;
}
/** Oglas u popisu čestice na kojoj ih je više (stanovi u istoj zgradi). */
export interface ListingBrief { id: string; title: string; land_type: LandType; deal: Deal; price_eur: number; property: Property }
export interface Parcel {
  id: number; broj: string; area_m2: number; land_use: LandUse[]; ko_id: number; ko_name: string; data_updated: string | null;
  geometry: GeoJSON.MultiPolygon; lng: number; lat: number; buildings: string[]; listing: ParcelListing | null; listings?: ListingBrief[];
  interest_count: number; i_am_interested: boolean; offline?: boolean;
  open_to_sell?: { id: string; name: string; exchange: boolean }[]; my_land?: { mode: LandMode; min_price_eur: number | null; exchange: boolean } | null;
  public_asset?: PublicAsset;
}
export interface Ko { id: number; name: string; data_updated: string | null; west: number; south: number; east: number; north: number; parcels: number }
export interface LiveListing { id: string; kind: 'zemljiste' | 'kuca' | 'nekretnina'; land_type: LandType; property: Property; building: GeoJSON.Geometry | null; geometry: GeoJSON.Geometry; title: string; deal: Deal; price_eur: number; lng: number; lat: number; parcel_id: number; parcel_ids: number[]; area_m2: number; use: string | null }
export interface Me { id: string; email: string | null; phone?: string | null; has_password?: boolean; display_name: string; role: 'user' | 'admin'; unread: number; notifications: number; has_recovery?: boolean }
export interface Listing {
  id: string; owner_id: string; kind: 'zemljiste' | 'kuca' | 'nekretnina'; title: string; description: string; deal: Deal; rent: Rent; exchange: boolean; exchange_note: string | null; price_eur: number;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'paused' | 'sold'; review_note: string | null;
  owner_full_name: string | null; name_match_at: string | null; id_sent_at: string | null;
  verified_at: string | null; paid_until: string | null; is_live: boolean;
  owner_quote: string | null; notes: Note[]; story: StoryItem[]; day: DayNotes | null; land_type: LandType; property: Property; sides: SideNote[]; photos: string[]; updated_at: string; geometry: GeoJSON.Geometry;
  unit_label: string | null; confirmed_at: string | null; confirm_days: number; price_history: PricePoint[]; interest_count: number;
  parcels: { id: number; broj: string; area_m2: number; ko_name: string }[];
  documents: { id: string; doc_type: 'osobna' | 'zk_izvadak' | 'punomoc'; file_name: string; uploaded_at: string }[];
}
export interface ConversationSummary {
  id: string; listing_id: string | null; parcel_id?: number | null; private?: boolean; ended_at?: string | null; listing_title: string; price_eur: number | null; land_type: LandType; deal: Deal; i_am_owner: boolean; other_name: string;
  parcel_broj: string; last_body: string; last_at: string; unread: number; reply_due: string | null;
}
export interface Message { id: string; body: string; created_at: string; read_at: string | null; mine: boolean }
export interface Conversation {
  id: string; listing_id: string | null; listing_title: string; price_eur: number | null; land_type: LandType; deal: Deal; i_am_owner: boolean; other_name: string; messages: Message[];
  parcel_id?: number | null; private?: boolean; ended_at?: string | null; blocked?: boolean; i_blocked?: boolean;
}
export interface SavedSearch { id: string; name: string; deal: Deal; kind: string | null; land_use: string | null; land_type: LandType | null; max_price: number | null; area: GeoJSON.Polygon | null; matches: number; created_at: string }
export interface Notification { id: string; kind: string; title: string; listing_id: string | null; parcel_id: number | null; read_at: string | null; created_at: string }
export interface Favorite { id: number; broj: string; area_m2: number; ko_name: string; geometry: GeoJSON.Geometry; price_eur: number | null; land_type: LandType | null; deal: Deal | null; owner_name: string | null }

// ---- tržište (prema Ivanovoj Zemljici) ----
export type LandMode = 'curious' | 'private' | 'public';
export interface MyLand { id: string; parcel_id: number; mode: LandMode; min_price_eur: number | null; exchange: boolean; created_at: string; broj: string; area_m2: number; ko_name: string; use: string | null; geometry: GeoJSON.Geometry; interested: number; demand: string | null; pending: number }
export interface LandDemand { requests: string | null; trend: 'up' | 'down' | 'flat' | null; interested: number }
export interface BuyerRequest { id: string; name: string; ko_id: number | null; ko_name: string | null; min_area_m2: number | null; max_area_m2: number | null; budget_eur: number | null; land_type: LandType | null; note: string; include_private: boolean; share_demand: boolean; paused: boolean; created_at: string; area: GeoJSON.Polygon | null }
export interface RequestMatches {
  listings: { id: string; title: string; price_eur: number; land_type: LandType; parcel_id: number; broj: string; ko_name: string }[];
  marks: { land_id: string; parcel_id: number; broj: string; area_m2: number; ko_name: string; owner_name: string; exchange: boolean }[];
  private: { land_id: string; ko_name: string; approx_area_m2: number; land_type: LandType; exchange: boolean; inquiry_status: 'pending' | 'accepted' | 'declined' | null; conversation_id: string | null }[];
}
export interface PrivateInquiry { id: string; note: string; budget_from: number | null; budget_to: number | null; status: 'pending' | 'accepted' | 'declined'; conversation_id: string | null; created_at: string; parcel_id: number; broj: string; ko_name: string; buyer_name: string; land_type: LandType | null; min_area_m2: number | null; max_area_m2: number | null }
export interface Offer { id: string; price_eur: number; conditions: string; expires_at: string | null; status: 'open' | 'accepted' | 'declined' | 'withdrawn' | 'replaced' | 'expired'; created_at: string; responded_at: string | null; mine: boolean }

/** Registar državne imovine: public_record (SRDI), public (ručno isključeno), unverified (nema zapisa). */
export interface PublicAsset { status: 'public_record' | 'public' | 'unverified'; partial: boolean; as_of: string | null; source: string | null }
export interface AddressHit { id: number; label: string; town: string | null; lng: number; lat: number }
export interface PublicParcel { parcel_id: number; broj: string; ko_name: string; note: string | null; added_at: string }

// ---- faza 5: privatna karta i Slovenija ----
export interface Lead {
  id: string; url: string | null; title: string; place: string | null; lng: number | null; lat: number | null;
  area_m2: number | null; price_eur: number | null; note: string | null; created_at: string; updated_at: string;
  linked_at: string | null; expires_at: string | null; revoked_at: string | null; answered_at: string | null; seen: boolean; link_active: boolean;
  parcel_id: number | null; broj: string | null; ko_name: string | null; ko_id: number | null;
  entrance_lng: number | null; entrance_lat: number | null; parcel_geom: GeoJSON.MultiPolygon | null;
}
export interface LeadLink { title: string; place: string | null; lng: number | null; lat: number | null; area_m2: number | null; expires_at: string; near_m: number }
export interface SiParcel { ko_id: string; ko_name: string; broj: string; area_m2: number | null }

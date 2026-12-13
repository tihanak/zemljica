const TOKEN_KEY = 'zemljica.token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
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
  const res = await fetch(path, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, 'Dokument nije dostupan');
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank', 'noopener');
}

// ---- tipovi ----
export interface LandUse { name: string; area_m2: number }
export interface ParcelListing {
  id: string; kind: 'zemljiste' | 'kuca'; title: string; description: string; price_eur: number;
  verified_at: string; owner_name: string; parcels: { id: number; broj: string; area_m2: number }[];
}
export interface Parcel {
  id: number; broj: string; area_m2: number; land_use: LandUse[]; ko_id: number; ko_name: string; data_updated: string | null;
  geometry: GeoJSON.MultiPolygon; lng: number; lat: number; buildings: string[]; listing: ParcelListing | null;
}
export interface Ko { id: number; name: string; data_updated: string | null; west: number; south: number; east: number; north: number; parcels: number }
export interface LiveListing { id: string; kind: 'zemljiste' | 'kuca'; title: string; price_eur: number; lng: number; lat: number; parcel_id: number }
export interface Me { id: string; email: string; display_name: string; role: 'user' | 'admin'; unread: number }
export interface Listing {
  id: string; owner_id: string; kind: 'zemljiste' | 'kuca'; title: string; description: string; price_eur: number;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'paused' | 'sold'; review_note: string | null;
  verified_at: string | null; paid_until: string | null; is_live: boolean;
  parcels: { id: number; broj: string; area_m2: number; ko_name: string }[];
  documents: { id: string; doc_type: 'osobna' | 'zk_izvadak' | 'punomoc'; file_name: string; uploaded_at: string }[];
}
export interface ConversationSummary {
  id: string; listing_id: string; listing_title: string; price_eur: number; i_am_owner: boolean; other_name: string;
  parcel_broj: string; last_body: string; last_at: string; unread: number;
}
export interface Message { id: string; body: string; created_at: string; read_at: string | null; mine: boolean }
export interface Conversation { id: string; listing_id: string; listing_title: string; price_eur: number; i_am_owner: boolean; other_name: string; messages: Message[] }

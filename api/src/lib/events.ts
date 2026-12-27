/**
 * Događaji oglasa → obavijesti onima koji prate česticu, koje zanima čestica
 * i čija spremljena pretraga odgovara oglasu.
 */
import { q, one } from '../db.js';
import { notify } from './notify.js';

const eur = (n: number) => new Intl.NumberFormat('hr-HR').format(n) + ' €';

async function listingInfo(listingId: string) {
  return one<{ id: string; owner_id: string; title: string; kind: string; price_eur: number; broj: string; parcel_id: number }>(
    `SELECT l.id, l.owner_id, l.title, l.kind, l.price_eur, p.broj, p.id AS parcel_id
     FROM listing l JOIN listing_parcel lp ON lp.listing_id = l.id JOIN parcel p ON p.id = lp.parcel_id
     WHERE l.id = $1 ORDER BY p.broj LIMIT 1`, [listingId]);
}

/** Korisnici koji prate (spremili) ili su zainteresirani za bilo koju česticu oglasa. */
async function watchers(listingId: string, ownerId: string) {
  const rows = await q<{ user_id: string }>(
    `SELECT DISTINCT user_id FROM (
       SELECT f.user_id FROM favorite f JOIN listing_parcel lp ON lp.parcel_id = f.parcel_id WHERE lp.listing_id = $1
       UNION SELECT i.user_id FROM parcel_interest i JOIN listing_parcel lp ON lp.parcel_id = i.parcel_id WHERE lp.listing_id = $1
     ) w WHERE user_id <> $2`, [listingId, ownerId]);
  return rows.map((r) => r.user_id);
}

/** Oglas je postao javan (odobren ili ponovno objavljen). */
export async function listingLive(listingId: string) {
  const l = await listingInfo(listingId);
  if (!l) return;
  const told = new Set<string>();
  for (const u of await watchers(listingId, l.owner_id)) {
    told.add(u);
    notify(u, `Čestica k.č. ${l.broj} koju pratiš sad je na prodaju: ${eur(l.price_eur)}`, { kind: 'new_listing', listingId, parcelId: l.parcel_id });
  }
  const searches = await q<{ user_id: string; name: string }>(
    `SELECT s.user_id, s.name FROM saved_search s
     JOIN listing l ON l.id = $1
     WHERE s.user_id <> l.owner_id
       AND (s.kind IS NULL OR s.kind = l.kind)
       AND (s.land_type IS NULL OR land_group(s.land_type) = land_group(l.land_type))
       AND (s.max_price IS NULL OR l.price_eur <= s.max_price)
       AND (s.land_use IS NULL OR EXISTS (SELECT 1 FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id AND p.land_use->0->>'name' = s.land_use))
       AND (s.area IS NULL OR EXISTS (SELECT 1 FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id AND ST_Intersects(p.geom, s.area)))`,
    [listingId]);
  for (const s of searches) {
    if (told.has(s.user_id)) continue;
    told.add(s.user_id);
    notify(s.user_id, `Nova zemljica za pretragu "${s.name}": ${l.title}, ${eur(l.price_eur)}`, { kind: 'search_match', listingId, parcelId: l.parcel_id });
  }
}

export async function priceChanged(listingId: string, from: number, to: number) {
  if (to >= from) return;
  const l = await listingInfo(listingId);
  if (!l) return;
  for (const u of await watchers(listingId, l.owner_id)) {
    notify(u, `Cijena za k.č. ${l.broj} snižena je s ${eur(from)} na ${eur(to)}`, { kind: 'price_drop', listingId, parcelId: l.parcel_id });
  }
}

export async function listingSold(listingId: string) {
  const l = await listingInfo(listingId);
  if (!l) return;
  for (const u of await watchers(listingId, l.owner_id)) {
    notify(u, `Čestica k.č. ${l.broj} je prodana`, { kind: 'sold', listingId, parcelId: l.parcel_id });
  }
}

/** Jedan aktivan oglas po čestici: vraća broj čestice koja je već u drugom aktivnom oglasu. */
export async function parcelTaken(parcelIds: number[], exceptListingId?: string) {
  const r = await one<{ broj: string }>(
    `SELECT p.broj FROM listing_parcel lp JOIN listing l ON l.id = lp.listing_id JOIN parcel p ON p.id = lp.parcel_id
     WHERE lp.parcel_id = ANY($1::bigint[]) AND l.status IN ('pending_review', 'approved', 'paused')
       AND ($2::uuid IS NULL OR l.id <> $2) LIMIT 1`, [parcelIds, exceptListingId ?? null]);
  return r?.broj ?? null;
}

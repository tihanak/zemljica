/**
 * Događaji oglasa → obavijesti onima koji prate česticu, koje zanima čestica
 * i čija spremljena pretraga odgovara oglasu.
 */
import { q, one } from '../db.js';
import { notify } from './notify.js';
import { isLand, isUnit, priceText } from './land.js';

/** "na prodaju", "za najam" ili "za zakup". */
const offered = (l: { deal: string; land_type: string }) => (l.deal !== 'najam' ? 'na prodaju' : isLand(l.land_type) ? 'za zakup' : 'za najam');

async function listingInfo(listingId: string) {
  return one<{ id: string; owner_id: string; title: string; land_type: string; deal: string; price_eur: number; broj: string; parcel_id: number }>(
    `SELECT l.id, l.owner_id, l.title, l.land_type, l.deal, l.price_eur, p.broj, p.id AS parcel_id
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
  const told = new Set<string>(), eur = (n: number) => priceText(n, l.deal, l.land_type);
  for (const u of await watchers(listingId, l.owner_id)) {
    told.add(u);
    notify(u, isUnit(l.land_type) ? `Na čestici k.č. ${l.broj} koju pratiš nešto je novo ${offered(l)}: ${l.title}, ${eur(l.price_eur)}` : `Čestica k.č. ${l.broj} koju pratiš sad je ${offered(l)}: ${eur(l.price_eur)}`, { kind: 'new_listing', listingId, parcelId: l.parcel_id });
  }
  const searches = await q<{ user_id: string; name: string }>(
    `SELECT s.user_id, s.name FROM saved_search s
     JOIN listing l ON l.id = $1
     WHERE s.user_id <> l.owner_id AND s.deal = l.deal
       AND (s.kind IS NULL OR s.kind = l.kind)
       AND (s.land_type IS NULL OR land_matches(s.land_type, l.land_type))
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
  const eur = (n: number) => priceText(n, l.deal, l.land_type);
  for (const u of await watchers(listingId, l.owner_id)) {
    notify(u, `Cijena za ${isUnit(l.land_type) ? l.title : `k.č. ${l.broj}`} snižena je s ${eur(from)} na ${eur(to)}`, { kind: 'price_drop', listingId, parcelId: l.parcel_id });
  }
}

export async function listingSold(listingId: string) {
  const l = await listingInfo(listingId);
  if (!l) return;
  const rent = l.deal === 'najam';
  for (const u of await watchers(listingId, l.owner_id)) {
    notify(u, isUnit(l.land_type) ? `${rent ? 'Iznajmljeno' : 'Prodano'} na k.č. ${l.broj}: ${l.title}` : `Čestica k.č. ${l.broj} je ${!rent ? 'prodana' : isLand(l.land_type) ? 'dana u zakup' : 'iznajmljena'}`, { kind: 'sold', listingId, parcelId: l.parcel_id });
  }
}

/**
 * Jedan aktivan oglas po čestici i ponudi (isto se smije istodobno prodavati i iznajmljivati): vraća broj čestice koja je već u drugom aktivnom oglasu.
 * Dijelovi zgrade (`unitLabel`) smiju dijeliti česticu dok im se oznake razlikuju, ali ne s oglasom za cijelu česticu.
 */
export async function parcelTaken(parcelIds: number[], deal: string, exceptListingId?: string, unitLabel?: string | null) {
  const r = await one<{ broj: string }>(
    `SELECT p.broj FROM listing_parcel lp JOIN listing l ON l.id = lp.listing_id JOIN parcel p ON p.id = lp.parcel_id
     WHERE lp.parcel_id = ANY($1::bigint[]) AND l.status IN ('pending_review', 'approved', 'paused')
       AND l.deal = $4 AND ($2::uuid IS NULL OR l.id <> $2)
       AND ($3::text IS NULL OR l.unit_label IS NULL
            OR regexp_replace(lower(l.unit_label), '[^[:alnum:]]', '', 'g') = regexp_replace(lower($3), '[^[:alnum:]]', '', 'g')) LIMIT 1`,
    [parcelIds, exceptListingId ?? null, unitLabel || null, deal]);
  return r?.broj ?? null;
}

/**
 * Vlasnik je javno označio da je otvoren za prodaju (bez oglasa i cijene):
 * javi onima koji prate česticu i čija spremljena pretraga uključuje to područje.
 * Pretraga s najvišom cijenom također dobiva obavijest, jer oznaka nema cijenu.
 */
export async function publicMarkLive(ownerLandId: string) {
  const m = await one<{ user_id: string; parcel_id: number; broj: string; land_type: string }>(
    `SELECT ol.user_id, p.id AS parcel_id, p.broj, land_type_for('zemljiste', p.land_use->0->>'name') AS land_type
     FROM owner_land ol JOIN parcel p ON p.id = ol.parcel_id WHERE ol.id = $1 AND ol.mode = 'public'`, [ownerLandId]);
  if (!m) return;
  const told = new Set<string>([m.user_id]);
  const watchers = await q<{ user_id: string }>(
    `SELECT user_id FROM favorite WHERE parcel_id = $1 UNION SELECT user_id FROM parcel_interest WHERE parcel_id = $1`, [m.parcel_id]);
  for (const w of watchers) {
    if (told.has(w.user_id)) continue;
    told.add(w.user_id);
    notify(w.user_id, `Vlasnik čestice k.č. ${m.broj} koju pratiš otvoren je za prodaju`, { kind: 'listed', parcelId: m.parcel_id });
  }
  const searches = await q<{ user_id: string; name: string }>(
    `SELECT s.user_id, s.name FROM saved_search s, parcel p
     WHERE p.id = $1 AND s.deal = 'prodaja' AND (s.kind IS NULL OR s.kind = 'zemljiste')
       AND (s.land_type IS NULL OR land_matches(s.land_type, $2))
       AND (s.land_use IS NULL OR p.land_use->0->>'name' = s.land_use)
       AND (s.area IS NULL OR ST_Intersects(p.geom, s.area))`, [m.parcel_id, m.land_type]);
  for (const s of searches) {
    if (told.has(s.user_id)) continue;
    told.add(s.user_id);
    notify(s.user_id, `Za pretragu "${s.name}": vlasnik k.č. ${m.broj} otvoren je za prodaju (bez cijene)`, { kind: 'search_match', parcelId: m.parcel_id });
  }
}

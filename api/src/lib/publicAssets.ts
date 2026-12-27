import { one, q } from '../db.js';
import { forbidden } from './errors.js';

export const SRDI_SOURCE = 'https://data.gov.hr/ckan/dataset/sredisnji-registar-drzavne-imovine-nekretnine';

export interface PublicStatus { status: 'public_record' | 'public' | 'unverified'; partial: boolean; as_of: string | null; source: string | null }

/**
 * Status čestice prema registru državne imovine (Ivanova "eligibility").
 * public_record = SRDI navodi česticu, public = operater ju je ručno isključio,
 * unverified = nema zapisa (što NE dokazuje privatno vlasništvo).
 */
export async function publicStatus(parcelId: number): Promise<PublicStatus> {
  const r = await one<{ source: 'srdi' | 'operator'; partial: boolean; as_of: string | null }>(
    `SELECT pp.source, pp.partial, (SELECT to_char(max(as_of), 'YYYY-MM-DD') FROM public_asset_snapshot) AS as_of
     FROM public_parcel pp WHERE pp.parcel_id = $1`, [parcelId]);
  if (!r) return { status: 'unverified', partial: false, as_of: null, source: null };
  if (r.source === 'operator') return { status: 'public', partial: false, as_of: null, source: null };
  return { status: 'public_record', partial: r.partial, as_of: r.as_of, source: SRDI_SOURCE };
}

/** Prodaja, oznake vlasnika i "Javi mi ako bude" nisu dopušteni za javnu imovinu. */
export async function assertTradable(parcelIds: number[]) {
  const hit = await q<{ broj: string }>(
    `SELECT p.broj FROM public_parcel pp JOIN parcel p ON p.id = pp.parcel_id WHERE pp.parcel_id = ANY($1::bigint[]) LIMIT 1`, [parcelIds]);
  if (hit.length) throw forbidden(`Čestica ${hit[0].broj} je u evidenciji javne imovine. Kupnja i prodaja ovdje nisu dostupne.`);
}

/** Usporedba naziva k.o. i brojeva kao u Ivanovom build_public_assets.py: velika slova, razmaci, crtice. */
export const normKo = (s: string) => s.normalize('NFC').toUpperCase().replace(/\s*-\s*/g, '-').split(/\s+/).filter(Boolean).join(' ');
/** "123/4" ili "DIO 123/4" (dio čestice); sve ostalo (adrese, ZK ulošci) se odbacuje. */
export function parseRef(text: string): { broj: string; partial: boolean } | null {
  const m = normKo(text).match(/^(?:(DIO)\s+)?(\*?\d+(?:\/\d+)?)$/);
  return m ? { broj: m[2], partial: !!m[1] } : null;
}

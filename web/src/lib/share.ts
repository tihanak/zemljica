import { priceOf, type Deal } from './deal';
import { isEnglish } from '../i18n';
import type { LandType } from './land';
import { DEMO } from './api';
import { toast } from './toast';

/**
 * 8. Dijeljenje oglasa: poveznica /o/:id otvara se bez aplikacije (javna stranica s oblikom čestice).
 * Na mobitelu koristi izbornik za dijeljenje, inače kopira u međuspremnik.
 */
export async function shareListing(
  l: { id: string; title: string; price_eur: number; deal: Deal; land_type: LandType }, broj: string, ko: string,
  t: (k: any, v?: Record<string, string | number>) => string,
) {
  const text = t('share.text', { title: l.title, price: priceOf(l.price_eur, l, t, true), broj, ko });
  const url = DEMO ? undefined : `${location.origin}/o/${l.id}${isEnglish() ? '?lang=en' : ''}`;
  try {
    if (!DEMO && navigator.share) { await navigator.share({ title: l.title, text, url }); return; }
  } catch (e: any) { if (e?.name === 'AbortError') return; }
  try {
    await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
    toast(DEMO ? t('share.copiedDemo') : t('share.copied'));
  } catch {
    toast(url ?? text);
  }
}

/** "danas", "jučer", "prije 5 dana" */
export function ago(d: string | null | undefined, t: (k: any, v?: Record<string, string | number>) => string) {
  if (!d) return '';
  const days = Math.floor((Date.now() - Date.parse(d)) / 86400000);
  return days <= 0 ? t('ago.today') : days === 1 ? t('ago.yesterday') : t('ago.days', { n: days });
}

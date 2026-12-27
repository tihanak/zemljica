import { useEffect, useState } from 'react';
import { fmtEur, useT } from '../i18n';
import { api } from '../lib/api';
import { COMPARABLE, type Comparables } from '../lib/explore';

const eurM2 = (v: number) => `${v.toLocaleString('hr-HR', { maximumFractionDigits: v < 10 ? 2 : 0 })} €/m²`;

/** Usporedive cijene: barem tri druga oglasa u 10 km, iste namjene i slične površine. */
export function ComparablePrices({ parcelId, listingId, compact = false, onOpen }: { parcelId: number; listingId?: string; compact?: boolean; onOpen?: (parcelId: number) => void }) {
  const t = useT();
  const [c, setC] = useState<Comparables | null>(null);
  useEffect(() => { let live = true; api<Comparables>(`/api/parcels/${parcelId}/comparables${listingId ? `?oglas=${listingId}` : ''}`).then((x) => live && setC(x)).catch(() => {}); return () => { live = false; }; }, [parcelId, listingId]);
  if (!c) return null;
  if (!c.enough) return compact ? null : <section><h2>{t('compare.title')}</h2><p className="hint">{t('compare.few', { n: COMPARABLE.minCount, km: COMPARABLE.radiusM / 1000 })}</p></section>;
  const line = t('compare.median', { price: eurM2(c.median_eur_m2!), n: c.count, min: eurM2(c.min_eur_m2!), max: eurM2(c.max_eur_m2!) });
  if (compact) return <p className="hint"><b>{t('compare.title')}:</b> {line}</p>;
  const diff = c.this_eur_m2 != null ? Math.round(((c.this_eur_m2 - c.median_eur_m2!) / c.median_eur_m2!) * 100) : null;
  return (
    <section className="compare">
      <h2>{t('compare.title')}</h2>
      <p>{line}</p>
      {diff != null && <p><b>{diff === 0 ? t('compare.same') : diff > 0 ? t('compare.above', { n: diff }) : t('compare.below', { n: -diff })}</b> ({eurM2(c.this_eur_m2!)})</p>}
      <div className="lines">
        {c.items.slice(0, 4).map((x) => (
          <button key={x.id} className="row between" onClick={() => onOpen?.(x.parcel_id)} disabled={!onOpen}>
            <span className="grow">{x.title}<small>{(x.dist_m / 1000).toLocaleString('hr-HR', { maximumFractionDigits: 1 })} km</small></span>
            <b>{fmtEur(x.price_eur)}</b>
          </button>
        ))}
      </div>
      <p className="hint">{t('compare.hint', { km: COMPARABLE.radiusM / 1000 })}</p>
    </section>
  );
}

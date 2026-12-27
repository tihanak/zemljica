import { useT } from '../i18n';
import type { Listing } from '../lib/api';
import { completeness, type Section } from '../lib/complete';
import { Icon } from './Icon';

/** Vlasniku: što još nedostaje do oznake „Potpuni podaci". Dodir vodi na dio ekrana gdje se to ispunjava. */
export function CompletenessCard({ listing }: { listing: Listing }) {
  const t = useT();
  const { items, done, full } = completeness(listing);
  const go = (at: Section) => {
    const el = document.getElementById(at);
    el?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    el?.focus({ preventScroll: true });
  };
  if (full) return <section className="card quiet"><h3 className="with-icon"><Icon name="full" />{t('full.title')}</h3><span>{t('full.doneText')}</span></section>;
  return (
    <section className="card quiet">
      <h3>{t('full.goal')}</h3>
      <span>{t('full.goalText')}</span>
      <div className="meter" role="img" aria-label={t('full.count', { n: done, of: items.length })}>{items.map((x, i) => <i key={i} className={i < done ? 'on' : undefined} />)}</div>
      <b>{t('full.count', { n: done, of: items.length })}</b>
      <div className="lines">
        {items.filter((x) => !x.done).map((x) => <button key={x.key} type="button" onClick={() => go(x.at)}><Icon name="plus" size={18} /><span className="grow">{t(x.key, { n: x.n ?? 0 })}</span></button>)}
      </div>
    </section>
  );
}

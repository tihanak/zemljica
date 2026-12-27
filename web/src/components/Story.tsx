import { useT } from '../i18n';
import type { DayNotes, StoryItem } from '../lib/api';

/** Priča zemljice: godine redom, na kraju "Tvoje poglavlje". */
export function StoryTimeline({ story, ownerFirst }: { story: StoryItem[]; ownerFirst: string }) {
  const t = useT();
  if (!story.length) return null;
  return (
    <section>
      <h2>{t('sell.storyTitle')}</h2>
      <ol className="story">
        {story.map((s, i) => <li key={i}><b>{s.year}</b><span>{s.text}</span></li>)}
        <li className="you"><b>{t('story.you')}</b><span>{t('story.youText', { name: ownerFirst })}</span></li>
      </ol>
    </section>
  );
}

/** Dan na zemljici: tri vlasnikove bilješke o suncu i hladu. */
export function DayStrip({ day, ownerFirst }: { day: DayNotes | null; ownerFirst: string }) {
  const t = useT();
  if (!day || !(day.morning || day.noon || day.evening)) return null;
  return (
    <section>
      <h2>{t('sell.dayTitle')}</h2>
      <p>{t('day.text', { name: ownerFirst })}</p>
      <div className="day">
        <svg viewBox="0 0 300 62" aria-hidden="true">
          <path d="M0 61H300" stroke="currentColor" strokeWidth="2" />
          <circle cx="50" cy="44" r="13" /><circle cx="150" cy="15" r="13" /><circle cx="250" cy="44" r="13" />
        </svg>
        <dl>
          {(['morning', 'noon', 'evening'] as const).map((k) => <div key={k}><dt>{t(`map.${k}`)}</dt><dd>{day[k] || '—'}</dd></div>)}
        </dl>
      </div>
    </section>
  );
}

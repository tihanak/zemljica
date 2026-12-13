import type { DayNotes, StoryItem } from '../lib/api';

/** Kratka vremenska crta u donjoj kartici (Zemljica 2): do tri godine i "ti?" na kraju. */
export function StoryLine({ story }: { story: StoryItem[] }) {
  if (!story.length) return null;
  const items = story.slice(-3);
  return (
    <div className="storyline" aria-label={'Priča zemljice: ' + items.map((s) => `${s.year} ${s.text}`).join(', ')}>
      <span className="solid" /><span className="dash" />
      <div className="pts" aria-hidden="true">
        {items.map((s, i) => <span key={i}><i />{s.year}</span>)}
        <span><i />ti?</span>
      </div>
    </div>
  );
}
/** Priča zemljice: okomita crta godina, na kraju "Tvoje poglavlje". */
export function StoryTimeline({ story, ownerFirst }: { story: StoryItem[]; ownerFirst: string }) {
  if (!story.length) return null;
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Priča zemljice</h2>
      <ol className="story" style={{ listStyle: 'none', margin: 0 }}>
        <span className="spine" aria-hidden="true" /><span className="spine-dash" aria-hidden="true" />
        {story.map((s, i) => (
          <li key={i} className="e" style={{ animationDelay: `${200 + i * 220}ms` }}><span className="y">{s.year}</span><span className="x">{s.text}</span></li>
        ))}
        <li className="e you" style={{ animationDelay: `${200 + story.length * 220}ms` }}>
          <span className="y">Tvoje poglavlje</span><span className="x">{ownerFirst} traži nekoga tko će nastaviti ovu priču.</span>
        </li>
      </ol>
    </section>
  );
}

/** Dan na zemljici: luk sunca i tri vlasnikove bilješke. */
export function DayArc({ day, ownerFirst }: { day: DayNotes | null; ownerFirst: string }) {
  if (!day || !(day.morning || day.noon || day.evening)) return null;
  return (
    <section className="day">
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Dan na zemljici</h2>
      <span style={{ fontSize: 13, color: 'var(--muted)' }}>{ownerFirst} zna gdje je sunce, a gdje hlad</span>
      <div className="arc">
        <svg width="100%" height="168" viewBox="0 0 330 168" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
          <path d="M18,150 Q165,-40 312,150" fill="none" stroke="#14213D" strokeOpacity="0.3" strokeWidth="2" strokeDasharray="3 6" />
          <path d="M18,150 H312" stroke="#14213D" strokeOpacity="0.3" strokeWidth="1.5" />
          <polygon points="128,112 196,104 204,148 132,152" fill="#FF5A36" stroke="#14213D" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
        <span className="sun" aria-hidden="true" />
        <span style={{ left: 4, top: 96 }}><b>Jutro</b><br />{day.morning}</span>
        <span style={{ left: 'calc(50% - 50px)', top: 0, width: 100, textAlign: 'center' }}><b>Podne</b><br />{day.noon}</span>
        <span style={{ right: 4, top: 96, textAlign: 'right' }}><b>Večer</b><br />{day.evening}</span>
      </div>
    </section>
  );
}

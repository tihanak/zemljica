import { fmtArea, plural, useT } from '../i18n';
import { COURT_M2 } from '../lib/land';

/** Površina koju se može zamisliti: koliko rukometnih igrališta stane na zemljicu. */
export function Courts({ area }: { area: number }) {
  const t = useT();
  const n = Math.round(area / COURT_M2);
  if (area < COURT_M2 * 0.75) return <h2>{t('courts.less', { area: fmtArea(area) })}</h2>;
  const cols = Math.min(10, Math.max(3, Math.ceil(Math.sqrt(n * 1.4))));
  return (
    <>
      <h2>{t(plural(n, 'courts.one', 'courts.few', 'courts.many'), { area: fmtArea(area), n })}</h2>
      {n <= 60 && (
        <svg viewBox={`0 0 ${cols * 42 - 2} ${Math.ceil(n / cols) * 22 - 2}`} style={{ display: 'block', width: '100%' }} aria-hidden="true">
          {Array.from({ length: n }, (_, i) => {
            const x = (i % cols) * 42, y = Math.floor(i / cols) * 22;
            return (
              <g key={i}>
                <rect x={x} y={y} width="40" height="20" fill="var(--c)" />
                <path d={`M${x + 20} ${y}V${y + 20}M${x} ${y + 4}C${x + 8} ${y + 5} ${x + 8} ${y + 15} ${x} ${y + 16}M${x + 40} ${y + 4}C${x + 32} ${y + 5} ${x + 32} ${y + 15} ${x + 40} ${y + 16}`} fill="none" stroke="var(--t)" strokeWidth=".8" />
              </g>
            );
          })}
        </svg>
      )}
    </>
  );
}

import { DEMO } from '../lib/api';
import { useT } from '../i18n';
import type { MessageKey } from '../i18n/hr';

/** U pregledu bez poslužitelja: jasno reci što ovdje ne radi i zašto. */
export function DemoNote({ k }: { k: MessageKey }) {
  const t = useT();
  if (!DEMO) return null;
  return <p className="demo-note" role="note"><b>{t('demo.noServer')}</b> {t(k)}</p>;
}

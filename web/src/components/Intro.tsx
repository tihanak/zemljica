import { useEffect, useRef } from 'react';
import { brand } from '../brand';
import { useT } from '../i18n';
import { DEMO } from '../lib/api';
import { Logo } from './Logo';

const KEY = 'zemljica.uvod';

/** Uvod se vidi samo pri prvom otvaranju karte, ne i kad netko dođe preko poveznice na česticu. */
export function introNeeded(path: string, search: string) {
  if (path !== '/' || search) return false;
  try { return DEMO || !localStorage.getItem(KEY); } catch { return DEMO; }
}

/** Veliki logo i slogan preko prave karte. */
export function Intro({ onDone }: { onDone: () => void }) {
  const t = useT();
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  const done = () => { try { localStorage.setItem(KEY, '1'); } catch { /* bez pohrane se uvod vidi opet */ } onDone(); };
  return (
    <section ref={box} tabIndex={-1} className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-h">
      <div className="intro-head">
        <h1 id="intro-h" className="sr-only">{brand.name}. {brand.slogan}</h1>
        <Logo />
      </div>
      <div className="intro-foot"><button className="btn btn-block" onClick={done}>{t('intro.open')}</button></div>
    </section>
  );
}

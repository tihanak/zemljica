import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

/**
 * Galerija oglasa: cijele fotografije, listanje prstom, brojač i prikaz preko cijelog ekrana.
 * (Oblik čestice ostaje samo kao skica s bilješkama, fotografije se ne režu.)
 */
export function Gallery({ urls, alt, height = 300 }: { urls: string[]; alt: string; height?: number }) {
  const strip = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [full, setFull] = useState<number | null>(null);
  const onScroll = () => {
    const el = strip.current;
    if (el) setI(Math.round(el.scrollLeft / el.clientWidth));
  };
  const go = (n: number) => strip.current?.scrollTo({ left: n * strip.current.clientWidth, behavior: 'smooth' });
  return (
    <div className="gallery" style={{ height }}>
      <div ref={strip} className="gallery-strip" onScroll={onScroll}>
        {urls.map((u, n) => (
          <button key={u} className="gallery-item" onClick={() => setFull(n)} aria-label={`${alt}, fotografija ${n + 1} od ${urls.length}, otvori preko cijelog ekrana`}>
            <img src={u} alt="" draggable={false} />
          </button>
        ))}
      </div>
      {urls.length > 1 && (
        <>
          <div className="gallery-dots" aria-hidden="true">{urls.map((u, n) => <span key={u} className={n === i ? 'on' : ''} />)}</div>
          {i > 0 && <button className="gallery-nav prev" aria-label="Prethodna" onClick={() => go(i - 1)}><Icon name="back" size={18} width={2.5} /></button>}
          {i < urls.length - 1 && <button className="gallery-nav next" aria-label="Sljedeća" onClick={() => go(i + 1)}><Icon name="back" size={18} width={2.5} /></button>}
        </>
      )}
      <button className="photo-count press" onClick={() => setFull(i)}>
        <Icon name="photos" size={16} />{urls.length === 1 ? '1 fotografija' : urls.length < 5 ? `${urls.length} fotografije` : `${urls.length} fotografija`}
      </button>
      {full !== null && <Lightbox urls={urls} start={full} alt={alt} onClose={() => setFull(null)} />}
    </div>
  );
}

function Lightbox({ urls, start, alt, onClose }: { urls: string[]; start: number; alt: string; onClose: () => void }) {
  const strip = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(start);
  const go = (n: number) => strip.current?.scrollTo({ left: n * strip.current.clientWidth, behavior: 'smooth' });
  useEffect(() => {
    const el = strip.current;
    if (el) el.scrollLeft = start * el.clientWidth;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const n = Math.max(0, Math.min(urls.length - 1, Math.round(el!.scrollLeft / el!.clientWidth) + (e.key === 'ArrowRight' ? 1 : -1)));
        el!.scrollTo({ left: n * el!.clientWidth, behavior: 'smooth' });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [start, urls.length, onClose]);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={alt}>
      <div ref={strip} className="gallery-strip" onScroll={() => strip.current && setI(Math.round(strip.current.scrollLeft / strip.current.clientWidth))}>
        {urls.map((u, n) => <div key={u} className="lightbox-item"><img src={u} alt={`${alt}, fotografija ${n + 1}`} /></div>)}
      </div>
      <button className="round-btn soft lightbox-close" aria-label="Zatvori" onClick={onClose}><Icon name="close" width={2.5} /></button>
      {urls.length > 1 && (
        <>
          <span className="gallery-count" style={{ left: '50%', right: 'auto', transform: 'translateX(-50%)', background: 'transparent', color: '#C3CAD9', fontSize: 14 }}>{i + 1} / {urls.length}</span>
          <div className="lightbox-thumbs">
            {urls.slice(0, 6).map((u, n) => (
              <button key={u} aria-label={`Prikaži fotografiju ${n + 1}`} aria-pressed={n === i} onClick={() => go(n)}><img src={u} alt="" /></button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

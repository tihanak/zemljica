import { useEffect, useState } from 'react';
import { fmtArea, useT } from '../i18n';
import { api, type AddressHit, type Ko } from '../lib/api';
import { Icon } from '../components/Icon';

interface Hit { id: number; broj: string; area_m2: number; ko_name: string }

export function ParcelFinder({ kos, onPick, actionLabel }: { kos: Ko[]; onPick: (h: Hit) => void; actionLabel?: string }) {
  const t = useT();
  const [ko, setKo] = useState<number>(kos.length === 1 ? kos[0].id : 0);
  const [koText, setKoText] = useState(kos.length === 1 ? kos[0].name : '');
  // ~3.500 k.o. u cijeloj Hrvatskoj: tražimo po imenu ili matičnom broju umjesto dugog padajućeg popisa
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const koHits = koText && !ko ? kos.filter((k) => norm(k.name).startsWith(norm(koText)) || String(k.id).startsWith(koText)).slice(0, 8) : [];
  const [broj, setBroj] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broj.trim() || !ko) return;
    setHits(await api<Hit[]>(`/api/parcels/search?ko=${ko}&broj=${encodeURIComponent(broj.trim())}`).catch(() => []));
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <form onSubmit={go} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="field">
          <label htmlFor="ko">{t('search.ko')}</label>
          <input id="ko" autoComplete="off" placeholder={t('search.koPh')} value={koText} onChange={(e) => { setKoText(e.target.value); setKo(0); setHits(null); }} />
          {koHits.length > 0 && (
            <div className="choices">
              {koHits.map((k) => <button type="button" key={k.id} onClick={() => { setKo(k.id); setKoText(k.name); }}>{k.name} <span className="muted">{k.id}</span></button>)}
            </div>
          )}
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="broj">{t('search.broj')}</label>
            <input id="broj" inputMode="text" placeholder="npr. 769/1" value={broj} onChange={(e) => setBroj(e.target.value)} />
          </div>
          <button className="btn" type="submit" disabled={!ko}>{t('search.go')}</button>
        </div>
      </form>
      {hits && hits.length === 0 && <span className="hint">{t('search.none')}</span>}
      {hits && hits.map((h) => (
        <button key={h.id} type="button" className="btn alt between" onClick={() => onPick(h)}>
          <span>k.č. {h.broj}</span>
          <span className="muted">{fmtArea(h.area_m2)}</span>
          {actionLabel && <span>{actionLabel}</span>}
        </button>
      ))}
    </div>
  );
}

/** Traženje po adresi (DGU INSPIRE adrese): "Ilica 1, Zagreb", "Školska 5a Ledinec". */
function AddressFinder({ near, onPick }: { near?: [number, number]; onPick: (h: AddressHit) => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const [hits, setHits] = useState<AddressHit[] | null>(null);
  useEffect(() => {
    const q = text.trim();
    if (q.length < 3) { setHits(null); return; }
    const timer = setTimeout(() => {
      const at = near ? `&lng=${near[0]}&lat=${near[1]}` : '';
      api<AddressHit[]>(`/api/addresses?q=${encodeURIComponent(q)}${at}`).then(setHits).catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [text, near]);
  return (
    <div className="field">
      <label htmlFor="addr">{t('address.label')}</label>
      <input id="addr" type="search" autoComplete="off" placeholder={t('address.ph')} value={text} onChange={(e) => setText(e.target.value)} />
      {hits && hits.length === 0 && <span className="hint">{t('address.none')}</span>}
      {hits && hits.length > 0 && (
        <div className="choices">
          {hits.map((h) => <button type="button" key={h.id} onClick={() => onPick(h)}><Icon name="gps" size={18} />{h.label}</button>)}
        </div>
      )}
    </div>
  );
}

export function SearchOverlay({ kos, near, onClose, onPick, onPlace }: {
  kos: Ko[]; near?: [number, number]; onClose: () => void; onPick: (id: number) => void; onPlace: (lng: number, lat: number) => void;
}) {
  const t = useT();
  return (
    <section className="overlay" role="dialog" aria-modal="true" aria-label={t('search.title')}>
      <div className="overlay-head">
        <button onClick={onClose} aria-label={t('common.back')} className="sq"><Icon name="back" /></button>
        <div className="t"><h1>{t('search.title')}</h1></div>
      </div>
      <div className="overlay-body">
        <AddressFinder near={near} onPick={(h) => onPlace(h.lng, h.lat)} />
        <h2 className="or">{t('address.orParcel')}</h2>
        <ParcelFinder kos={kos} onPick={(h) => onPick(h.id)} />
      </div>
    </section>
  );
}

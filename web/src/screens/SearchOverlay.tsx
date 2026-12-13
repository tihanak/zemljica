import { useState } from 'react';
import { fmtArea, useT } from '../i18n';
import { api, type Ko } from '../lib/api';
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
            <div className="row wrap" style={{ gap: 6 }}>
              {koHits.map((k) => <button type="button" key={k.id} className="quick" onClick={() => { setKo(k.id); setKoText(k.name); }}>{k.name} <span className="mono" style={{ fontSize: 11, opacity: .6 }}>{k.id}</span></button>)}
            </div>
          )}
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="broj">{t('search.broj')}</label>
            <input id="broj" className="mono" inputMode="text" placeholder="npr. 769/1" value={broj} onChange={(e) => setBroj(e.target.value)} />
          </div>
          <button className="btn btn-primary" type="submit" disabled={!ko}>{t('search.go')}</button>
        </div>
      </form>
      {hits && hits.length === 0 && <span className="hint">{t('search.none')}</span>}
      {hits && hits.map((h) => (
        <button key={h.id} className="btn" style={{ justifyContent: 'space-between' }} onClick={() => onPick(h)}>
          <span className="mono">k.č. {h.broj}</span>
          <span className="muted mono" style={{ fontSize: 13 }}>{fmtArea(h.area_m2)}</span>
          {actionLabel && <span>{actionLabel}</span>}
        </button>
      ))}
    </div>
  );
}

export function SearchOverlay({ kos, onClose, onPick }: { kos: Ko[]; onClose: () => void; onPick: (id: number) => void }) {
  const t = useT();
  return (
    <section className="overlay" role="dialog" aria-modal="true" aria-label={t('search.title')}>
      <div className="overlay-head">
        <button onClick={onClose} aria-label={t('common.back')} className="round-btn soft"><Icon name="back" width={2.5} /></button>
        <div className="t"><span className="k">{t('search.ko')} · k.č.</span><h2>{t('search.title')}</h2></div>
      </div>
      <div className="overlay-body">
        <ParcelFinder kos={kos} onPick={(h) => onPick(h.id)} />
      </div>
    </section>
  );
}

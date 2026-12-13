import { useState } from 'react';
import { fmtArea, useT } from '../i18n';
import { api, type Ko } from '../lib/api';
import { Icon } from '../components/Icon';

interface Hit { id: number; broj: string; area_m2: number; ko_name: string }

export function ParcelFinder({ kos, onPick, actionLabel }: { kos: Ko[]; onPick: (h: Hit) => void; actionLabel?: string }) {
  const t = useT();
  const [ko, setKo] = useState<number>(kos[0]?.id ?? 0);
  const [broj, setBroj] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broj.trim()) return;
    setHits(await api<Hit[]>(`/api/parcels/search?ko=${ko || kos[0]?.id}&broj=${encodeURIComponent(broj.trim())}`).catch(() => []));
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <form onSubmit={go} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="field">
          <label htmlFor="ko">{t('search.ko')}</label>
          <select id="ko" value={ko} onChange={(e) => setKo(Number(e.target.value))}>
            {kos.map((k) => <option key={k.id} value={k.id}>{k.name} ({k.id})</option>)}
          </select>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="broj">{t('search.broj')}</label>
            <input id="broj" className="mono" inputMode="text" placeholder="npr. 769/1" value={broj} onChange={(e) => setBroj(e.target.value)} />
          </div>
          <button className="btn btn-primary" type="submit">{t('search.go')}</button>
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
        <button onClick={onClose} aria-label={t('common.back')} className="icon-btn" style={{ background: 'transparent' }}><Icon name="back" width={2.5} /></button>
        <div className="t"><h2 className="wide" style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{t('search.title')}</h2></div>
      </div>
      <div className="overlay-body">
        <ParcelFinder kos={kos} onPick={(h) => onPick(h.id)} />
      </div>
    </section>
  );
}

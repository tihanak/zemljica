import { useRef, useState } from 'react';
import { useT } from '../i18n';
import type { Note } from '../lib/api';
import { BOX } from '../lib/shape';
import { Icon } from './Icon';
import { ParcelShape } from './ParcelShape';

type Tool = 'pen' | 'text';

/** Z-Crtaj: vlasnik prstom crta i piše po obliku svoje čestice (koordinate 0..1000). */
export function NotesEditor({ geometry, photoUrl, initial, onSave, onClose }: {
  geometry: GeoJSON.Geometry; photoUrl?: string | null; initial: Note[]; onSave: (n: Note[]) => Promise<void> | void; onClose: () => void;
}) {
  const t = useT();
  const wrap = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState<Note[]>(initial);
  const [tool, setTool] = useState<Tool>('pen');
  const [drawing, setDrawing] = useState<[number, number][] | null>(null);
  const [textAt, setTextAt] = useState<{ x: number; y: number } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const toBox = (e: React.PointerEvent): [number, number] => {
    const r = wrap.current!.getBoundingClientRect();
    const k = BOX / r.width;
    const clamp = (v: number) => Math.max(-50, Math.min(BOX + 50, Math.round(v)));
    return [clamp((e.clientX - r.left) * k), clamp((e.clientY - r.top) * k)];
  };

  const down = (e: React.PointerEvent) => {
    if (tool === 'text') {
      const [x, y] = toBox(e);
      setTextAt({ x: Math.max(0, Math.min(BOX - 60, x)), y: Math.max(60, Math.min(BOX, y)) });
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrawing([toBox(e)]);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing) return;
    const p = toBox(e);
    const last = drawing[drawing.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 8 && drawing.length < 400) setDrawing([...drawing, p]);
  };
  const up = () => {
    if (drawing && drawing.length > 1 && notes.length < 40) setNotes([...notes, { t: 'line', pts: drawing }]);
    setDrawing(null);
  };
  const addText = () => {
    if (textAt && text.trim() && notes.length < 40) setNotes([...notes, { t: 'text', x: textAt.x, y: textAt.y, s: text.trim().slice(0, 60) }]);
    setText(''); setTextAt(null);
  };
  const save = async () => { setBusy(true); try { await onSave(notes); } finally { setBusy(false); } };

  const shown: Note[] = drawing ? [...notes, { t: 'line', pts: drawing }] : notes;

  return (
    <section className="overlay night" style={{ position: 'fixed', zIndex: 20 }} role="dialog" aria-modal="true" aria-label={t('listing.draw')}>
      <div className="overlay-top">
        <button className="round-btn soft" aria-label={t('common.back')} onClick={onClose}><Icon name="back" width={2.5} /></button>
        <h2 style={{ margin: 0, fontSize: 30, fontWeight: 800, lineHeight: 1.02, letterSpacing: -1 }}>
          {t('draw.title1')}<br /><span style={{ color: 'var(--ember-soft)' }}>{t('draw.title2')}</span>
        </h2>
        <span className="hand" style={{ fontSize: 22, color: 'var(--muted-light)' }}>{tool === 'text' && !textAt ? t('draw.tapForText') : t('draw.hint')}</span>
      </div>
      <div ref={wrap} className="draw-wrap" style={{ aspectRatio: '1', maxWidth: 520, alignSelf: 'center', width: 'calc(100% - 24px)' }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <ParcelShape geometry={geometry} photoUrl={photoUrl} notes={shown} />
        {textAt && (
          <div className="text-entry" onPointerDown={(e) => e.stopPropagation()}>
            <input autoFocus value={text} maxLength={60} placeholder={t('draw.textPh')} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addText()} />
            <button className="btn btn-ember" style={{ minHeight: 46 }} onClick={addText}>{t('draw.add')}</button>
          </div>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'center', gap: 14, padding: '16px 0 4px' }}>
        <button className="tool" aria-pressed={tool === 'pen'} aria-label={t('draw.pen')} onClick={() => { setTool('pen'); setTextAt(null); }}><Icon name="pen" /></button>
        <button className="tool" aria-pressed={tool === 'text'} aria-label={t('draw.text')} onClick={() => setTool('text')} style={{ fontWeight: 800, fontSize: 18 }}>Aa</button>
        <button className="tool" aria-label={t('draw.undo')} onClick={() => setNotes(notes.slice(0, -1))} disabled={!notes.length}><Icon name="undo" /></button>
      </div>
      <div className="cta-bar">
        <button className="btn btn-ember btn-block btn-tall" onClick={save} disabled={busy}>{t('draw.save')} · {notes.length}</button>
      </div>
    </section>
  );
}

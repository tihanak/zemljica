import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, useT } from '../i18n';
import { api, DEMO, type Ko, type Lead } from '../lib/api';
import { brand } from '../brand';
import { parse } from '../lib/leadImport';
import { ocrSupported, readScreenshot } from '../lib/ocr';
import { toast } from '../lib/toast';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { Icon } from '../components/Icon';
import { DemoNote } from '../components/DemoNote';
import { MiniMap } from '../components/MiniMap';
import { titleCase } from './ParcelSheet';

type Draft = { url: string; title: string; place: string; area: string; price: string; note: string; pos: [number, number] | null };
const blank: Draft = { url: '', title: '', place: '', area: '', price: '', note: '', pos: null };
const num = (s: string) => { const v = Number(s.replace(/\s/g, '').replace(',', '.')); return s.trim() && Number.isFinite(v) && v > 0 ? v : null; };
const centerOf = (k: Ko): [number, number] => [(k.west + k.east) / 2, (k.south + k.north) / 2];

/** Moja privatna karta (Ivanova "Moja karta"): oglasi s drugih stranica koje vidi samo kupac. */
function PrivateMap() {
  const t = useT();
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [max, setMax] = useState(200);
  const [kos, setKos] = useState<Ko[]>([]);
  const [edit, setEdit] = useState<Lead | 'new' | null>(null);
  const load = useCallback(() => api<{ leads: Lead[]; max: number }>('/api/leads').then((r) => { setLeads(r.leads); setMax(r.max); }).catch(() => setLeads([])), []);
  useEffect(() => { load(); api<Ko[]>('/api/ko').then(setKos).catch(() => {}); }, [load]);

  if (edit) return <LeadForm lead={edit === 'new' ? null : edit} kos={kos} onDone={() => { setEdit(null); load(); }} />;
  return (
    <div className="page-inner">
      <h1 className="page-title">{t('leads.title')}</h1>
      <p>{t('leads.intro')}</p>
      <button className="btn btn-block" disabled={(leads?.length ?? 0) >= max} onClick={() => setEdit('new')}><Icon name="plus" size={20} />{t('leads.add')}</button>
      {!leads && <p>{t('common.loading')}</p>}
      {leads?.length === 0 && <p className="muted">{t('leads.empty')}</p>}
      {leads?.map((l) => <LeadCard key={l.id} lead={l} onEdit={() => setEdit(l)} onChange={load} />)}
      {!!leads?.length && <span className="hint">{t('leads.count', { n: leads.length, max })}</span>}
    </div>
  );
}

function LeadCard({ lead: l, onEdit, onChange }: { lead: Lead; onEdit: () => void; onChange: () => void }) {
  const t = useT();
  const [link, setLink] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const call = async (path: string, method = 'POST', body: unknown = {}) => {
    try { return await api(`/api/leads/${l.id}${path}`, { method, body }); } catch (e: any) { toast(e.message); return null; }
  };
  const makeLink = async () => {
    const r = await call('/link');
    if (!r) return;
    const url = `${location.origin}${DEMO ? location.pathname + '#' : ''}${r.path}`;
    setLink(url);
    setPath(r.path);
    onChange();
  };
  const share = async () => {
    if (!link) return;
    const text = t('leads.shareText', { title: l.title });
    try {
      if (!DEMO && navigator.share) await navigator.share({ title: brand.name, text, url: link });
      else { await navigator.clipboard.writeText(`${text}\n${link}`); toast(t('share.copied')); }
    } catch { /* odustao */ }
  };
  useEffect(() => { if (l.answered_at && !l.seen) call('/seen', 'POST', { seen: true }); }, [l.answered_at, l.seen]); // eslint-disable-line react-hooks/exhaustive-deps
  const facts = [l.place, l.area_m2 ? fmtArea(l.area_m2) : null, l.price_eur ? fmtEur(l.price_eur) : null].filter(Boolean).join(' · ');
  return (
    <article className="card lead-card">
      <div className="row between">
        <b>{l.title}</b>
        {l.answered_at && !l.seen && <span className="pill">{t('leads.new')}</span>}
      </div>
      {facts && <span>{facts}</span>}
      {l.note && <p className="say">{l.note}</p>}
      {l.url && <a className="hint" href={l.url} target="_blank" rel="noreferrer noopener">{new URL(l.url).hostname} ↗</a>}
      {l.answered_at ? (
        <div className="lead-answer">
          <Icon name="check" size={18} />
          <span>{t('leads.answered', { broj: l.broj ?? '?', ko: titleCase(l.ko_name ?? ''), date: fmtDate(l.answered_at) })}</span>
          {l.parcel_id && <Link className="btn" to={`/?cestica=${l.parcel_id}`}>{t('leads.openParcel')}</Link>}
        </div>
      ) : l.link_active ? (
        <span className="hint">{t('leads.linkActive', { date: fmtDate(l.expires_at!) })}</span>
      ) : l.revoked_at ? <span className="hint">{t('leads.linkRevoked')}</span> : null}
      {link && (
        <div className="lead-link">
          <input readOnly value={link} aria-label={t('leads.link')} onFocus={(e) => e.target.select()} />
          <div className="row pair">
            <button className="btn" onClick={share}>{t('leads.share')}</button>
            {path && <Link className="btn alt" to={path}>{t('leads.preview')}</Link>}
          </div>
          <span className="hint">{t('leads.linkOnce')}</span>
          <DemoNote k="demo.no.link" />
        </div>
      )}
      <div className="row wrap" style={{ gap: 8 }}>
        {!l.answered_at && <button className="btn alt" onClick={makeLink}>{l.link_active ? t('leads.newLink') : t('leads.askSeller')}</button>}
        {l.link_active && <button className="btn alt" onClick={async () => { await call('/revoke'); setLink(null); onChange(); }}>{t('leads.revoke')}</button>}
        <button className="btn alt" onClick={onEdit}>{t('leads.edit')}</button>
        {sure
          ? <button className="btn danger" onClick={async () => { await call('', 'DELETE', undefined); onChange(); }}>{t('leads.confirmDelete')}</button>
          : <button className="btn alt danger" onClick={() => setSure(true)}>{t('leads.delete')}</button>}
      </div>
    </article>
  );
}

function LeadForm({ lead, kos, onDone }: { lead: Lead | null; kos: Ko[]; onDone: () => void }) {
  const t = useT();
  const [d, setD] = useState<Draft>(() => lead ? {
    url: lead.url ?? '', title: lead.title, place: lead.place ?? '', area: lead.area_m2 ? String(lead.area_m2) : '', price: lead.price_eur ? String(lead.price_eur) : '',
    note: lead.note ?? '', pos: lead.lng != null && lead.lat != null ? [lead.lng, lead.lat] : null,
  } : blank);
  const [paste, setPaste] = useState('');
  const [found, setFound] = useState<string | null>(null);
  const [ocr, setOcr] = useState<number | null>(null);
  const locked = !!lead?.answered_at;
  const names = useMemo(() => kos.map((k) => titleCase(k.name)), [kos]);
  const koByName = (n: string) => kos.find((k) => titleCase(k.name).toLowerCase() === n.trim().toLowerCase());
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));

  const fill = (text: string) => {
    const r = parse(text, names);
    const k = r.place ? koByName(r.place) : undefined;
    setD((x) => ({
      ...x,
      url: r.url || x.url, title: r.title || x.title, place: r.place ?? x.place,
      area: r.area ? String(r.area) : x.area, price: r.price ? String(r.price) : x.price,
      pos: x.pos ?? (k ? centerOf(k) : null),
    }));
    const got = [r.title && t('leads.f.title'), r.place && t('leads.f.place'), r.area && t('leads.f.area'), r.price && t('leads.f.price'), r.url && t('leads.f.url')].filter(Boolean);
    setFound(got.length ? `${t('leads.found')} ${got.join(', ')}${r.priceUncertain ? `. ${t('leads.priceUnsure')}` : ''}` : t('leads.foundNone'));
  };
  const fromImage = async (f: File | undefined) => {
    if (!f) return;
    setOcr(0);
    try { const text = await readScreenshot(f, setOcr); setPaste(text); fill(text); } catch { toast(t('leads.ocrFailed')); } finally { setOcr(null); }
  };
  const save = async () => {
    const body = {
      url: d.url.trim() || null, title: d.title.trim(), place: d.place.trim() || null, area_m2: num(d.area), price_eur: num(d.price), note: d.note.trim() || null,
      lng: d.pos?.[0] ?? null, lat: d.pos?.[1] ?? null,
    };
    try {
      if (lead) await api(`/api/leads/${lead.id}`, { method: 'PATCH', body: locked ? { price_eur: body.price_eur, note: body.note } : body });
      else await api('/api/leads', { body });
      onDone();
    } catch (e: any) { toast(e.message); }
  };
  const k = koByName(d.place);
  const mapCenter: [number, number] = d.pos ?? (k ? centerOf(k) : [brand.defaultView.lng, brand.defaultView.lat]);
  return (
    <div className="page-inner stack">
      <div className="row between"><h1 className="page-title">{lead ? t('leads.edit') : t('leads.add')}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onDone}><Icon name="close" /></button></div>
      {!locked && <div className="card">
        <label className="label" htmlFor="lead-paste">{t('leads.paste')}</label>
        <textarea id="lead-paste" rows={4} value={paste} placeholder={t('leads.pastePh')} onChange={(e) => setPaste(e.target.value)} />
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" disabled={!paste.trim()} onClick={() => fill(paste)}>{t('leads.read')}</button>
          {!DEMO && ocrSupported() && (
            <label className="btn alt">
              <input type="file" accept="image/*" hidden onChange={(e) => fromImage(e.target.files?.[0])} />
              {ocr === null ? t('leads.fromShot') : t('leads.reading', { n: Math.round(ocr * 100) })}
            </label>
          )}
        </div>
        {found && <span className="hint" role="status">{found}</span>}
        <span className="hint">{t('leads.onDevice')}</span>
        <DemoNote k="demo.no.ocr" />
      </div>}
      {locked && <p className="hint">{t('leads.locked')}</p>}
      <label className="label">{t('leads.f.title')}<input value={d.title} disabled={locked} maxLength={200} onChange={set('title')} /></label>
      <label className="label">{t('leads.f.place')}<input value={d.place} disabled={locked} list="lead-places" maxLength={120} onChange={set('place')} /></label>
      <datalist id="lead-places">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="row pair">
        <label className="label">{t('leads.f.area')}<input inputMode="decimal" value={d.area} disabled={locked} onChange={set('area')} /></label>
        <label className="label">{t('leads.f.price')}<input inputMode="decimal" value={d.price} onChange={set('price')} /></label>
      </div>
      <label className="label">{t('leads.f.url')}<input type="url" value={d.url} disabled={locked} onChange={set('url')} /></label>
      <label className="label">{t('leads.f.note')}<textarea rows={2} maxLength={2000} value={d.note} onChange={set('note')} /></label>
      <span className="label">{t('leads.f.pos')}</span>
      <MiniMap key={k?.id ?? "none"} center={mapCenter} zoom={d.pos ? 16 : 14} points={d.pos ? [d.pos] : []} label={t('leads.f.pos')}
        onClick={locked ? undefined : (c) => setD((x) => ({ ...x, pos: c }))} />
      <span className="hint">{d.pos ? t('leads.posSet') : t('leads.posHint')}</span>
      <button className="btn btn-block" disabled={!d.title.trim()} onClick={save}>{t('leads.save')}</button>
    </div>
  );
}

export function PrivateMapScreen() {
  return <div className="page"><TopBar /><RequireLogin><PrivateMap /></RequireLogin></div>;
}

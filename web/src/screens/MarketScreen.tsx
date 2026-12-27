import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fmtArea, fmtEur, quoted, useT } from '../i18n';
import { api, type BuyerRequest, type Ko, type MyLand, type PrivateInquiry, type RequestMatches } from '../lib/api';
import { landStyle, LAND_TYPES, REALTY_TYPES, type LandType } from '../lib/land';
import { toast } from '../lib/toast';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { Icon } from '../components/Icon';
import { titleCase } from './ParcelSheet';

/** Područje nacrtano na karti, za novi zahtjev kupca (karta ga spremi prije prelaska ovamo). */
export const AREA_KEY = 'zemljica.requestArea';
const range = (a: number | null, b: number | null, f: (n: number) => string) => (a && b ? `${f(a)} do ${f(b)}` : a ? `od ${f(a)}` : b ? `do ${f(b)}` : '');

/** Tržište (prema Ivanovoj Zemljici): moje zemljište i privatni upiti, zahtjevi kupaca. */
function Market() {
  const t = useT();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'land' | 'requests'>(params.get('tab') === 'zahtjevi' || params.has('novi') ? 'requests' : 'land');
  return (
    <>
      <div className="page-inner">
        <h1 className="page-title">{t('market.title')}</h1>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'land'} onClick={() => setTab('land')}>{t('market.myLand')}</button>
          <button role="tab" aria-selected={tab === 'requests'} onClick={() => setTab('requests')}>{t('market.requests')}</button>
        </div>
      </div>
      {tab === 'land' ? <MyLandTab /> : <RequestsTab startNew={params.has('novi')} />}
    </>
  );
}

function MyLandTab() {
  const t = useT();
  const nav = useNavigate();
  const [land, setLand] = useState<MyLand[] | null>(null);
  const [inq, setInq] = useState<PrivateInquiry[]>([]);
  const load = useCallback(() => {
    api<MyLand[]>('/api/land').then(setLand).catch(() => setLand([]));
    api<PrivateInquiry[]>('/api/inquiries').then(setInq).catch(() => {});
  }, []);
  useEffect(load, [load]);
  const answer = async (i: PrivateInquiry, action: 'accept' | 'decline') => {
    try {
      const r = await api<{ conversationId?: string }>(`/api/inquiries/${i.id}/${action}`, { method: 'POST', body: {} });
      if (r.conversationId) nav(`/poruke/${r.conversationId}`); else load();
    } catch (e: any) { toast(e.message); }
  };
  const pending = inq.filter((i) => i.status === 'pending');
  return (
    <div className="page-inner">
      <p>{t('market.myLandText')}</p>
      {pending.length > 0 && <h2>{t('market.inquiries', { n: pending.length })}</h2>}
      {pending.map((i) => (
        <div key={i.id} className="card">
          <b>{t('parcel.no', { broj: i.broj })}, {t('parcel.ko', { ko: titleCase(i.ko_name) })}</b>
          <span>{t('market.inquiryFrom', { name: i.buyer_name })}{(i.budget_from || i.budget_to) ? `, ${t('market.budget')} ${range(i.budget_from, i.budget_to, fmtEur)}` : ''}</span>
          {i.note && <p className="say">{quoted(i.note)}</p>}
          <div className="row pair">
            <button className="btn" onClick={() => answer(i, 'accept')}>{t('market.accept')}</button>
            <button className="btn alt" onClick={() => answer(i, 'decline')}>{t('market.decline')}</button>
          </div>
          <span className="hint">{t('market.acceptHint')}</span>
        </div>
      ))}
      {land?.length === 0 && <p className="muted">{t('market.myLandEmpty')}</p>}
      <div className="lines">
        {land?.map((l) => (
          <Link key={l.id} to={`/?cestica=${l.parcel_id}`}>
            <Icon name={l.mode === 'public' ? 'bell' : l.mode === 'private' ? 'shield' : 'search'} />
            <span className="grow"><b>{t('parcel.no', { broj: l.broj })}, {fmtArea(l.area_m2)}</b>
              <small>{t(`land.mode.${l.mode}`)}, {t('parcel.ko', { ko: titleCase(l.ko_name) })}</small>
              <small>{l.demand ? t('land.demandRange', { range: l.demand }) : t('land.demandFew')}{l.interested > 0 && `, ${t('land.interested', { n: l.interested })}`}{l.pending > 0 && `, ${t('market.pending', { n: l.pending })}`}</small></span>
          </Link>
        ))}
      </div>
      <Link className="btn alt btn-block" to="/?prodajem=1">{t('market.addLand')}</Link>
    </div>
  );
}

function RequestsTab({ startNew }: { startNew: boolean }) {
  const t = useT();
  const [items, setItems] = useState<BuyerRequest[] | null>(null);
  const [creating, setCreating] = useState(startNew);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => api<BuyerRequest[]>('/api/requests').then(setItems).catch(() => setItems([])), []);
  useEffect(() => { load(); }, [load]);
  const patch = async (r: BuyerRequest, body: object) => { await api(`/api/requests/${r.id}`, { method: 'PATCH', body }); load(); };
  const remove = async (r: BuyerRequest) => { await api(`/api/requests/${r.id}`, { method: 'DELETE' }); toast(t('market.requestRemoved')); load(); };
  return (
    <div className="page-inner">
      <p>{t('market.requestsText')}</p>
      {creating ? <NewRequest onDone={() => { setCreating(false); load(); }} /> : <button className="btn btn-block" onClick={() => setCreating(true)}><Icon name="plus" size={20} />{t('market.newRequest')}</button>}
      {items?.length === 0 && !creating && <p className="muted">{t('market.requestsEmpty')}</p>}
      {items?.map((r) => (
        <div key={r.id} className="card">
          <div className="row between"><b>{r.name}</b>{r.paused && <span className="hint">{t('market.paused')}</span>}</div>
          <span className="hint">{[r.area ? t('map.area') : r.ko_name && t('parcel.ko', { ko: titleCase(r.ko_name) }), r.land_type && t(`land.${r.land_type}`), range(r.min_area_m2, r.max_area_m2, fmtArea), r.budget_eur && `${t('market.budget')} ${fmtEur(r.budget_eur)}`].filter(Boolean).join(', ')}</span>
          <div className="chips">
            <button onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}><Icon name="search" size={18} />{t('market.matches')}</button>
            <button onClick={() => patch(r, { paused: !r.paused })}>{r.paused ? t('market.resume') : t('market.pause')}</button>
            <button onClick={() => remove(r)}><Icon name="close" size={18} />{t('market.withdraw')}</button>
          </div>
          <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={r.share_demand} onChange={(e) => patch(r, { shareDemand: e.target.checked })} /> {t('market.shareDemand')}</label>
          {open === r.id && <Matches request={r} />}
        </div>
      ))}
    </div>
  );
}

function NewRequest({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [kos, setKos] = useState<Ko[]>([]);
  const [area] = useState<[number, number][] | null>(() => { try { const a = sessionStorage.getItem(AREA_KEY); return a ? JSON.parse(a) : null; } catch { return null; } });
  const [f, setF] = useState({ name: '', ko: '', min: '', max: '', budget: '', land: '' as LandType | '', note: '', priv: true, share: true });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Ko[]>('/api/ko').then(setKos).catch(() => {}); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });
  const num = (s: string) => (s ? Number(s.replace(/\D/g, '')) : undefined);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      await api('/api/requests', { body: {
        name: f.name.trim() || t('market.requestDefault'), area: area ?? undefined, koId: area ? undefined : num(f.ko),
        minAreaM2: num(f.min), maxAreaM2: num(f.max), budgetEur: num(f.budget), landType: f.land || undefined, note: f.note.trim() || undefined,
        includePrivate: f.priv, shareDemand: f.share,
      } });
      try { sessionStorage.removeItem(AREA_KEY); } catch { /* */ }
      toast(t('market.requestSaved')); onDone();
    } catch (err: any) { setError(err.message); }
  };
  return (
    <form className="card" onSubmit={save}>
      <b>{t('market.newRequest')}</b>
      <div className="field"><label htmlFor="rn">{t('market.requestName')}</label><input id="rn" maxLength={120} value={f.name} placeholder={t('market.requestDefault')} onChange={set('name')} /></div>
      {area ? <span className="hint"><Icon name="area" size={16} /> {t('market.areaFromMap')}</span> : (
        <div className="field"><label htmlFor="rk">{t('search.ko')}</label>
          <select id="rk" required value={f.ko} onChange={set('ko')}>
            <option value="">{t('market.pickKo')}</option>
            {kos.map((k) => <option key={k.id} value={k.id}>{titleCase(k.name)}</option>)}
          </select>
          <span className="hint">{t('market.drawHint')}</span></div>
      )}
      <div className="row pair">
        <div className="field"><label htmlFor="rmin">{t('market.minArea')}</label><input id="rmin" inputMode="numeric" value={f.min} onChange={set('min')} /></div>
        <div className="field"><label htmlFor="rmax">{t('market.maxArea')}</label><input id="rmax" inputMode="numeric" value={f.max} onChange={set('max')} /></div>
      </div>
      <div className="row pair">
        <div className="field"><label htmlFor="rb">{t('market.budgetLabel')}</label><input id="rb" inputMode="numeric" value={f.budget} onChange={set('budget')} /></div>
        <div className="field"><label htmlFor="rl">{t('land.pick')}</label>
          <select id="rl" value={f.land} onChange={set('land')}><option value="">{t('market.anyLand')}</option>{([['land.group.land', LAND_TYPES], ['land.group.realty', REALTY_TYPES]] as const).map(([g, ks]) => <optgroup key={g} label={t(g)}>{ks.map((k) => <option key={k} value={k}>{t(`land.${k}`)}</option>)}</optgroup>)}</select></div>
      </div>
      <div className="field"><label htmlFor="rnote">{t('market.note')}</label><textarea id="rnote" rows={2} maxLength={1000} value={f.note} onChange={set('note')} /></div>
      <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={f.priv} onChange={set('priv')} /> {t('market.includePrivate')}</label>
      <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={f.share} onChange={set('share')} /> {t('market.shareDemand')}</label>
      <span className="hint">{t('market.requestPrivacy')}</span>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="row pair"><button type="button" className="btn alt" onClick={onDone}>{t('map.drawCancel')}</button><button className="btn">{t('market.saveRequest')}</button></div>
    </form>
  );
}

function Matches({ request: r }: { request: BuyerRequest }) {
  const t = useT();
  const nav = useNavigate();
  const [m, setM] = useState<RequestMatches | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const load = useCallback(() => api<RequestMatches>(`/api/requests/${r.id}/matches`).then(setM).catch(() => {}), [r.id]);
  useEffect(() => { load(); }, [load]);
  const interest = async (landId: string) => {
    try {
      await api(`/api/requests/${r.id}/matches/${landId}/interest`, { body: { note: note.trim(), budgetTo: r.budget_eur ?? undefined } });
      toast(t('market.interestSent')); setAsking(null); setNote(''); load();
    } catch (e: any) { toast(e.message); }
  };
  if (!m) return <p className="hint">{t('common.loading')}</p>;
  const none = !m.listings.length && !m.marks.length && !m.private.length;
  return (
    <div className="matches">
      {none && <p className="hint">{t('market.noMatches')}</p>}
      {m.listings.map((x) => (
        <button key={x.id} className="band" style={landStyle(x.land_type)} onClick={() => nav(`/?cestica=${x.parcel_id}&oglas=${x.id}`)}>
          <span className="grow"><b>{x.title}</b>{t('parcel.no', { broj: x.broj })}, {t('parcel.ko', { ko: titleCase(x.ko_name) })}</span><b>{fmtEur(x.price_eur)}</b>
        </button>
      ))}
      {m.marks.map((x) => (
        <button key={x.land_id} className="band" onClick={() => nav(`/?cestica=${x.parcel_id}`)}>
          <span className="grow"><b>{t('market.openToSell', { name: x.owner_name })}</b>{t('parcel.no', { broj: x.broj })}, {fmtArea(x.area_m2)}, {t('parcel.ko', { ko: titleCase(x.ko_name) })}</span>
        </button>
      ))}
      {m.private.map((x) => (
        <div key={x.land_id} className="card quiet" style={landStyle(x.land_type)}>
          <b><Icon name="shield" size={18} />{t('market.privateMatch', { land: t(`land.${x.land_type}`), area: fmtArea(x.approx_area_m2), ko: titleCase(x.ko_name) })}</b>
          {x.exchange && <span className="hint">{t('land.exchangeToo')}</span>}
          {x.inquiry_status === 'accepted' && x.conversation_id ? <Link className="btn" to={`/poruke/${x.conversation_id}`}>{t('market.openChat')}</Link>
            : x.inquiry_status ? <span className="hint">{t(`market.inquiry.${x.inquiry_status}`)}</span>
            : asking === x.land_id ? (
              <>
                <div className="field"><label htmlFor={`n-${x.land_id}`}>{t('market.noteToOwner')}</label>
                  <textarea id={`n-${x.land_id}`} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
                <span className="hint">{t('market.interestHint')}</span>
                <button className="btn" onClick={() => interest(x.land_id)}>{t('market.sendInterest')}</button>
              </>
            ) : <button className="btn alt" onClick={() => setAsking(x.land_id)}>{t('market.interest')}</button>}
        </div>
      ))}
    </div>
  );
}

export function MarketScreen() {
  return <div className="page"><TopBar /><RequireLogin><Market /></RequireLogin></div>;
}

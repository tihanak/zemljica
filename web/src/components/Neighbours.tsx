import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { brand } from '../brand';
import { fmtArea, useT } from '../i18n';
import { api, type Parcel } from '../lib/api';
import { polys, type Poly } from '../lib/geo';
import { downloadGeoJSON, MAX_GROUP, toMetres, type Neighbour, type ParcelGroup } from '../lib/explore';
import { useSession } from '../lib/session';
import { toast } from '../lib/toast';
import { Icon } from './Icon';

interface Item { id: number; broj: string; area_m2: number; geometry: Poly; use?: string | null }
/** Putovi i vode su čestice, ali ih nitko ne kupuje uz zemlju: vide se, ali se ne biraju. */
const NOT_LAND = /PUT|ULICA|CESTA|TRG|PRUGA|PARKIRALI|RIJEKA|KANAL|POTOK|JEZERO|MORE|BARA/;
const C = brand.colors;

/**
 * Odabir više susjednih čestica: dodiruj susjede na skici (povezane zajedničkim rubom, do 20),
 * vidi zbroj površine, spremi ih sve ili izvezi u GeoJSON.
 */
export function Neighbours({ parcel, onClose }: { parcel: Parcel; onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const [known, setKnown] = useState<Map<number, Item>>(() => new Map([[parcel.id, { id: parcel.id, broj: parcel.broj, area_m2: parcel.area_m2, geometry: parcel.geometry, use: parcel.land_use[0]?.name }]]));
  const [picked, setPicked] = useState<number[]>([parcel.id]);
  const [around, setAround] = useState<Set<number>>(new Set());
  const [group, setGroup] = useState<ParcelGroup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // susjedi svih odabranih čestica su kandidati za sljedeći dodir
  useEffect(() => {
    let live = true;
    Promise.all(picked.map((id) => api<Neighbour[]>(`/api/parcels/${id}/adjacent`).catch(() => [] as Neighbour[]))).then((lists) => {
      if (!live) return;
      setKnown((k) => { const n = new Map(k); lists.flat().forEach((x) => n.set(x.id, x)); return n; });
      setAround(new Set(lists.flat().map((x) => x.id).filter((id) => !picked.includes(id))));
    });
    api<ParcelGroup>('/api/parcels/group', { body: { ids: picked } }).then((g) => { if (live) { setGroup(g); setError(null); } }).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [picked]);

  const toggle = (id: number) => {
    if (id === parcel.id) return;
    if (picked.includes(id)) {
      // ukloni česticu; ako bi se odabir raspao, poslužitelj to javi i vraćamo prethodno
      setPicked((p) => p.filter((x) => x !== id));
      return;
    }
    if (picked.length >= MAX_GROUP) { toast(t('neighbours.max', { n: MAX_GROUP })); return; }
    setPicked((p) => [...p, id]);
  };

  // skica u metrima: odabrane u tinti, susjedi bijeli s obrubom
  const sketch = useMemo(() => {
    const items = [...known.values()].filter((x) => picked.includes(x.id) || around.has(x.id));
    const first = polys(parcel.geometry)[0][0][0] as [number, number];
    const m = toMetres(first);
    const shapes = items.map((x) => ({ x, rings: polys(x.geometry).flatMap((p) => p.map((r) => r.map(m))) }));
    // okvir je oko odabranih čestica, s rubom za susjede (dugi putovi ne smiju smanjiti skicu)
    const mine = shapes.filter((s) => picked.includes(s.x.id));
    const xs = mine.flatMap((s) => s.rings.flat().map((p) => p[0])), ys = mine.flatMap((s) => s.rings.flat().map((p) => p[1]));
    const [w, e, so, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pad = Math.max(e - w, n - so, 30) * 0.6;
    return { shapes, view: `${w - pad} ${-n - pad} ${e - w + 2 * pad} ${n - so + 2 * pad}` };
  }, [known, picked, around, parcel.geometry]);
  const d = (rings: [number, number][][]) => rings.map((r) => 'M' + r.map(([x, y]) => `${x.toFixed(1)} ${(-y).toFixed(1)}`).join('L') + 'Z').join('');

  const saveAll = async () => {
    if (!me) { nav('/profil?next=/'); return; }
    setBusy(true);
    try { await Promise.all(picked.map((id) => api(`/api/favorites/${id}`, { method: 'PUT' }))); toast(t('neighbours.saved', { n: picked.length })); }
    catch { toast(t('common.error')); } finally { setBusy(false); }
  };
  const exportAll = async () => {
    try { downloadGeoJSON(await api('/api/parcels/export', { body: { ids: picked } }), `zemljica-${parcel.broj.replace(/\W+/g, '-')}.geojson`); }
    catch { toast(t('common.error')); }
  };

  return (
    <section className="overlay sheet-panel" role="dialog" aria-modal="true" aria-label={t('neighbours.title')}>
      <div className="row between"><h1>{t('neighbours.title')}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
      <span className="hint">{t('neighbours.text')}</span>
      <svg className="neighbours" viewBox={sketch.view} preserveAspectRatio="xMidYMid meet" role="group" aria-label={t('neighbours.title')}>
        {sketch.shapes.map(({ x, rings }) => {
          const on = picked.includes(x.id), off = !on && NOT_LAND.test(x.use ?? '');
          if (off) return <path key={x.id} d={d(rings)} fillRule="evenodd" vectorEffect="non-scaling-stroke" fill={C.path} stroke={C.hedge} strokeWidth={1} aria-hidden="true" />;
          return (
            <path key={x.id} d={d(rings)} fillRule="evenodd" vectorEffect="non-scaling-stroke" role="button" tabIndex={0}
              aria-pressed={on} aria-label={t('neighbours.parcel', { broj: x.broj, area: fmtArea(x.area_m2) })}
              fill={on ? C.ink : C.white} stroke={on ? C.white : C.ink} strokeWidth={1.5}
              style={{ cursor: x.id === parcel.id ? 'default' : 'pointer' }}
              onClick={() => toggle(x.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(x.id); } }} />
          );
        })}
      </svg>
      <div className="card">
        <b>{t('neighbours.sum', { n: picked.length, area: fmtArea(group?.area_m2 ?? parcel.area_m2) })}</b>
        <span className="hint">{(group?.parcels ?? [{ broj: parcel.broj }]).map((p) => t('parcel.no', { broj: p.broj })).join(', ')}</span>
        {error && <div className="error" role="alert">{error}</div>}
      </div>
      <div className="row pair">
        <button className="btn" onClick={saveAll} disabled={busy || !!error}><Icon name="bookmark" size={20} />{t('neighbours.saveAll')}</button>
        <button className="btn alt" onClick={exportAll} disabled={!!error}><Icon name="download" size={20} />{t('export.geojson')}</button>
      </div>
      <p className="hint">{t('neighbours.disclaimer')}</p>
    </section>
  );
}

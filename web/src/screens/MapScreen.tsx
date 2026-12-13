import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { brand } from '../brand';
import { fmtDate, fmtShortEur, useT } from '../i18n';
import { api, ApiError, DEMO, type Ko, type LiveListing, type Parcel } from '../lib/api';
import { useConfig } from '../lib/config';
import { contains } from '../lib/geo';
import { offlineData, offlineList, offlineParcelAt, removeOffline, saveOffline, type OfflineKo } from '../lib/offline';
import { useSession } from '../lib/session';
import { toast } from '../lib/toast';
import { handRing } from '../lib/shape';
import { Icon } from '../components/Icon';
import { TopBar } from '../components/TopBar';
import { Rich } from '../components/Rich';
import { ParcelSheet } from './ParcelSheet';
import { ParcelDetail } from './ParcelDetail';
import { SearchOverlay } from './SearchOverlay';

// Vite ne prepoznaje automatski MapLibre worker, pa mu dajemo izravan URL.
maplibregl.setWorkerUrl(workerUrl);

type GeoJSONSource = maplibregl.GeoJSONSource;
const C = brand.colors;
const MIN_PARCEL_ZOOM = DEMO ? 13 : 14; // pregled ima čestice u GeoJSON-u, vidljive i iz daljega
// u pregledu karta kreće tako da se vide svi primjeri oglasa
const START = DEMO ? { lng: 16.3330, lat: 46.2962, zoom: 14.3 } : brand.defaultView;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const ROADS = ['PUT', 'ULICA', 'CESTA', 'NERAZVRSTANA CESTA', 'TRG', 'ŽELJEZNIČKA PRUGA', 'PARKIRALIŠTE'];
const WATER = ['RIJEKA', 'KANAL', 'POTOK', 'JEZERO', 'BARA', 'RIBNJAK'];
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());

type Filter = 'all' | 'kuca' | 'zemljiste';
type Pt = [number, number];
/** Zemljica 2: svjetlo na karti prema dobu dana. Navečer zemljice na prodaju jače svijetle. */
const DAYLIGHT = [
  { key: 'map.morning', ground: '#E6ECDA', glow: 0.45, shadow: [-3, 1.5] },
  { key: 'map.noon', ground: '#E4E9D2', glow: 0.3, shadow: [0, 1] },
  { key: 'map.evening', ground: '#EEE2CF', glow: 0.85, shadow: [4, 2] },
] as const;
/** Stil je spreman kad postoji prvi sloj; isStyleLoaded() je false i dok se učitavaju izvori. */
const onStyle = (m: maplibregl.Map, fn: () => void) => { if (m.getLayer('bg')) fn(); else m.once('load', fn); };
const nowTod = () => { const h = new Date().getHours(); return h < 11 ? 0 : h < 17 ? 1 : 2; };
const USES = ['ORANICA', 'VOĆNJAK', 'VINOGRAD', 'LIVADA', 'PAŠNJAK', 'ŠUMA', 'DVORIŠTE', 'VRT'];
const ringOf = (pts: Pt[]): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[...pts, pts[0]]] });

export function MapScreen({ active }: { active: boolean }) {
  const t = useT();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const [kos, setKos] = useState<Ko[]>([]);
  const [center, setCenter] = useState<{ lng: number; lat: number; zoom: number }>({ ...START });
  const [live, setLive] = useState<LiveListing[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<Parcel | null>(null);
  const [ring, setRing] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [detail, setDetail] = useState(false);
  const [search, setSearch] = useState(false);
  const [gpsOn, setGpsOn] = useState(false);
  const cfg = useConfig();
  const { me } = useSession();
  // 3. filter po vrsti zemljišta, 4. nacrtano područje
  const [use, setUse] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [pts, setPts] = useState<Pt[]>([]);
  const [area, setArea] = useState<Pt[] | null>(null);
  const drawingRef = useRef(false);
  drawingRef.current = drawing;
  const [panel, setPanel] = useState<'layers' | 'save' | null>(null);
  // 10. bez signala, 9. građevinsko područje
  const [offline, setOffline] = useState<OfflineKo[]>(() => offlineList());
  const [offlineSim, setOfflineSim] = useState(false);
  const [netDown, setNetDown] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const offlineMode = offlineSim || netDown;
  const offlineRef = useRef(false);
  offlineRef.current = offlineMode;
  const [zoneOn, setZoneOn] = useState(false);
  const [tod, setTod] = useState(nowTod);

  const koHere = kos
    .filter((k) => center.lng >= k.west && center.lng <= k.east && center.lat >= k.south && center.lat <= k.north)
    .sort((a, b) => (a.east - a.west) * (a.north - a.south) - (b.east - b.west) * (b.north - b.south))[0];

  const visible = live.filter((l) => (filter === 'all' || l.kind === filter) && (!use || l.use === use)
    && (!area || contains(ringOf(area), l.lng, l.lat)));

  // ---- rukom nacrtan krug oko odabrane čestice ----
  const placeRing = useCallback(() => {
    const m = map.current;
    if (!m || !sel) { setRing(null); return; }
    const g = sel.listing?.geometry ?? sel.geometry;
    const coords = (g.type === 'MultiPolygon' ? g.coordinates.flat(2) : g.type === 'Polygon' ? g.coordinates.flat() : []) as number[][];
    const pts = coords.map((c) => m.project([c[0], c[1]]));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const pad = 22;
    const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
    setRing({ x, y, w: Math.max(...xs) - x + pad, h: Math.max(...ys) - y + pad });
  }, [sel]);
  useEffect(() => {
    placeRing();
    const m = map.current;
    if (!m) return;
    m.on('move', placeRing);
    return () => { m.off('move', placeRing); };
  }, [placeRing]);

  const select = useCallback(async (q: { id?: number; lng?: number; lat?: number }, fly = false) => {
    setNotice(null);
    const fromDevice = async () => {
      const p = q.lng !== undefined ? await offlineParcelAt(q.lng, q.lat!) : null;
      setSel(p);
      if (!p) setNotice(t('map.noParcel'));
    };
    if (offlineRef.current) { await fromDevice(); return; }
    try {
      const p = q.id ? await api<Parcel>(`/api/parcels/${q.id}`) : await api<Parcel>(`/api/parcels/at?lng=${q.lng}&lat=${q.lat}`);
      setSel(p);
      if (fly && map.current) {
        const h = map.current.getContainer().clientHeight;
        map.current.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.current.getZoom(), 17), padding: { top: 60, bottom: Math.round(h * 0.5), left: 0, right: 0 } });
      }
    } catch (e) {
      if (!(e instanceof ApiError) && offlineList().length) { await fromDevice(); return; }
      setSel(null);
      setNotice(e instanceof ApiError && e.status === 404 ? t('map.noParcel') : t('common.error'));
    }
  }, [t]);

  // ---- inicijalizacija karte ----
  useEffect(() => {
    if (!box.current || map.current) return;
    const vector = !DEMO;
    const base = DEMO ? import.meta.env.BASE_URL : '/';
    const src = (layer: 'parcels' | 'buildings') => (vector ? { source: 'katastar', 'source-layer': layer } : { source: layer });
    const sources: Record<string, maplibregl.SourceSpecification> = vector
      ? { katastar: { type: 'vector', tiles: [`${location.origin}/tiles/{z}/{x}/{y}.pbf`], minzoom: 14, maxzoom: 18, attribution: t('map.attribution') } }
      : {
          parcels: { type: 'geojson', data: `${base}demo/cestice.json`, attribution: t('map.attribution') },
          buildings: { type: 'geojson', data: `${base}demo/zgrade.json` },
        };
    if (brand.basemap) sources.base = { type: 'raster', tiles: [...brand.basemap.tiles], tileSize: 256, attribution: brand.basemap.attribution };

    let m: maplibregl.Map;
    try {
    m = new maplibregl.Map({
      container: box.current,
      center: [START.lng, START.lat],
      zoom: START.zoom,
      minZoom: DEMO ? 13 : 7,
      maxZoom: 20,
      attributionControl: false,
      style: {
        version: 8,
        sources: { ...sources, me: { type: 'geojson', data: EMPTY }, area: { type: 'geojson', data: EMPTY }, offline: { type: 'geojson', data: EMPTY } },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': C.olive } },
          ...(brand.basemap ? [{ id: 'base', type: 'raster' as const, source: 'base', paint: { 'raster-opacity': 0.5, 'raster-saturation': -0.6 } }] : []),
          {
            id: 'parcels-fill', type: 'fill', ...src('parcels'),
            paint: {
              'fill-color': ['match', ['get', 'use'], ROADS, C.white, WATER, C.sea, 'ŠUMA', '#D3DCBC', C.paper],
              'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 15, 1],
            },
          } as any,
          {
            id: 'parcels-line', type: 'line', ...src('parcels'),
            paint: { 'line-color': C.night, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.12, 17, 0.3], 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.5, 18, 1.4] },
          } as any,
          { id: 'buildings-shadow', type: 'fill', ...src('buildings'), minzoom: 15, paint: { 'fill-color': C.night, 'fill-opacity': 0.14, 'fill-translate': [0, 1], 'fill-translate-transition': { duration: 520 } } } as any,
          { id: 'buildings', type: 'fill', ...src('buildings'), minzoom: 15, paint: { 'fill-color': C.night, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0.25, 18, 0.55] } } as any,
          {
            id: 'sale-glow', type: 'line', ...src('parcels'), filter: ['==', ['get', 'id'], -1],
            paint: { 'line-color': C.ember, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 10, 18, 30], 'line-blur': ['interpolate', ['linear'], ['zoom'], 14, 8, 18, 22], 'line-opacity': 0.55 },
          } as any,
          { id: 'sale-fill', type: 'fill', ...src('parcels'), filter: ['==', ['get', 'id'], -1], paint: { 'fill-color': C.ember, 'fill-opacity': 0.82 } } as any,
          { id: 'offline-line', type: 'line', source: 'offline', layout: { visibility: 'none' }, paint: { 'line-color': C.night, 'line-opacity': 0.35, 'line-width': 1 } },
          { id: 'area-fill', type: 'fill', source: 'area', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': C.ember, 'fill-opacity': 0.08 } },
          { id: 'area-line', type: 'line', source: 'area', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': C.night, 'line-width': 3, 'line-dasharray': [2, 1.5] } },
          { id: 'area-pts', type: 'circle', source: 'area', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': C.white, 'circle-stroke-color': C.night, 'circle-stroke-width': 3 } },
          { id: 'me-dot', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': C.night, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
        ],
      },
    });
    } catch {
      // stariji uređaj bez WebGL-a: aplikacija radi dalje, karta pokazuje poruku
      setNotice(t('map.noWebgl'));
      return;
    }
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    m.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: 'metric' }), 'bottom-left');
    m.on('moveend', () => {
      const c = m.getCenter();
      setCenter({ lng: c.lng, lat: c.lat, zoom: m.getZoom() });
    });
    m.on('click', (e: maplibregl.MapMouseEvent) => {
      if (drawingRef.current) { setPts((p) => [...p, [e.lngLat.lng, e.lngLat.lat]]); return; }
      if (m.getZoom() < MIN_PARCEL_ZOOM) { m.easeTo({ center: e.lngLat, zoom: 16 }); return; }
      select({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });
    map.current = m;
    api<Ko[]>('/api/ko').then(setKos).catch(() => {});
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (active) map.current?.resize(); }, [active]);

  // ---- zemljice na prodaju u vidljivom području ----
  const reloadLive = useCallback(() => {
    const m = map.current;
    if (!m) return;
    const b = m.getBounds();
    const pad = 0.03;
    const bbox = [b.getWest() - pad, b.getSouth() - pad, b.getEast() + pad, b.getNorth() + pad].map((n) => n.toFixed(5)).join(',');
    api<LiveListing[]>(`/api/listings/live?bbox=${bbox}`).then(setLive).catch(() => {});
  }, []);
  useEffect(reloadLive, [center.lng, center.lat, center.zoom, reloadLive]);

  // u pregledu: prvi put pokaži sve primjere oglasa na ekranu
  const fitted = useRef(false);
  useEffect(() => {
    const m = map.current;
    if (!DEMO || fitted.current || !m || live.length < 2) return;
    fitted.current = true;
    const xs = live.map((l) => l.lng), ys = live.map((l) => l.lat);
    m.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 110, bottom: 150, left: 50, right: 50 }, maxZoom: 16, duration: 0 });
  }, [live]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const shown = visible;
    const ids = shown.flatMap((l) => l.parcel_ids);
    const f: any = ['in', ['get', 'id'], ['literal', ids.length ? ids : [-1]]];
    const apply = () => { m.setFilter('sale-glow', f); m.setFilter('sale-fill', f); };
    onStyle(m, apply);

    markers.current.forEach((mk) => mk.remove());
    markers.current = shown.map((l) => {
      const el = document.createElement('button');
      el.className = 'price-pin' + (sel?.listing?.id === l.id ? ' sel' : '');
      el.textContent = fmtShortEur(l.price_eur);
      el.setAttribute('aria-label', `${l.title}, ${l.price_eur} €`);
      el.addEventListener('click', (ev) => { ev.stopPropagation(); select({ id: l.parcel_id }, true); });
      return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -6] }).setLngLat([l.lng, l.lat]).addTo(m);
    });
  }, [visible, sel, select]);

  // ---- nacrtano područje na karti ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const shape = drawing ? pts : area ?? [];
    const fs: GeoJSON.Feature[] = [];
    if (shape.length >= 3) fs.push({ type: 'Feature', properties: {}, geometry: ringOf(shape) });
    else if (shape.length === 2) fs.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: shape } });
    if (drawing) shape.forEach((c) => fs.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }));
    const apply = () => (m.getSource('area') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: fs });
    onStyle(m, apply);
  }, [drawing, pts, area]);

  // ---- bez signala: obris čestica iz spremljene k.o. (stvarna aplikacija; pregled ih već ima) ----
  useEffect(() => {
    const on = () => setNetDown(false), off = () => setNetDown(true);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m || DEMO) return;
    (async () => {
      const features = offlineMode ? (await Promise.all(offline.map((k) => offlineData(k.id)))).flatMap((fc) => fc?.features ?? []) : [];
      (m.getSource('offline') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
      m.setLayoutProperty('offline-line', 'visibility', offlineMode ? 'visible' : 'none');
    })();
  }, [offlineMode, offline]);

  // ---- svjetlo prema dobu dana ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const d = DAYLIGHT[tod];
    const apply = () => {
      m.setPaintProperty('bg', 'background-color', d.ground);
      m.setPaintProperty('sale-glow', 'line-opacity', d.glow);
      m.setPaintProperty('buildings-shadow', 'fill-translate', [d.shadow[0] * 2, d.shadow[1] * 2]);
    };
    onStyle(m, apply);
    if (box.current) box.current.style.backgroundColor = d.ground;
  }, [tod]);

  // ---- 9. građevinsko područje (WMS, samo ako je izvor podešen) ----
  useEffect(() => {
    const m = map.current;
    if (!m || !cfg.buildingZoneWms) return;
    const apply = () => {
      if (zoneOn && !m.getSource('zone')) {
        m.addSource('zone', { type: 'raster', tiles: [cfg.buildingZoneWms], tileSize: 256, attribution: t('layers.zoneSource') });
        m.addLayer({ id: 'zone', type: 'raster', source: 'zone', paint: { 'raster-opacity': 0.45 } }, 'sale-glow');
      } else if (!zoneOn && m.getSource('zone')) { m.removeLayer('zone'); m.removeSource('zone'); }
    };
    onStyle(m, apply);
  }, [zoneOn, cfg.buildingZoneWms, t]);

  // ---- odabir iz URL-a (?cestica=ID) ----
  useEffect(() => {
    const id = params.get('cestica');
    if (!id || !map.current) return;
    select({ id: Number(id) }, true);
    params.delete('cestica');
    setParams(params, { replace: true });
  }, [params, setParams, select]);

  // ---- GPS ----
  const watchId = useRef<number | null>(null);
  const showMe = (lng: number, lat: number) => (map.current?.getSource('me') as GeoJSONSource | undefined)?.setData({ type: 'Point', coordinates: [lng, lat] });
  const locate = useCallback(() => {
    if (DEMO) {
      // u pregledu preglednik ne daje lokaciju: simuliramo hod po Varaždinu
      const { lng, lat } = brand.defaultView;
      setGpsOn(true); showMe(lng, lat); setNotice(t('map.simulatedGps'));
      map.current?.flyTo({ center: [lng, lat], zoom: 17 });
      return;
    }
    if (!navigator.geolocation) { setNotice(t('map.gpsDenied')); return; }
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    let first = true;
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { longitude: lng, latitude: lat } = pos.coords;
        setGpsOn(true); showMe(lng, lat);
        if (first) {
          first = false;
          const inside = kos.length === 0 || kos.some((k) => lng >= k.west && lng <= k.east && lat >= k.south && lat <= k.north);
          if (inside) map.current?.flyTo({ center: [lng, lat], zoom: 17 }); else setNotice(t('map.outside'));
        }
      },
      () => { setGpsOn(false); setNotice(t('map.gpsDenied')); },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
  }, [kos, t]);

  const startDraw = () => { setSel(null); setPts([]); setDrawing(true); setPanel(null); };
  const finishDraw = () => { if (pts.length >= 3) setArea(pts); setDrawing(false); setPts([]); };
  const koForOffline = sel ? kos.find((k) => k.id === sel.ko_id) : koHere;
  const uses = [...new Set([...USES, ...live.map((l) => l.use).filter(Boolean) as string[]])];

  const dataDate = kos.map((k) => k.data_updated).filter(Boolean).sort().pop();
  const place = sel ? titleCase(sel.ko_name) : t('map.region');

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
      <TopBar
        sub={<Rich text={t('map.subtitle', { place, n: live.length })} />}
        right={<button className="round-btn soft" aria-label={t('map.search')} onClick={() => setSearch(true)}><Icon name="search" size={20} /></button>}
        below={
          <div className="daylight" role="group" aria-label={t('map.daylight')}>
            {DAYLIGHT.map((d, i) => <button key={d.key} type="button" aria-pressed={tod === i} onClick={() => setTod(i)}>{t(d.key)}</button>)}
          </div>
        }
      />
      <div style={{ position: 'relative', flex: 1, marginTop: -28 }}>
        <div ref={box} className="map" role="application" aria-label="Katastarska karta" />
        {ring && (
          <svg className="hand-ring" width={ring.w} height={ring.h} style={{ transform: `translate(${ring.x}px, ${ring.y}px)` }} aria-hidden="true">
            <path d={handRing(ring.w, ring.h)} fill="none" stroke={C.night} strokeWidth={4} strokeLinecap="round" />
          </svg>
        )}

        <div className="map-chips" style={{ top: 40 }}>
          <button className={'chip' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>{t('map.forSale')} · {live.length}</button>
          <button className={'chip' + (filter === 'kuca' ? ' on' : '')} onClick={() => setFilter(filter === 'kuca' ? 'all' : 'kuca')}>{t('map.houses')}</button>
          <button className={'chip' + (filter === 'zemljiste' ? ' on' : '')} onClick={() => setFilter(filter === 'zemljiste' ? 'all' : 'zemljiste')}>{t('map.land')}</button>
          <label className={'chip select' + (use ? ' on' : '')}>
            <span className="sr-only">{t('map.use')}</span>
            <select value={use} onChange={(e) => setUse(e.target.value)} aria-label={t('map.use')}>
              <option value="">{t('map.useAll')}</option>
              {uses.map((u) => <option key={u} value={u}>{titleCase(u)}</option>)}
            </select>
          </label>
          {area && <button className="chip on" onClick={() => setArea(null)} aria-label={t('map.areaClear')}>{t('map.area')} ✕</button>}
        </div>
        <div className="map-tools" style={{ top: 40 }}>
          <button className="round-btn white" aria-label={t('map.myLocation')} aria-pressed={gpsOn} onClick={locate}><Icon name="gps" /></button>
          <button className="round-btn white" aria-label={t('map.draw')} title={t('map.draw')} aria-pressed={drawing || !!area} onClick={startDraw}><Icon name="area" /></button>
          <button className="round-btn white" aria-label={t('map.layers')} title={t('map.layers')} aria-pressed={panel === 'layers'} onClick={() => setPanel(panel === 'layers' ? null : 'layers')}><Icon name="layers" /></button>
        </div>
        {offlineMode && <div className="offline-badge" role="status"><Icon name="offline" size={16} />{t('layers.offlineOn')}</div>}
        {zoneOn && <div className="zone-note" role="note"><b>{t('layers.zone')}.</b> {t('layers.zoneText')}</div>}

        {drawing && (
          <div className="draw-bar" role="toolbar" aria-label={t('map.draw')}>
            <span>{t('map.drawHint')} <b className="mono">{pts.length}</b></span>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-light" onClick={() => { setDrawing(false); setPts([]); }}>{t('map.drawCancel')}</button>
              <button className="btn btn-light" disabled={!pts.length} onClick={() => setPts((p) => p.slice(0, -1))}><Icon name="undo" size={18} /> {t('map.drawUndo')}</button>
              <button className="btn btn-ember" disabled={pts.length < 3} onClick={finishDraw}>{t('map.drawDone')}</button>
            </div>
          </div>
        )}

        {!sel && !drawing && (area || use) && (
          <button className="save-search" onClick={() => (me ? setPanel('save') : nav('/profil?next=/'))}><Icon name="bell" size={18} /> {t('map.saveSearch')}</button>
        )}

        {!sel && !drawing && !(area || use) && (
          <div className="map-hint" role="status">
            <span className="sw" />
            <span>
              {notice ?? (center.zoom < MIN_PARCEL_ZOOM ? t('map.zoomIn') : t('map.hint'))}
              <small>{t('map.attribution')}{dataDate ? ` (${t('map.dataDate', { date: fmtDate(dataDate) })})` : ''}</small>
            </span>
          </div>
        )}

        {sel && (
          <ParcelSheet
            parcel={sel}
            onClose={() => setSel(null)}
            onMeet={() => setDetail(true)}
            onSell={() => nav(`/prodajem/novi?cestica=${sel.id}`)}
            onChange={setSel}
          />
        )}
      </div>

      {panel === 'save' && (
        <SaveSearch area={area} kind={filter} use={use} max={visible.length} onClose={() => setPanel(null)} />
      )}
      {panel === 'layers' && (
        <section className="overlay sheet-panel" role="dialog" aria-label={t('layers.title')}>
          <div className="row between"><h2 style={{ margin: 0 }}>{t('layers.title')}</h2>
            <button className="round-btn soft" aria-label={t('parcel.close')} onClick={() => setPanel(null)}><Icon name="close" size={18} /></button></div>
          <div className="card">
            <b><Icon name="download" size={18} /> {t('layers.offline')}</b>
            <span className="hint">{t('layers.offlineText')}</span>
            {offline.map((k) => (
              <div key={k.id} className="row between" style={{ gap: 8 }}>
                <span style={{ fontSize: 14 }}>✓ {t('layers.offlineSaved', { name: titleCase(k.name), n: k.count.toLocaleString('hr-HR'), date: fmtDate(k.saved_at) })}</span>
                <button className="btn btn-light" onClick={async () => { await removeOffline(k.id); setOffline(offlineList()); if (!offlineList().length) setOfflineSim(false); }}>{t('layers.offlineRemove')}</button>
              </div>
            ))}
            {koForOffline && !offline.some((k) => k.id === koForOffline.id) ? (
              <button className="btn btn-night btn-block" onClick={async () => {
                try { await saveOffline(koForOffline); setOffline(offlineList()); } catch { toast(t('common.error')); }
              }}>{t('layers.offlineSave', { name: titleCase(koForOffline.name), n: koForOffline.parcels.toLocaleString('hr-HR') })}</button>
            ) : !koForOffline && <span className="hint">{t('layers.offlineNone')}</span>}
            {DEMO && offline.length > 0 && (
              <label className="row" style={{ gap: 8, fontSize: 14 }}>
                <input type="checkbox" checked={offlineSim} onChange={(e) => { setOfflineSim(e.target.checked); setSel(null); }} /> {t('layers.offlineTry')}
              </label>
            )}
          </div>
          <div className="card">
            <b><Icon name="layers" size={18} /> {t('layers.zone')}</b>
            {cfg.buildingZoneWms ? (
              <label className="row" style={{ gap: 8, fontSize: 14 }}>
                <input type="checkbox" checked={zoneOn} onChange={(e) => setZoneOn(e.target.checked)} /> {t('layers.zoneText')}
              </label>
            ) : <span className="hint">{t('layers.zoneSoon')} {t('layers.zoneText')}</span>}
          </div>
        </section>
      )}
      {detail && sel?.listing && <ParcelDetail parcel={sel} onClose={() => setDetail(false)} />}
      {search && <SearchOverlay kos={kos} onClose={() => setSearch(false)} onPick={(id) => { setSearch(false); select({ id }, true); }} />}
    </div>
  );
}

/** 4. Spremi pretragu: područje + vrsta + najviša cijena → obavijest kad se pojavi novi oglas. */
function SaveSearch({ area, kind, use, max, onClose }: { area: Pt[] | null; kind: Filter; use: string; max: number; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      await api('/api/searches', { body: {
        name: name.trim() || t('map.area'), area: area ?? undefined, kind: kind === 'all' ? undefined : kind,
        landUse: use || undefined, maxPrice: price ? Number(price) : undefined,
      } });
      toast(t('search.saved'));
      onClose();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const cond = [area && t('map.area'), kind !== 'all' && (kind === 'kuca' ? t('map.houses') : t('map.land')), use && titleCase(use)].filter(Boolean).join(' · ');
  return (
    <section className="overlay sheet-panel" role="dialog" aria-label={t('search.saveTitle')}>
      <div className="row between"><h2 style={{ margin: 0 }}>{t('search.saveTitle')}</h2>
        <button className="round-btn soft" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" size={18} /></button></div>
      <span className="hint">{t('search.saveText')}</span>
      <div className="card"><span className="label">{t('search.summary')}</span><b>{cond}</b><span className="hint">{t('search.matches', { n: max })}</span></div>
      <div className="field"><label htmlFor="sn">{t('search.name')}</label><input id="sn" value={name} placeholder={t('search.namePh')} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
      <div className="field"><label htmlFor="sp">{t('search.maxPrice')}</label><input id="sp" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} /></div>
      {error && <div className="error">{error}</div>}
      <button className="btn btn-ember btn-block btn-tall" disabled={busy} onClick={save}><Icon name="bell" size={18} /> {t('search.saveTitle')}</button>
    </section>
  );
}

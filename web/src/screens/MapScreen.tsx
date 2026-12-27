import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { brand } from '../brand';
import { DealToggle } from '../components/DealFields';
import { priceOf, type Deal } from '../lib/deal';
import { fmtDate, plural, useT, locale } from '../i18n';
import { api, ApiError, DEMO, type Ko, type Lead, type LiveListing, type Parcel, type SiParcel } from '../lib/api';
import { useConfig } from '../lib/config';
import { bbox, contains, type Poly } from '../lib/geo';
import { offlineData, offlineList, offlineParcelAt, removeOffline, saveOffline, type OfflineKo } from '../lib/offline';
import { useSession } from '../lib/session';
import { toast } from '../lib/toast';
import { ALL_TYPES, GROUPS, isUnit, landStyle, LAND_GROUPS, REALTY_GROUPS, type LandType } from '../lib/land';
import { keep } from '../lib/kept';
import type { MessageKey } from '../i18n/hr';
import { pxPerMetre, saleData } from '../lib/saleLayer';
import { Icon } from '../components/Icon';
import { BackButton, canGoBack, useBack } from '../components/BackBar';
import { DemoNote } from '../components/DemoNote';
import { TopBar } from '../components/TopBar';
import { PaintSheet, ParcelSheet } from './ParcelSheet';
import { ParcelDetail, type DetailStep } from './ParcelDetail';
import { SearchOverlay } from './SearchOverlay';
import type { FoundParcel } from '../components/ParcelInsights';
import { RadiusBar } from '../components/RadiusSearch';
import { circle, fmtDistance } from '../lib/explore';
import { AREA_KEY } from './MarketScreen';

// Vite ne prepoznaje automatski MapLibre worker, pa mu dajemo izravan URL.
maplibregl.setWorkerUrl(workerUrl);

type GeoJSONSource = maplibregl.GeoJSONSource;
const C = brand.colors;
const MIN_PARCEL_ZOOM = DEMO ? 13 : 14; // pregled ima čestice u GeoJSON-u, vidljive i iz daljega
// u pregledu karta kreće tako da se vide svi primjeri oglasa
const START = DEMO ? { lng: 16.3330, lat: 46.2962, zoom: 14.3 } : brand.defaultView;
/** Uzorak zemlje (loza, krošnje, brazde) vidi se tek kad su čestice dovoljno velike. */
const MARKS_ZOOM = 15;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const ROADS = ['PUT', 'ULICA', 'CESTA', 'NERAZVRSTANA CESTA', 'LOKALNA CESTA', 'ŽUPANIJSKA CESTA', 'DRŽAVNA CESTA', 'AUTOCESTA', 'TRG', 'ŽELJEZNIČKA PRUGA', 'PARKIRALIŠTE'];
const WATER = ['MORE', 'RIJEKA', 'KANAL', 'POTOK', 'JEZERO', 'BARA', 'RIBNJAK', 'RUKAVAC'];
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());

type Pt = [number, number];
/** Tuđi oglas za cijelu česticu. Dijelovi zgrade (stan, prostor, garaža) ne sprječavaju novi oglas. */
const taken = (p: Parcel) => (p.listings ?? (p.listing ? [p.listing] : [])).some((l) => !isUnit(l.land_type));
/** Stil je spreman kad postoji prvi sloj; isStyleLoaded() je false i dok se učitavaju izvori. */
const onStyle = (m: maplibregl.Map, fn: () => void) => { if (m.getLayer('bg')) fn(); else m.once('load', fn); };
/** Debljina zadana u metrima (svojstvo `m`): raste s kartom kao i čestica. */
const metres: any = ['interpolate', ['exponential', 2], ['zoom'], 14, ['*', ['get', 'm'], pxPerMetre(45.5, 14)], 21, ['*', ['get', 'm'], pxPerMetre(45.5, 21)]];
const ringOf = (pts: Pt[]): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[...pts, pts[0]]] });

export function MapScreen({ active }: { active: boolean }) {
  const t = useT();
  const nav = useNavigate();
  const goBack = useBack();
  const [params, setParams] = useSearchParams();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [kos, setKos] = useState<Ko[]>([]);
  const [center, setCenter] = useState<{ lng: number; lat: number; zoom: number }>({ ...START });
  const [live, setLive] = useState<LiveListing[]>([]);
  // karta pokazuje ili prodaju ili najam, da se cijene ne miješaju
  const [deal, setDeal] = useState<Deal>('prodaja');
  /** Što vlasnik nudi dok objavljuje s karte. */
  const [offer, setOffer] = useState<Deal>('prodaja');
  const [group, setGroup] = useState<LandType | null>(null); // odabrana pločica vrste zemlje
  const [sel, setSel] = useState<Parcel | null>(null);
  // odakle je kartica otvorena: "Natrag" vraća na isto mjesto, s istim filtrima i pogledom na kartu
  const [origin, setOrigin] = useState<'search' | 'circle' | 'page' | null>(null);
  const [circleList, setCircleList] = useState(false);
  const [sellFrom, setSellFrom] = useState<number | null>(null);
  const before = useRef<{ center: maplibregl.LngLat; zoom: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailStep | null>(null);
  const [paint, setPaint] = useState<LandType | null>(null);
  const [search, setSearch] = useState(false);
  const [searchTab, setSearchTab] = useState<'words' | 'filters' | 'shape' | 'place' | undefined>(undefined);
  const [found, setFound] = useState<FoundParcel[] | null>(null);
  const [drawForSearch, setDrawForSearch] = useState(false);
  const [gpsOn, setGpsOn] = useState(false);
  const cfg = useConfig();
  const { me } = useSession();
  /** Prodajem: vlasnik na karti traži svoju česticu (?prodajem=1). */
  const selling = active && params.has('prodajem');
  // 4. nacrtano područje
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
  // krug pretrage oko središta karte (polumjer u metrima; null = isključeno)
  const [radius, setRadius] = useState<number | null>(null);
  // karta potražnje: javne oznake kupnje i prodaje u ćelijama 500 m
  const [demandOn, setDemandOn] = useState(false);
  // faza 5: moja privatna karta (vidi samo kupac) i Slovenija (GURS, samo pregled)
  const [leadsOn, setLeadsOn] = useState(false);
  const [siOn, setSiOn] = useState(false);
  const [siSel, setSiSel] = useState<SiParcel | null>(null);
  const [siNote, setSiNote] = useState<string | null>(null);
  const layersRef = useRef({ leads: false, si: false });
  layersRef.current = { leads: leadsOn, si: siOn };

  const koHere = kos
    .filter((k) => center.lng >= k.west && center.lng <= k.east && center.lat >= k.south && center.lat <= k.north)
    .sort((a, b) => (a.east - a.west) * (a.north - a.south) - (b.east - b.west) * (b.north - b.south))[0];

  const types = GROUPS.find((g) => g.key === group)?.types;
  const inArea = useCallback((l: LiveListing) => !area || contains(ringOf(area), l.lng, l.lat), [area]);
  const isOn = useCallback((l: LiveListing) => l.deal === deal && (!types || types.includes(l.land_type)) && inArea(l), [types, inArea, deal]);
  const visible = useMemo(() => live.filter(isOn), [live, isOn]);

  /** Približi česticu tako da stane iznad donje kartice. */
  const focus = useCallback((p: Parcel) => {
    const m = map.current;
    if (!m) return;
    const [w, s, e, n] = bbox((p.listing?.geometry ?? p.geometry) as Poly);
    const h = m.getContainer().clientHeight;
    m.fitBounds([[w, s], [e, n]], { padding: { top: 50, bottom: Math.round(Math.min(h * 0.55, 380)), left: 50, right: 50 }, maxZoom: 18, duration: 520 });
  }, []);

  const select = useCallback(async (q: { id?: number; oglas?: string; lng?: number; lat?: number }, fly = false, from: typeof origin = null) => {
    setNotice(null); setOrigin(from); setSellFrom(null);
    const now = map.current;
    before.current = from && now ? { center: now.getCenter(), zoom: now.getZoom() } : null;
    const fromDevice = async () => {
      const p = q.lng !== undefined ? await offlineParcelAt(q.lng, q.lat!) : null;
      setSel(p);
      if (!p) setNotice(t('map.noParcel'));
    };
    if (offlineRef.current) { await fromDevice(); return; }
    try {
      const p = q.id ? await api<Parcel>(`/api/parcels/${q.id}${q.oglas ? `?oglas=${q.oglas}` : ''}`) : await api<Parcel>(`/api/parcels/at?lng=${q.lng}&lat=${q.lat}`);
      setSel(p);
      // oglas otvoren iz popisa ili poveznice: karta ispod pokazuje istu ponudu
      if ((from || q.oglas) && p.listing) setDeal(p.listing.deal);
      if (fly) focus(p);
    } catch (e) {
      if (!(e instanceof ApiError) && offlineList().length) { await fromDevice(); return; }
      setSel(null);
      setNotice(e instanceof ApiError && e.status === 404 ? t('map.noParcel') : t('common.error'));
    }
  }, [t, focus]);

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
        sources: { ...sources, sale: { type: 'geojson', data: EMPTY }, marks: { type: 'geojson', data: EMPTY }, sel: { type: 'geojson', data: EMPTY }, me: { type: 'geojson', data: EMPTY }, area: { type: 'geojson', data: EMPTY }, radius: { type: 'geojson', data: EMPTY }, demand: { type: 'geojson', data: EMPTY }, found: { type: 'geojson', data: EMPTY }, leads: { type: 'geojson', data: EMPTY }, si: { type: 'geojson', data: EMPTY }, offline: { type: 'geojson', data: EMPTY } },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': C.road } },
          ...(brand.basemap ? [{ id: 'base', type: 'raster' as const, source: 'base', paint: { 'raster-opacity': 0.5, 'raster-saturation': -0.6 } }] : []),
          {
            id: 'parcels-fill', type: 'fill', ...src('parcels'),
            paint: {
              'fill-color': ['match', ['get', 'use'], ROADS, C.path, WATER, C.sea, C.white],
              'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 15, 1],
            },
          } as any,
          {
            id: 'parcels-line', type: 'line', ...src('parcels'),
            paint: { 'line-color': C.hedge, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.5, 18, 1.8] },
          } as any,
          { id: 'demand-fill', type: 'fill', source: 'demand', paint: { 'fill-color': ['case', ['>', ['get', 'buy'], ['get', 'sell']], '#2f6fb3', ['>', ['get', 'sell'], ['get', 'buy']], '#d2552b', '#7a6aa8'], 'fill-opacity': ['min', 0.55, ['+', 0.18, ['*', 0.08, ['+', ['get', 'buy'], ['get', 'sell']]]]] } },
          { id: 'si-fill', type: 'fill', source: 'si', paint: { 'fill-color': C.white, 'fill-opacity': 0.85 } },
          { id: 'si-line', type: 'line', source: 'si', paint: { 'line-color': '#2f6fb3', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.5, 18, 1.6] } },
          { id: 'sale-fill', type: 'fill', source: 'sale', filter: ['!=', ['get', 'unit'], true], paint: { 'fill-color': ['get', 'color'] } },
          { id: 'sale-line', type: 'line', source: 'sale', filter: ['!=', ['get', 'unit'], true], paint: { 'line-color': ['get', 'line'], 'line-width': 1.4 } },
          { id: 'marks-line', type: 'line', source: 'marks', filter: ['==', ['geometry-type'], 'LineString'], minzoom: MARKS_ZOOM, paint: { 'line-color': ['get', 'color'], 'line-width': metres } },
          { id: 'marks-dot', type: 'circle', source: 'marks', filter: ['==', ['geometry-type'], 'Point'], minzoom: MARKS_ZOOM, paint: { 'circle-color': ['get', 'color'], 'circle-radius': metres } },
          { id: 'marks-tri', type: 'fill', source: 'marks', filter: ['==', ['geometry-type'], 'Polygon'], minzoom: MARKS_ZOOM, paint: { 'fill-color': ['get', 'color'] } },
          { id: 'buildings', type: 'fill', ...src('buildings'), minzoom: 15, paint: { 'fill-color': C.ink, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0.35, 17, 0.72] } } as any,
          // stan, prostor ili garaža: oboji se samo zgrada, iznad sivog tlocrta
          { id: 'unit-fill', type: 'fill', source: 'sale', filter: ['==', ['get', 'unit'], true], paint: { 'fill-color': ['get', 'color'] } },
          { id: 'unit-line', type: 'line', source: 'sale', filter: ['==', ['get', 'unit'], true], paint: { 'line-color': ['get', 'line'], 'line-width': 1.4 } },
          { id: 'sel-fill', type: 'fill', source: 'sel', filter: ['has', 'color'], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.92 } },
          { id: 'sel-line', type: 'line', source: 'sel', layout: { 'line-join': 'round' }, paint: { 'line-color': C.ink, 'line-width': 5 } },
          { id: 'offline-line', type: 'line', source: 'offline', layout: { visibility: 'none' }, paint: { 'line-color': C.ink, 'line-opacity': 0.35, 'line-width': 1 } },
          { id: 'area-fill', type: 'fill', source: 'area', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': C.ink, 'fill-opacity': 0.08 } },
          { id: 'area-line', type: 'line', source: 'area', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': C.ink, 'line-width': 3, 'line-dasharray': [2, 1.5] } },
          { id: 'area-pts', type: 'circle', source: 'area', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': C.white, 'circle-stroke-color': C.ink, 'circle-stroke-width': 3 } },
          { id: 'radius-fill', type: 'fill', source: 'radius', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': C.ink, 'fill-opacity': 0.06 } },
          { id: 'radius-line', type: 'line', source: 'radius', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': C.ink, 'line-width': 2.5 } },
          { id: 'radius-dot', type: 'circle', source: 'radius', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': C.ink, 'circle-stroke-color': C.white, 'circle-stroke-width': 2 } },
          { id: 'found-dot', type: 'circle', source: 'found', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 5, 17, 9], 'circle-color': '#ffd23f', 'circle-stroke-color': C.ink, 'circle-stroke-width': 2.5 } },
          { id: 'leads-line', type: 'line', source: 'leads', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': C.alert, 'line-width': 3, 'line-dasharray': [1.5, 1] } },
          { id: 'leads-dot', type: 'circle', source: 'leads', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 9, 'circle-color': C.alert, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
          { id: 'me-dot', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': C.ink, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
        ],
      },
    });
    } catch {
      // stariji uređaj bez WebGL-a: aplikacija radi dalje, karta pokazuje poruku
      setNotice(t('map.noWebgl'));
      return;
    }
    // izvor katastra uvijek piše na dnu karte; kontrola treba samo kad postoji dodatna podloga
    if (brand.basemap) m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    m.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: 'metric' }), 'bottom-left');
    m.on('moveend', () => {
      const c = m.getCenter();
      setCenter({ lng: c.lng, lat: c.lat, zoom: m.getZoom() });
    });
    m.on('click', (e: maplibregl.MapMouseEvent) => {
      if (drawingRef.current) { setPts((p) => [...p, [e.lngLat.lng, e.lngLat.lat]]); return; }
      if (layersRef.current.leads && m.queryRenderedFeatures(e.point, { layers: ['leads-dot'] }).length) { nav('/moja-karta'); return; }
      const si = layersRef.current.si ? m.queryRenderedFeatures(e.point, { layers: ['si-fill'] })[0] : undefined;
      if (si) { setSiSel(si.properties as SiParcel); return; }
      setSiSel(null);
      if (m.getZoom() < MIN_PARCEL_ZOOM) { m.easeTo({ center: e.lngLat, zoom: 16 }); return; }
      select({ lng: e.lngLat.lng, lat: e.lngLat.lat }, true);
    });
    map.current = m;
    api<Ko[]>('/api/ko').then(setKos).catch(() => {});
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (active) map.current?.resize(); }, [active]);

  // ---- zemljice na prodaju u vidljivom području ----
  const liveRun = useRef(0);
  const [liveDeal, setLiveDeal] = useState<Deal | null>(null);
  const reloadLive = useCallback(() => {
    const m = map.current;
    if (!m) return;
    const b = m.getBounds();
    const pad = DEMO ? 0.2 : 0.03; // pregled ima malo oglasa, pa ih karta uvijek zna sve
    const bbox = [b.getWest() - pad, b.getSouth() - pad, b.getEast() + pad, b.getNorth() + pad].map((n) => n.toFixed(5)).join(',');
    const me = ++liveRun.current;
    api<LiveListing[]>(`/api/listings/live?bbox=${bbox}&deal=${deal}`).then((x) => { if (me === liveRun.current) { setLive(x); setLiveDeal(deal); } }).catch(() => {});
  }, [deal]);
  useEffect(reloadLive, [center.lng, center.lat, center.zoom, reloadLive]);

  /** Dio karte koji ne prekrivaju traka s mjestom, alati i izvor podataka. */
  const clearArea = () => {
    const el = box.current!, h = el.clientHeight, w = el.clientWidth, top0 = el.getBoundingClientRect().top;
    const under = (sel: string) => { const x = el.parentElement!.querySelector(sel); return x ? x.getBoundingClientRect() : null; };
    const tools = under('.map-tools'), where = under('.where');
    const row = !!tools && tools.width > tools.height;
    const top = Math.min(((row ? tools!.bottom : where?.bottom) ?? top0) - top0 + 18, h - 90);
    return { top, bottom: Math.min(44, h - top - 40), left: 44, right: row ? 44 : 84, w, h };
  };
  /** Ako nijedan oglas izabrane ponude nije na vidljivom dijelu karte, pokaži one u blizini. U pregledu se prvi put uvijek pokažu svi primjeri. */
  const fittedFor = useRef<Deal | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!m || !active || liveDeal !== deal || fittedFor.current === deal) return;
    const first = fittedFor.current === null;
    fittedFor.current = deal;
    const on = live.filter(isOn);
    if (!on.length || sel || (first && !DEMO)) return;
    const pad = clearArea();
    const inView = on.some((l) => { const p = m.project([l.lng, l.lat]); return p.x > pad.left && p.x < pad.w - pad.right && p.y > pad.top && p.y < pad.h - pad.bottom; });
    if (!first && inView) return;
    const xs = on.map((l) => l.lng), ys = on.map((l) => l.lat), duration = first ? 0 : 500;
    const padding = { top: pad.top, bottom: pad.bottom, left: pad.left, right: pad.right };
    const all = m.cameraForBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding, maxZoom: 16 });
    if (all?.zoom != null && all.zoom > m.getMinZoom()) { m.easeTo({ ...all, duration }); return; }
    // niska karta (mali prozor, uvećan tekst): svi ne stanu, pa pokaži mjesto s najviše oglasa
    const zoom = m.getMinZoom() + 0.2, k = 2 ** (zoom - m.getZoom()), halfW = (pad.w - pad.left - pad.right) / 2, halfH = (pad.h - pad.top - pad.bottom) / 2;
    const at = on.map((l) => m.project([l.lng, l.lat]));
    const near = at.map((a) => at.filter((b) => Math.abs(a.x - b.x) * k <= halfW && Math.abs(a.y - b.y) * k <= halfH).length);
    const best = on[near.indexOf(Math.max(...near))];
    m.easeTo({ center: [best.lng, best.lat], zoom, offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration });
  }, [live, liveDeal, deal, isOn, sel, active]);

  // ---- zemljice na prodaju: ploha, uzorak i cijena upisana u česticu ----
  const showMarks = center.zoom >= MARKS_ZOOM - 1;
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const d = saleData(live, isOn, showMarks);
    onStyle(m, () => {
      (m.getSource('sale') as GeoJSONSource | undefined)?.setData(d.fields);
      (m.getSource('marks') as GeoJSONSource | undefined)?.setData(d.marks);
    });
    const made = d.tags.map((tag) => {
      const l = tag.listing, one = priceOf(tag.price, l, t), price = tag.count > 1 ? `${t('map.from', { price: one })} (${tag.count})` : one;
      const el = document.createElement('button');
      el.className = 'price-tag';
      el.textContent = price;
      el.style.setProperty('--c', brand.land[l.land_type].color);
      el.style.setProperty('--t', brand.land[l.land_type].text);
      el.setAttribute('aria-label', `${t(`land.${l.land_type}`)}, ${l.title}, ${price}`);
      el.addEventListener('click', (ev) => { ev.stopPropagation(); if (!drawingRef.current) select({ id: l.parcel_id, oglas: tag.count > 1 ? undefined : l.id }, true); });
      const mk = new maplibregl.Marker({ element: el, anchor: 'center', rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([tag.lng, tag.lat]);
      return { mk, el, tag };
    });
    // cijena stoji u smjeru čestice dok u nju stane, a iz daljine je mala vodoravna oznaka
    const fit = () => {
      const z = m.getZoom();
      for (const { mk, el, tag } of made) {
        const px = Math.min(34, tag.size * pxPerMetre(tag.lat, z));
        const fits = px >= 12;
        el.style.fontSize = `${fits ? px : 15}px`;
        el.classList.toggle('small', !fits);
        mk.setRotationAlignment(fits ? 'map' : 'viewport').setRotation(fits ? tag.angle : 0);
      }
    };
    fit();
    made.forEach(({ mk }) => mk.addTo(m));
    m.on('zoom', fit);
    return () => { m.off('zoom', fit); made.forEach(({ mk }) => mk.remove()); };
  }, [live, isOn, showMarks, select, t]);

  // ---- odabrana čestica: tintom obrubljena, a pri objavi odmah obojena ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const fs: GeoJSON.Feature[] = sel ? [{ type: 'Feature', geometry: sel.listing?.geometry ?? sel.geometry, properties: paint ? { color: brand.land[paint].color } : {} }] : [];
    onStyle(m, () => (m.getSource('sel') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: fs }));
  }, [sel, paint]);
  useEffect(() => { setPaint(null); }, [sel?.id, selling]);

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

  // ---- krug pretrage: središte karte i polumjer ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const c: [number, number] = [center.lng, center.lat];
    const fs: GeoJSON.Feature[] = radius ? [{ type: 'Feature', properties: {}, geometry: circle(c, radius) }, { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }] : [];
    onStyle(m, () => (m.getSource('radius') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: fs }));
  }, [radius, center.lng, center.lat]);
  // ---- karta potražnje (javne oznake, bez privatnih područja) ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!demandOn) { onStyle(m, () => (m.getSource('demand') as GeoJSONSource | undefined)?.setData(EMPTY)); return; }
    const b = m.getBounds();
    const bb = [b.getWest(), b.getSouth(), Math.min(b.getEast(), b.getWest() + 1.4), Math.min(b.getNorth(), b.getSouth() + 1.4)].map((n) => n.toFixed(5)).join(',');
    api<{ buy: number; sell: number; geometry: GeoJSON.Polygon }[]>(`/api/demand/cells?bbox=${bb}`).then((cells) => onStyle(m, () => (m.getSource('demand') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection', features: cells.map((c) => ({ type: 'Feature', geometry: c.geometry, properties: { buy: c.buy, sell: c.sell } })),
    }))).catch(() => {});
  }, [demandOn, center.lng, center.lat, center.zoom]);

  // ---- moja privatna karta: točke oglasa i čestice koje su prodavatelji označili ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!leadsOn || !me) { onStyle(m, () => (m.getSource('leads') as GeoJSONSource | undefined)?.setData(EMPTY)); return; }
    api<{ leads: Lead[] }>('/api/leads').then(({ leads }) => onStyle(m, () => (m.getSource('leads') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: leads.flatMap((l): GeoJSON.Feature[] => [
        ...(l.parcel_geom ? [{ type: 'Feature' as const, geometry: l.parcel_geom, properties: { id: l.id } }] : []),
        ...(l.entrance_lng != null ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [l.entrance_lng, l.entrance_lat!] }, properties: { id: l.id } }]
          : l.lng != null ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [l.lng, l.lat!] }, properties: { id: l.id } }] : []),
      ]),
    }))).catch(() => {});
  }, [leadsOn, me]);
  // ---- Slovenija: čestice GURS-a oko središta karte (±420 m) ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const clear = () => onStyle(m, () => (m.getSource('si') as GeoJSONSource | undefined)?.setData(EMPTY));
    if (!siOn) { clear(); setSiNote(null); setSiSel(null); return; }
    if (center.zoom < 15) { setSiNote(t('si.zoomIn')); return; }
    let stale = false;
    api<GeoJSON.FeatureCollection>(`/api/si/parcels?lng=${center.lng.toFixed(5)}&lat=${center.lat.toFixed(5)}`)
      .then((fc) => { if (stale) return; setSiNote(fc.features.length ? null : t('si.none')); onStyle(m, () => (m.getSource('si') as GeoJSONSource | undefined)?.setData(fc)); })
      .catch((e) => { if (!stale) setSiNote(e instanceof ApiError && e.status === 400 ? t('si.outside') : t('si.failed')); });
    return () => { stale = true; };
  }, [siOn, center.lng, center.lat, center.zoom, t]);

  /** Uključi krug i približi kartu tako da cijeli stane na ekran. */
  const toggleRadius = () => {
    if (radius) { setRadius(null); return; }
    const m = map.current, r = 500;
    setRadius(r); setPanel(null);
    if (m && m.getZoom() < 14.5) m.easeTo({ zoom: 14.5 });
  };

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
      if (map.current !== m) return;
      onStyle(m, () => {
        (m.getSource('offline') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
        m.setLayoutProperty('offline-line', 'visibility', offlineMode ? 'visible' : 'none');
      });
    })();
  }, [offlineMode, offline]);

  // ---- 9. građevinsko područje (WMS, samo ako je izvor podešen) ----
  useEffect(() => {
    const m = map.current;
    if (!m || !cfg.buildingZoneWms) return;
    const apply = () => {
      if (zoneOn && !m.getSource('zone')) {
        m.addSource('zone', { type: 'raster', tiles: [cfg.buildingZoneWms], tileSize: 256, attribution: t('layers.zoneSource') });
        m.addLayer({ id: 'zone', type: 'raster', source: 'zone', paint: { 'raster-opacity': 0.45 } }, 'sale-fill');
      } else if (!zoneOn && m.getSource('zone')) { m.removeLayer('zone'); m.removeSource('zone'); }
    };
    onStyle(m, apply);
  }, [zoneOn, cfg.buildingZoneWms, t]);

  // ---- odabir iz URL-a: ?cestica=ID, ?trazi=1 (tražilica iz zaglavlja), ?nova=1, uz ?prodajem=1 i ?vrsta=... ----
  useEffect(() => {
    if (!active || !map.current) return;
    const id = params.get('cestica'), oglas = params.get('oglas') ?? undefined, type = params.get('vrsta') as LandType | null;
    if (!id && !params.has('trazi') && !params.has('nova')) return;
    if (params.has('nova')) { setDetail(null); setSel(null); } // nova prodaja počinje bez ranije odabrane čestice
    if (params.has('ponuda')) setOffer(params.get('ponuda') === 'najam' ? 'najam' : 'prodaja');
    if (params.has('trazi')) setSearch(true);
    if (id) { setDetail(null); select({ id: Number(id), oglas }, true, canGoBack() && !type ? 'page' : null).then(() => { if (type && ALL_TYPES.includes(type)) setPaint(type); }); }
    const rest = new URLSearchParams(params);
    ['cestica', 'oglas', 'trazi', 'vrsta', 'nova', 'ponuda'].forEach((k) => rest.delete(k));
    setParams(rest, { replace: true });
  }, [active, params, setParams, select]);
  // tuđi oglas nije moja čestica: vrati se na običnu karticu
  useEffect(() => { if (selling && sel && taken(sel) && !params.has('nova')) setParams({}, { replace: true }); }, [selling, sel, params, setParams]);
  const pickLand = (type: LandType | null) => {
    if (type && !me) { nav(`/profil?next=${encodeURIComponent(`/?prodajem=1&cestica=${sel!.id}&vrsta=${type}&ponuda=${offer}`)}`); return; }
    setPaint(type);
  };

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

  /** S kartice natrag na mjesto s kojeg je otvorena. */
  const backFrom = () => {
    if (origin === 'page') { setOrigin(null); goBack(); return; }
    if (before.current) map.current?.jumpTo(before.current);
    setSel(null);
    if (origin === 'search') { setSearchTab(undefined); setSearch(true); }
    if (origin === 'circle') setCircleList(true);
    setOrigin(null);
  };
  const back = origin ? { onClick: backFrom, label: origin === 'search' ? t('back.results') : origin === 'circle' ? t('back.circle') : undefined } : undefined;

  const startDraw = () => { setSel(null); setPts([]); setDrawing(true); setPanel(null); };
  const finishDraw = () => {
    if (pts.length >= 3) setArea(pts);
    setDrawing(false); setPts([]);
    // crtanje pokrenuto iz pretrage: vrati se u filtre s nacrtanim područjem
    if (drawForSearch) { setDrawForSearch(false); if (pts.length >= 3) { keep('filters.scope', 'area'); setSearchTab('filters'); setSearch(true); } }
  };
  const cancelDraw = () => { setDrawing(false); setPts([]); if (drawForSearch) { setDrawForSearch(false); setSearch(true); } };
  /** Rezultati pretrage na karti: žute točke i okvir oko svih. */
  const showFound = (items: FoundParcel[]) => {
    setSearch(false); setFound(items); setSel(null);
    const m = map.current;
    if (!m || !items.length) return;
    onStyle(m, () => (m.getSource('found') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: items.map((x) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [x.lng, x.lat] }, properties: { id: x.id } })) }));
    const xs = items.map((x) => x.lng), ys = items.map((x) => x.lat);
    m.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 150, bottom: 120, left: 40, right: 70 }, maxZoom: 17, duration: 500 });
  };
  const clearFound = () => { setFound(null); const m = map.current; if (m) onStyle(m, () => (m.getSource('found') as GeoJSONSource | undefined)?.setData(EMPTY)); };
  const viewBox = (): [number, number, number, number] | undefined => { const b = map.current?.getBounds(); return b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : undefined; };
  const koForOffline = sel ? kos.find((k) => k.id === sel.ko_id) : koHere;
  const dataDate = kos.map((k) => k.data_updated).filter(Boolean).sort().pop();
  const place = koHere && center.zoom >= 15 ? titleCase(koHere.name) : t('map.region');
  const onMap = live.filter((l) => l.deal === deal && inArea(l));
  // pločica se zove kako je zemljama ovdje ime: na moru maslinik, u unutrašnjosti voćnjak
  const groupName = (key: LandType) => {
    if (REALTY_GROUPS.some((g) => g.key === key)) return t(`group.${key}` as MessageKey);
    const here = onMap.filter((l) => LAND_GROUPS.find((g) => g.key === key)!.types.includes(l.land_type));
    return t(`land.${here.length && here.every((l) => l.land_type === 'vocnjak') ? 'vocnjak' : key}`);
  };
  /** Uključeni filtri karte: svaki se poništava svojim ×, a svi zajedno jednim gumbom. */
  const filters = [
    group && { key: 'group', label: groupName(group), clear: () => setGroup(null) },
    area && { key: 'area', label: t('filters.drawn'), clear: () => setArea(null) },
    radius && { key: 'circle', label: t('filters.circle', { r: fmtDistance(radius) }), clear: () => setRadius(null) },
  ].filter((f) => !!f);
  const clearAll = () => { filters.forEach((f) => f.clear()); if (found) clearFound(); };
  const countText = (n: number) => deal === 'najam' ? t('map.rentCount', { n }) : t(plural(n, 'map.count.one', 'map.count.few', 'map.count.many'), { n });

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
      <TopBar onMap />
      <div className="map-wrap" style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <div ref={box} className="map" role="application" aria-label={t('map.label')} />

        {!sel && (
          <div className={'where' + (selling ? '' : ' browse')}>
            {selling ? <><BackButton onClick={goBack} /><h1>{t('map.pickMine')}</h1></> : <><h1>{place}</h1><DealToggle mode="search" value={deal} onChange={setDeal} /></>}
            {!selling && <button className="map-search" onClick={() => { setSearchTab(undefined); setSearch(true); }}>
              <i><Icon name="search" size={22} /></i><span>{t('search.bar')}</span><small>{t('search.barFilters')}</small>
            </button>}
            <p role="status">{notice ?? (center.zoom < MIN_PARCEL_ZOOM ? t('map.zoomIn') : selling ? t('map.pickMineText') : group ? `${countText(visible.length)}, ${groupName(group).toLowerCase()}` : countText(onMap.length))}</p>
          </div>
        )}
        {!sel && (
          <div className="map-tools">
            <button className="sq white" aria-label={t('map.myLocation')} title={t('map.myLocation')} aria-pressed={gpsOn} onClick={locate}><Icon name="gps" /></button>
            {!selling && <button className="sq white" aria-label={t('radius.title')} title={t('radius.title')} aria-pressed={!!radius} onClick={toggleRadius}><Icon name="radius" /></button>}
            {!selling && <button className="sq white" aria-label={t('map.draw')} title={t('map.draw')} aria-pressed={drawing || !!area} onClick={startDraw}><Icon name="area" /></button>}
            <button className="sq white" aria-label={t('map.layers')} title={t('map.layers')} aria-pressed={panel === 'layers'} onClick={() => setPanel('layers')}><Icon name="layers" /></button>
          </div>
        )}
        {found && !sel && !drawing && (
          <div className="found-bar" role="status">
            <span><b>{t('filters.foundOnMap', { n: found.length })}</b></span>
            <button className="btn alt" onClick={() => { setSearchTab('filters'); setSearch(true); }}>{t('filters.back')}</button>
            <button className="ib" aria-label={t('filters.clear')} onClick={clearFound}><Icon name="close" /></button>
          </div>
        )}
        {offlineMode && <div className="offline-badge" role="status"><Icon name="offline" size={16} />{t('layers.offlineOn')}</div>}
        {siOn && (siSel || siNote) && !sel && (
          <div className="zone-note si-note" role="status">
            {siSel ? <><b>{t('si.parcel', { broj: siSel.broj })}</b> {t('si.ko', { name: titleCase(siSel.ko_name), id: siSel.ko_id })}{siSel.area_m2 ? `, ${Math.round(siSel.area_m2).toLocaleString(locale())} m²` : ''}. {t('si.viewOnly')}</> : siNote}
          </div>
        )}
        {zoneOn && <div className="zone-note" role="note"><b>{t('layers.zone')}.</b> {t('layers.zoneText')} {t('layers.zoneSource')}</div>}

        {drawing && (
          <div className="draw-bar" role="toolbar" aria-label={t('map.draw')}>
            <span>{t('map.drawHint')} <b>{pts.length}</b></span>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn alt" onClick={cancelDraw}>{t('map.drawCancel')}</button>
              <button className="btn alt" disabled={!pts.length} onClick={() => setPts((p) => p.slice(0, -1))}>{t('map.drawUndo')}</button>
              <button className="btn" disabled={pts.length < 3} onClick={finishDraw}>{t('map.drawDone')}</button>
            </div>
          </div>
        )}

        {!sel && !drawing && !selling && radius && (
          <RadiusBar center={center} radius={radius} deal={deal} startOpen={circleList} onRadius={setRadius} onClose={() => setRadius(null)}
            onPick={(id, oglas) => { setCircleList(false); select({ id, oglas }, true, 'circle'); }} />
        )}
        {!sel && !drawing && !(radius && !selling) && (
          <div className="map-foot">
            {selling ? (
              <Link className="btn btn-block" to={`/prodajem/novi?ponuda=${offer}`}>{t('map.pickByNumber')}</Link>
            ) : (area || group) && !found && (
              <div className="row pair">
                <button className="btn" onClick={() => (me ? setPanel('save') : nav('/profil?next=/'))}><Icon name="bell" size={20} />{t('map.saveSearch')}</button>
              </div>
            )}
            {!selling && area && !found && deal === 'prodaja' && (
              <button className="btn alt" onClick={() => { try { sessionStorage.setItem(AREA_KEY, JSON.stringify(area)); } catch { /* */ } nav(me ? '/trziste?novi=1' : `/profil?next=${encodeURIComponent('/trziste?novi=1')}`); }}>
                <Icon name="hand" size={20} />{t('market.requestHere')}
              </button>
            )}
            <small className="map-source">{t('map.attribution')}{dataDate ? ` (${t('map.dataDate', { date: fmtDate(dataDate) })})` : ''}</small>
          </div>
        )}

        {sel && (selling && !taken(sel) && !sel.offline ? (
          <PaintSheet key={sel.id} parcel={sel} type={paint} deal={offer} onDeal={setOffer} onPaint={pickLand}
            back={{ onClick: () => (sellFrom === sel.id ? setParams({}, { replace: true }) : setSel(null)) }} onClose={() => setSel(null)} />
        ) : (
          <ParcelSheet
            key={sel.id}
            parcel={sel}
            back={back}
            onClose={() => setSel(null)}
            onOpen={setDetail}
            onSell={() => { setSellFrom(sel.id); setParams({ prodajem: '1' }); }}
            onChange={setSel}
          />
        ))}
      </div>

      {!sel && !selling && !drawing && filters.length > 0 && (
        <div className={'active-filters' + (filters.length === 1 && group ? ' only-group' : '')} role="group" aria-label={t('filters.active')}>
          {filters.map((f) => <button key={f.key} className="fchip" style={f.key === 'group' ? landStyle(GROUPS.find((g) => g.key === group)?.types[0]) : undefined} aria-label={t('filters.remove', { what: f.label })} onClick={f.clear}>{f.label}<Icon name="close" size={16} /></button>)}
          <button className="fclear" onClick={clearAll}>{t('filters.clearAll')}</button>
        </div>
      )}
      {!sel && !selling && !drawing && ([LAND_GROUPS, REALTY_GROUPS].map((row, i) => (
        <div key={i} className="land-bar" role="group" aria-label={t(i ? 'land.group.realty' : 'land.group.land')}>
          {row.map((g) => {
            const here = onMap.filter((l) => g.types.includes(l.land_type));
            const label = groupName(g.key);
            return (
              <button key={g.key} className={group && group !== g.key ? 'off' : undefined} aria-pressed={group === g.key} style={{ ...landStyle(g.key), flexGrow: label.length + 3 }} onClick={() => setGroup(group === g.key ? null : g.key)}>
                <span>{label}{group === g.key && <Icon name="close" size={15} />}</span><small>{here.length}</small>
              </button>
            );
          })}
        </div>
      )))}

      {panel === 'save' && (
        <SaveSearch deal={deal} area={area} land={group} landName={group && groupName(group)} max={visible.length} onClose={() => setPanel(null)} />
      )}
      {panel === 'layers' && (
        <section className="overlay sheet-panel" role="dialog" aria-label={t('layers.title')}>
          <div className="row between"><h1>{t('layers.title')}</h1>
            <button className="ib" aria-label={t('parcel.close')} onClick={() => setPanel(null)}><Icon name="close" /></button></div>
          <div className="card">
            <b><Icon name="download" size={18} /> {t('layers.offline')}</b>
            <span className="hint">{t('layers.offlineText')}</span>
            {offline.map((k) => (
              <div key={k.id} className="row between" style={{ gap: 8 }}>
                <span style={{ fontSize: 14 }}>✓ {t('layers.offlineSaved', { name: titleCase(k.name), n: k.count.toLocaleString(locale()), date: fmtDate(k.saved_at) })}</span>
                <button className="btn alt" onClick={async () => { await removeOffline(k.id); setOffline(offlineList()); if (!offlineList().length) setOfflineSim(false); }}>{t('layers.offlineRemove')}</button>
              </div>
            ))}
            {koForOffline && !offline.some((k) => k.id === koForOffline.id) ? (
              <button className="btn btn-block" onClick={async () => {
                try { await saveOffline(koForOffline); setOffline(offlineList()); } catch { toast(t('common.error')); }
              }}>{t('layers.offlineSave', { name: titleCase(koForOffline.name), n: koForOffline.parcels.toLocaleString(locale()) })}</button>
            ) : !koForOffline && <span className="hint">{t('layers.offlineNone')}</span>}
            {DEMO && offline.length > 0 && (
              <label className="row" style={{ gap: 8, fontSize: 14 }}>
                <input type="checkbox" checked={offlineSim} onChange={(e) => { setOfflineSim(e.target.checked); setSel(null); }} /> {t('layers.offlineTry')}
              </label>
            )}
          </div>
          <div className="card">
            <b><Icon name="user" size={18} /> {t('layers.demand')}</b>
            <label className="row" style={{ gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={demandOn} onChange={(e) => setDemandOn(e.target.checked)} /> {t('layers.demandText')}
            </label>
            {demandOn && <span className="hint"><span style={{ color: '#2f6fb3' }}>■</span> {t('layers.demandBuy')} <span style={{ color: '#d2552b' }}>■</span> {t('layers.demandSell')}</span>}
          </div>
          <div className="card">
            <b><Icon name="bookmark" size={18} /> {t('leads.layer')}</b>
            {me ? (
              <label className="row" style={{ gap: 8, fontSize: 14 }}>
                <input type="checkbox" checked={leadsOn} onChange={(e) => setLeadsOn(e.target.checked)} /> {t('leads.layerText')}
              </label>
            ) : <span className="hint">{t('leads.layerLogin')}</span>}
            <Link className="hint" to="/moja-karta">{t('leads.open')} →</Link>
          </div>
          <div className="card">
            <b><Icon name="map" size={18} /> {t('si.layer')}</b>
            <label className="row" style={{ gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={siOn} onChange={(e) => setSiOn(e.target.checked)} /> {t('si.layerText')}
            </label>
            <span className="hint">{t('si.source')}</span>
            <DemoNote k="demo.no.si" />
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
      {detail && sel?.listing && <ParcelDetail parcel={sel} start={detail} onClose={() => setDetail(null)} />}
      {search && <SearchOverlay kos={kos} near={map.current ? map.current.getCenter().toArray() as [number, number] : undefined}
        view={viewBox()} area={area} deal={deal} onDeal={setDeal} start={searchTab} onShow={showFound}
        onDraw={() => { setSearch(false); setDrawForSearch(true); startDraw(); }}
        onRadius={() => { setSearch(false); if (!radius) toggleRadius(); }}
        onClearArea={() => setArea(null)} onClose={() => setSearch(false)} onPick={(id, oglas) => { setSearch(false); select({ id, oglas }, true, 'search'); }}
        onPlace={(lng, lat) => { setSearch(false); map.current?.flyTo({ center: [lng, lat], zoom: 18, duration: 600 }); select({ lng, lat }, false, 'search'); }} />}
    </div>
  );
}

/** 4. Spremi pretragu: područje + vrsta + najviša cijena → obavijest kad se pojavi novi oglas. */
function SaveSearch({ deal, area, land, landName, max, onClose }: { deal: Deal; area: Pt[] | null; land: LandType | null; landName: string | null; max: number; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cond = [deal === 'najam' && t('deal.search.najam'), area && t('map.area'), landName].filter(Boolean).join(', ');
  const save = async () => {
    setBusy(true); setError(null);
    try {
      await api('/api/searches', { body: {
        name: name.trim() || cond, deal, area: area ?? undefined, landType: land ?? undefined,
        maxPrice: price ? Number(price) : undefined,
      } });
      toast(t('search.saved'));
      onClose();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <section className="overlay sheet-panel" role="dialog" aria-label={t('search.saveTitle')}>
      <div className="row between"><h1>{t('search.saveTitle')}</h1>
        <button className="ib" aria-label={t('parcel.close')} onClick={onClose}><Icon name="close" /></button></div>
      <span className="hint">{t('search.saveText')}</span>
      <div className="card"><span className="label">{t('search.summary')}</span><b>{cond}</b><span className="hint">{t('search.matches', { n: max })}</span></div>
      <div className="field"><label htmlFor="sn">{t('search.name')}</label><input id="sn" value={name} placeholder={t('search.namePh')} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
      <div className="field"><label htmlFor="sp">{t('search.maxPrice')}</label><input id="sp" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} /></div>
      {error && <div className="error">{error}</div>}
      <button className="btn btn-block" disabled={busy} onClick={save}><Icon name="bell" size={18} /> {t('search.saveTitle')}</button>
    </section>
  );
}

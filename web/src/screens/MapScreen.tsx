import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
type GeoJSONSource = maplibregl.GeoJSONSource;
type MLMap = maplibregl.Map;
import { brand } from '../brand';
import { fmtDate, fmtShortEur, useT } from '../i18n';
import { api, ApiError, type Ko, type LiveListing, type Parcel } from '../lib/api';
import { Icon } from '../components/Icon';
import { TopBar } from '../components/TopBar';
import { ParcelSheet } from './ParcelSheet';
import { InquiryOverlay } from './InquiryOverlay';
import { SearchOverlay } from './SearchOverlay';

// Vite ne prepoznaje automatski MapLibre worker, pa mu dajemo izravan URL.
maplibregl.setWorkerUrl(workerUrl);

const C = brand.colors;
const MIN_PARCEL_ZOOM = 14;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

type Filter = 'all' | 'kuca' | 'zemljiste';

export function MapScreen({ active }: { active: boolean }) {
  const t = useT();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const [kos, setKos] = useState<Ko[]>([]);
  const [center, setCenter] = useState<{ lng: number; lat: number; zoom: number }>({ lng: brand.defaultView.lng, lat: brand.defaultView.lat, zoom: brand.defaultView.zoom });
  const [live, setLive] = useState<LiveListing[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<Parcel | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [compose, setCompose] = useState(false);
  const [search, setSearch] = useState(false);
  const [gpsOn, setGpsOn] = useState(false);

  const koHere = kos
    .filter((k) => center.lng >= k.west && center.lng <= k.east && center.lat >= k.south && center.lat <= k.north)
    .sort((a, b) => (a.east - a.west) * (a.north - a.south) - (b.east - b.west) * (b.north - b.south))[0];

  const select = useCallback(async (q: { id?: number; lng?: number; lat?: number }, fly = false) => {
    setNotice(null);
    try {
      const p = q.id ? await api<Parcel>(`/api/parcels/${q.id}`) : await api<Parcel>(`/api/parcels/at?lng=${q.lng}&lat=${q.lat}`);
      setSel(p);
      (map.current?.getSource('selected') as GeoJSONSource | undefined)?.setData({ type: 'Feature', properties: {}, geometry: p.geometry });
      if (fly && map.current) {
        const h = map.current.getContainer().clientHeight;
        map.current.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.current.getZoom(), 17), padding: { top: 60, bottom: Math.round(h * 0.55), left: 0, right: 0 } });
      }
    } catch (e) {
      setSel(null);
      (map.current?.getSource('selected') as GeoJSONSource | undefined)?.setData(EMPTY);
      setNotice(e instanceof ApiError && e.status === 404 ? t('map.noParcel') : t('common.error'));
    }
  }, [t]);

  const clearSel = () => {
    setSel(null);
    (map.current?.getSource('selected') as GeoJSONSource | undefined)?.setData(EMPTY);
  };

  // ---- inicijalizacija karte ----
  useEffect(() => {
    if (!box.current || map.current) return;
    const m = new maplibregl.Map({
      container: box.current,
      center: [brand.defaultView.lng, brand.defaultView.lat],
      zoom: brand.defaultView.zoom,
      maxZoom: 20,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          base: { type: 'raster', tiles: [...brand.basemap.tiles], tileSize: 256, maxzoom: 19, attribution: brand.basemap.attribution },
          katastar: {
            type: 'vector', tiles: [`${location.origin}/tiles/{z}/{x}/{y}.pbf`], minzoom: MIN_PARCEL_ZOOM, maxzoom: 18,
            attribution: t('map.attribution'),
          },
          selected: { type: 'geojson', data: EMPTY },
          me: { type: 'geojson', data: EMPTY },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': C.ground } },
          { id: 'base', type: 'raster', source: 'base', paint: { 'raster-saturation': -0.85, 'raster-contrast': -0.1, 'raster-brightness-min': 0.15, 'raster-opacity': 0.75 } },
          { id: 'buildings', type: 'fill', source: 'katastar', 'source-layer': 'buildings', paint: { 'fill-color': C.ink, 'fill-opacity': 0.28 } },
          {
            id: 'parcels-fill', type: 'fill', source: 'katastar', 'source-layer': 'parcels',
            paint: { 'fill-color': C.lime, 'fill-opacity': ['case', ['get', 'for_sale'], 0.55, 0] },
          },
          {
            id: 'parcels-line', type: 'line', source: 'katastar', 'source-layer': 'parcels',
            paint: {
              'line-color': C.ink,
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.25, 17, 0.6],
              'line-width': ['interpolate', ['linear'], ['zoom'], 14, ['case', ['get', 'for_sale'], 1.4, 0.5], 18, ['case', ['get', 'for_sale'], 2.2, 1.2]],
            },
          },
          { id: 'selected-fill', type: 'fill', source: 'selected', paint: { 'fill-color': C.lime, 'fill-opacity': 0.35 } },
          { id: 'selected-line', type: 'line', source: 'selected', paint: { 'line-color': C.ink, 'line-width': 3 } },
          { id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 22, 'circle-color': C.gps, 'circle-opacity': 0.16 } },
          { id: 'me-dot', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': C.gps, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
        ],
      },
    });
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    m.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: 'metric' }), 'bottom-left');
    m.on('moveend', () => {
      const c = m.getCenter();
      setCenter({ lng: c.lng, lat: c.lat, zoom: m.getZoom() });
    });
    m.on('click', (e: maplibregl.MapMouseEvent) => {
      if (m.getZoom() < MIN_PARCEL_ZOOM) { m.easeTo({ center: e.lngLat, zoom: 16 }); return; }
      select({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });
    m.on('mouseenter', 'parcels-fill', () => (m.getCanvas().style.cursor = 'pointer'));
    map.current = m;
    api<Ko[]>('/api/ko').then(setKos).catch(() => {});
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (active) map.current?.resize(); }, [active]);

  // ---- javni oglasi u vidljivom području (oznake s cijenom) ----
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const b = m.getBounds();
    const pad = 0.02;
    const bbox = [b.getWest() - pad, b.getSouth() - pad, b.getEast() + pad, b.getNorth() + pad].map((n) => n.toFixed(5)).join(',');
    api<LiveListing[]>(`/api/listings/live?bbox=${bbox}`).then(setLive).catch(() => {});
  }, [center.lng, center.lat, center.zoom]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach((mk) => mk.remove());
    markers.current = live
      .filter((l) => filter === 'all' || l.kind === filter)
      .map((l) => {
        const el = document.createElement('button');
        el.className = 'price-pin' + (sel?.listing?.id === l.id ? ' sel' : '');
        el.textContent = fmtShortEur(l.price_eur);
        el.setAttribute('aria-label', `${l.title}, ${l.price_eur} €`);
        el.addEventListener('click', (ev) => { ev.stopPropagation(); select({ id: l.parcel_id }, true); });
        return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([l.lng, l.lat]).addTo(m);
      });
  }, [live, filter, sel, select]);

  // ---- odabir čestice iz URL-a (?cestica=ID), npr. iz Spremljenog ili oglasa ----
  useEffect(() => {
    const id = params.get('cestica');
    if (!id || !map.current) return;
    select({ id: Number(id) }, true);
    params.delete('cestica');
    setParams(params, { replace: true });
  }, [params, setParams, select]);

  // ---- GPS ----
  const watchId = useRef<number | null>(null);
  const locate = useCallback((recenter = true) => {
    if (!navigator.geolocation) { setNotice(t('map.gpsDenied')); return; }
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    let first = true;
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { longitude: lng, latitude: lat } = pos.coords;
        setGpsOn(true);
        (map.current?.getSource('me') as GeoJSONSource | undefined)?.setData({ type: 'Point', coordinates: [lng, lat] });
        if (first && recenter) {
          first = false;
          const inside = kos.length === 0 || kos.some((k) => lng >= k.west && lng <= k.east && lat >= k.south && lat <= k.north);
          if (inside) map.current?.flyTo({ center: [lng, lat], zoom: 17 });
          else setNotice(t('map.outside'));
        }
      },
      () => { setGpsOn(false); if (recenter) setNotice(t('map.gpsDenied')); },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
  }, [kos, t]);

  // pri prvom otvaranju pokušaj centrirati na korisnika (bez upozorenja ako odbije)
  const triedGps = useRef(false);
  useEffect(() => {
    if (triedGps.current || !kos.length) return;
    triedGps.current = true;
    navigator.permissions?.query({ name: 'geolocation' as PermissionName })
      .then((p) => { if (p.state === 'granted') locate(true); })
      .catch(() => {});
  }, [kos, locate]);

  const forSaleCount = live.length;
  const dataDate = (koHere ?? kos[0])?.data_updated;

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
      <TopBar
        sub={`${sel ? 'K.O. ' + sel.ko_name : koHere ? 'K.O. ' + koHere.name : 'VARAŽDINSKA ŽUPANIJA'} · ${center.lat.toFixed(4)}° N ${center.lng.toFixed(4)}° E`}
        right={<span className="mono" style={{ fontSize: 11, color: gpsOn ? C.lime : C.muted, border: `1px solid ${gpsOn ? C.lime : C.muted}`, padding: '3px 6px', whiteSpace: 'nowrap' }}>GPS {gpsOn ? '●' : '○'}</span>}
      />
      <div style={{ position: 'relative', flex: 1 }}>
        <div ref={box} className="map" role="application" aria-label="Katastarska karta" />

        <div className="map-chips">
          <button className={'chip' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>{t('map.forSale')} · {forSaleCount}</button>
          <button className={'chip' + (filter === 'kuca' ? ' on' : '')} onClick={() => setFilter(filter === 'kuca' ? 'all' : 'kuca')}>{t('map.houses')}</button>
          <button className={'chip' + (filter === 'zemljiste' ? ' on' : '')} onClick={() => setFilter(filter === 'zemljiste' ? 'all' : 'zemljiste')}>{t('map.land')}</button>
        </div>
        <div className="map-tools">
          <button className="icon-btn" aria-label={t('map.myLocation')} onClick={() => locate(true)}><Icon name="gps" stroke={C.lime} /></button>
          <button className="icon-btn" aria-label={t('map.search')} onClick={() => setSearch(true)}><Icon name="search" /></button>
        </div>

        {!sel && (
          <div className="map-hint" role="status">
            <span className="sw" />
            <span>
              {notice ?? (center.zoom < MIN_PARCEL_ZOOM ? t('map.zoomIn') : t('map.hint'))}
              <br />
              <span className="mono" style={{ fontSize: 10, fontWeight: 400, color: C.mutedDark }}>
                {t('map.attribution')}{dataDate ? ` (${t('map.dataDate', { date: fmtDate(dataDate) })})` : ''}
              </span>
            </span>
          </div>
        )}

        {sel && !compose && (
          <ParcelSheet
            parcel={sel}
            onClose={clearSel}
            onInquiry={() => setCompose(true)}
            onSell={() => nav(`/prodajem/novi?cestica=${sel.id}`)}
          />
        )}
      </div>

      {compose && sel?.listing && (
        <InquiryOverlay parcel={sel} onClose={() => setCompose(false)} />
      )}
      {search && (
        <SearchOverlay kos={kos} onClose={() => setSearch(false)} onPick={(id) => { setSearch(false); select({ id }, true); }} />
      )}
    </div>
  );
}

import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import { brand } from '../brand';
import { DEMO } from '../lib/api';

const C = brand.colors;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
/** Otvoreni visinski podaci (Mapzen Terrain Tiles na AWS-u, Terrarium kodiranje). */
export const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
// visina zgrade po načinu uporabe iz katastra (procjena, katastar ne bilježi katove)
const HEIGHT: any = ['match', ['coalesce', ['get', 'use'], ''], 'KUĆA', 7, 'STAMBENA ZGRADA', 12, 'GOSPODARSKA ZGRADA', 5, 'GARAŽA', 3, 'ŠUPA', 3, 'STAJA', 5, 6];

export interface MiniMapProps {
  center: [number, number];
  zoom?: number;
  /** obris koji se ističe (odabrana čestica) */
  highlight?: GeoJSON.Geometry | null;
  /** točke (npr. ulaz) */
  points?: [number, number][];
  /** crte (npr. mjerenje od ceste do kuta čestice) */
  lines?: [number, number][][];
  /** 3D: teren iz visinskih podataka, zgrade kao tijela, nagnut pogled */
  threeD?: boolean;
  onClick?: (lngLat: [number, number]) => void;
  label: string;
  className?: string;
}

/** Mala katastarska karta za ploče (odgovor prodavatelja, 3D pogled). */
export function MiniMap({ center, zoom = 17, highlight, points, lines, threeD, onClick, label, className }: MiniMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    if (!box.current) return;
    const base = DEMO ? import.meta.env.BASE_URL : '/';
    const src = (layer: 'parcels' | 'buildings') => (DEMO ? { source: layer } : { source: 'katastar', 'source-layer': layer });
    const sources: Record<string, maplibregl.SourceSpecification> = DEMO
      ? { parcels: { type: 'geojson', data: `${base}demo/cestice.json` }, buildings: { type: 'geojson', data: `${base}demo/zgrade.json` } }
      : { katastar: { type: 'vector', tiles: [`${location.origin}/tiles/{z}/{x}/{y}.pbf`], minzoom: 14, maxzoom: 18 } };
    // pregled ne smije dohvaćati podatke s drugih poslužitelja: ondje 3D bez terena
    const relief = threeD && !DEMO;
    if (relief) {
      sources.dem = { type: 'raster-dem', tiles: [TERRARIUM], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Mapzen Terrain Tiles (EU-DEM, SRTM)' };
      sources.shade = { type: 'raster-dem', tiles: [TERRARIUM], encoding: 'terrarium', tileSize: 256, maxzoom: 14 };
    }
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: box.current,
        center, zoom, pitch: threeD ? 62 : 0, bearing: threeD ? -20 : 0, maxPitch: 80,
        attributionControl: false,
        style: {
          version: 8,
          sources: { ...sources, hl: { type: 'geojson', data: EMPTY }, pts: { type: 'geojson', data: EMPTY }, lns: { type: 'geojson', data: EMPTY } },
          layers: [
            { id: 'bg', type: 'background', paint: { 'background-color': C.road } },
            { id: 'parcels-fill', type: 'fill', ...src('parcels'), paint: { 'fill-color': C.white } } as any,
            ...(relief ? [{ id: 'shade', type: 'hillshade' as const, source: 'shade', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': C.ink } }] : []),
            { id: 'parcels-line', type: 'line', ...src('parcels'), paint: { 'line-color': C.hedge, 'line-width': 1 } } as any,
            { id: 'hl-fill', type: 'fill', source: 'hl', paint: { 'fill-color': C.ink, 'fill-opacity': 0.12 } },
            { id: 'hl-line', type: 'line', source: 'hl', layout: { 'line-join': 'round' }, paint: { 'line-color': C.ink, 'line-width': 4 } },
            threeD
              ? { id: 'buildings', type: 'fill-extrusion', ...src('buildings'), paint: { 'fill-extrusion-color': ['match', ['coalesce', ['get', 'use'], ''], 'GOSPODARSKA ZGRADA', '#a08a6a', 'KUĆA', '#c9b8a0', '#b8aea0'], 'fill-extrusion-height': HEIGHT, 'fill-extrusion-opacity': 0.92 } } as any
              : { id: 'buildings', type: 'fill', ...src('buildings'), paint: { 'fill-color': C.ink, 'fill-opacity': 0.6 } } as any,
            { id: 'lns-shade', type: 'line', source: 'lns', paint: { 'line-color': C.ink, 'line-width': 5, 'line-opacity': 0.5 } },
            { id: 'lns', type: 'line', source: 'lns', paint: { 'line-color': '#fff', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } },
            { id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-radius': 8, 'circle-color': C.alert, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
          ],
        },
      });
    } catch {
      box.current.textContent = 'WebGL nije dostupan';
      return;
    }
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: !!threeD }), 'top-right');
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    if (relief) m.on('load', () => m.setTerrain({ source: 'dem', exaggeration: 1.6 }));
    m.on('click', (e) => click.current?.([e.lngLat.lng, e.lngLat.lat]));
    map.current = m;
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threeD]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const set = () => {
      (m.getSource('hl') as maplibregl.GeoJSONSource | undefined)?.setData(highlight ? { type: 'Feature', geometry: highlight, properties: {} } : EMPTY);
      (m.getSource('pts') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: (points ?? []).map((c) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: {} })) });
      (m.getSource('lns') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: (lines ?? []).map((c) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: {} })) });
    };
    if (m.getLayer('bg') && m.isStyleLoaded()) set(); else m.once('load', set);
  }, [highlight, points, lines]);

  return <div ref={box} className={`mini-map ${className ?? ''}`} role="application" aria-label={label} />;
}

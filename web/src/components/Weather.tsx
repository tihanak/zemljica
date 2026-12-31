/**
 * Vrijeme i klima čestice na jednom mjestu: prognoza, zrak i pelud, klima po mjesecima, mraz i toplina, vjetar.
 * Podaci: api/src/lib/weather.ts. Klima stiže odmah, a prognoza i zrak kad odgovori javno spremište.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isEnglish, locale, plural, useT } from '../i18n';
import type { MessageKey } from '../i18n/hr';
import { api, DEMO, type Parcel } from '../lib/api';
import { isUnit } from '../lib/land';
import { Icon } from './Icon';
import { Panel } from './ParcelInsights';
import { Risks, SeaFacts, Solar, type FireData, type FloodData, type SeaData } from './SiteFacts';

type Sky = 'sun' | 'partly' | 'cloud' | 'rain' | 'snow';
type Pollutant = 'pm2_5' | 'pm10' | 'no2' | 'o3' | 'so2';
interface Month { mean: number; max: number; min: number; sunny: number; sun_hours: number; rain_days: number; rain_mm: number }
export interface Climate {
  period: [number, number]; ref: [number, number]; elevation: number; coastal: boolean; months: Month[];
  year: { mean: number; sunny: number; sun_hours: number; rain_days: number; rain_mm: number; frost_days: number; hot_days: number | null; growing_heat: number; warming: number };
  frost: { last: number | null; last_late: number | null; first: number | null };
  wind: { speed: number; from: number[] };
  air: { period: [number, number]; pm2_5: number; pm10: number; no2: number } | null;
  radiation: number[]; fire: FireData;
}
interface Place { climate: Climate | null; sea: SeaData | null; flood: FloodData | null }
interface Forecast { run: string; now: { temp: number; sky: Sky; wind_kmh: number }; days: { date: string; min: number; max: number; rain_mm: number; sky: Sky; wind_kmh: number; gust_kmh: number; wind_from: number }[] }
interface Air { run: string; level: number; worst: Pollutant; values: Record<Pollutant, number>; pollen: { kind: string; grains: number }[] }

const num = (n: number, digits = 0) => n.toLocaleString(locale(), { maximumFractionDigits: digits }).replace('-', '−');
const deg = (n: number, digits = 0) => `${num(n, digits)} °C`;
const month = (i: number, style: 'long' | 'short') => new Date(2025, i, 1).toLocaleDateString(locale(), { month: style });
/** Dan u godini → "5. travnja" */
const dayName = (doy: number) => new Date(2025, 0, doy).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
const LIMIT_2030 = { pm2_5: 10, pm10: 20, no2: 20 } as const;
const GUSTY = 60;

function usePlace(id: number) {
  const [c, setC] = useState<Place | undefined>(undefined);
  useEffect(() => {
    let on = true;
    setC(undefined);
    api<Place>(`/api/parcels/${id}/climate`).then((r) => on && setC(r)).catch(() => on && setC({ climate: null, sea: null, flood: null }));
    return () => { on = false; };
  }, [id]);
  return c;
}

/** Ulaz iz oglasa: četiri brojke i gumb za sve ostalo. */
export function WeatherSummary({ parcel }: { parcel: Parcel }) {
  const t = useT();
  const c = usePlace(parcel.id)?.climate;
  const [open, setOpen] = useState(false);
  if (c === null) return null;
  return (
    <section>
      <h2>{t('weather.title')}</h2>
      {c && <div className="facts">
        <p><b>{num(c.year.sunny)}</b>{t(plural(c.year.sunny, 'weather.sunnyYear.one', 'weather.sunnyYear.few', 'weather.sunnyYear.many'))}</p>
        <p><b>{num(c.year.rain_days)}</b>{t(plural(c.year.rain_days, 'weather.rainyYear.one', 'weather.rainyYear.few', 'weather.rainyYear.many'))}</p>
        <p><b>{deg(c.months[0].mean)}</b>{t('weather.meanIn', { month: month(0, 'long') })}</p>
        <p><b>{deg(c.months[6].mean)}</b>{t('weather.meanIn', { month: month(6, 'long') })}</p>
      </div>}
      <button className="btn alt btn-block weather-open" onClick={() => setOpen(true)}><Icon name="weather" />{t('weather.open')}</button>
      {open && createPortal(<Weather parcel={parcel} onClose={() => setOpen(false)} />, document.body)}
    </section>
  );
}

interface Live { forecast: Forecast | null; air: Air | null; sea: { temp: number; run: string } | null }
export function Weather({ parcel: p, onClose }: { parcel: Parcel; onClose: () => void }) {
  const t = useT();
  const place = usePlace(p.id), c = place?.climate;
  const [w, setW] = useState<Live | null>(null);
  useEffect(() => {
    let on = true;
    api<Live>(`/api/parcels/${p.id}/weather`).then((r) => on && setW(r)).catch(() => on && setW({ forecast: null, air: null, sea: null }));
    return () => { on = false; };
  }, [p.id]);
  const snapshot = w?.forecast?.run ?? w?.air?.run;
  return (
    <Panel title={t('weather.title')} onClose={onClose}>
      {c && <p>{t('weather.place', { m: num(c.elevation) })}</p>}
      {DEMO && snapshot && <p className="demo-note" role="note">{t('weather.demo', { date: new Date(snapshot).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>}
      <nav className="wx-nav" aria-label={t('weather.jump')}>
        {(['forecast', 'air', 'climate', 'solar', 'sea', 'risk'] as const).filter((k) => (k === 'sea' ? place?.sea : k === 'forecast' || k === 'air' || c)).map((k) => (
          <button key={k} onClick={() => document.getElementById(`wx-${k}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>{t(`weather.nav.${k}`)}</button>
        ))}
      </nav>
      <section className="wx" id="wx-forecast">
        <h2>{t('weather.forecast')}</h2>
        {!w ? <p>{t('common.loading')}</p> : w.forecast ? <ForecastRows f={w.forecast} /> : <p className="hint">{t('weather.noForecast')}</p>}
      </section>
      <section className="wx" id="wx-air">
        <h2>{t('weather.air')}</h2>
        {!w ? <p>{t('common.loading')}</p> : w.air ? <AirNow a={w.air} /> : <p className="hint">{t('weather.noAir')}</p>}
        {c?.air && <AirYears a={c.air} />}
      </section>
      {c === null && <p className="hint">{t('weather.noClimate')}</p>}
      {c && <>
        <ClimateMonths c={c} />
        {!(p.listing && isUnit(p.listing.land_type)) && <Growing c={c} />}
        <Wind c={c} />
        <Solar radiation={c.radiation} temp={c.months.map((m) => m.mean)} lat={p.lat} />
        {place?.sea && <SeaFacts sea={place.sea} now={w?.sea ?? null} />}
        <Risks fire={c.fire} flood={place?.flood ?? null} />
        <section className="wx">
          <h2>{t('weather.change')}</h2>
          <p>{t('weather.warmer', { n: num(c.year.warming, 1), a: c.ref[0], b: c.ref[1] })}</p>
        </section>
      </>}
      <section className="wx hint">
        <p>{t('weather.note')}{c?.coastal && ` ${t('weather.coast')}`}</p>
        {c && <p>{t('weather.sourceMore')}{place?.sea && ` ${t('sea.source')}`}{place?.flood && ` ${t('flood.source')}`}</p>}
        {c && <p>{t('weather.sourceClimate', { a: c.period[0], b: c.period[1], year: new Date().getFullYear() })}</p>}
        <p>{t('weather.sourceForecast')} <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.</p>
      </section>
    </Panel>
  );
}

function ForecastRows({ f }: { f: Forecast }) {
  const t = useT();
  const lo = Math.min(...f.days.map((d) => d.min)), hi = Math.max(...f.days.map((d) => d.max)), span = Math.max(1, hi - lo);
  // "pet 1. 1." / "Fri 1 Jan": bez vodećih nula, da stane u jedan redak
  const day = (iso: string, i: number) => {
    if (!DEMO && i === 0) return t('weather.today');
    const d = new Date(`${iso}T12:00:00`);
    return `${d.toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')} ${isEnglish() ? d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) : `${d.getDate()}. ${d.getMonth() + 1}.`}`;
  };
  return (
    <>
      {!DEMO && <p className="wx-now"><SkyIcon sky={f.now.sky} size={44} /><span><b>{deg(f.now.temp)}</b>{t('weather.now', { sky: t(`sky.${f.now.sky}`).toLowerCase(), wind: num(f.now.wind_kmh) })}</span></p>}
      <ol className="wx-days">
        {f.days.map((d, i) => (
          <li key={d.date}>
            <span className="d">{day(d.date, i)}</span>
            <SkyIcon sky={d.sky} />
            <span className="mm">{d.rain_mm >= 0.5 && `${num(d.rain_mm)} mm`}</span>
            <span className="lo"><span className="sr-only">{t('weather.lowest')} </span>{num(d.min)}°</span>
            <span className="track" aria-hidden="true"><i style={{ left: `${((d.min - lo) / span) * 100}%`, right: `${((hi - d.max) / span) * 100}%` }} /></span>
            <span className="hi"><span className="sr-only">{t('weather.highest')} </span>{num(d.max)}°</span>
            {d.gust_kmh >= GUSTY && <small>{t('weather.gusts', { dir: t(`dir.${d.wind_from}` as MessageKey).toLowerCase(), n: d.gust_kmh })}</small>}
          </li>
        ))}
      </ol>
    </>
  );
}

const GAS: Record<Pollutant, string> = { pm2_5: 'PM2,5', pm10: 'PM10', no2: 'NO₂', o3: 'O₃', so2: 'SO₂' };
const gas = (k: Pollutant) => (isEnglish() ? GAS[k].replace(',', '.') : GAS[k]);

function AirNow({ a }: { a: Air }) {
  const t = useT();
  return (
    <>
      <p className="big-fact"><b>{t(`air.${a.level}` as MessageKey)}</b>{!DEMO && ` ${t('weather.atMoment')}`}</p>
      <div className="aqi" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= a.level ? 'on' : ''} data-level={a.level} />)}</div>
      <p className="hint">{(Object.keys(GAS) as Pollutant[]).map((k) => `${gas(k)} ${num(a.values[k])}`).join(', ')} µg/m³. {t('weather.aqi')}</p>
      <p>{a.pollen.length ? t('weather.pollen', { list: a.pollen.map((x) => `${t(`pollen.${x.kind}` as MessageKey)} (${num(x.grains)})`).join(', ') }) : t('weather.noPollen')}</p>
    </>
  );
}

/** Trogodišnji prosjek uz granice koje u EU-u vrijede od 2030. */
function AirYears({ a }: { a: NonNullable<Climate['air']> }) {
  const t = useT();
  const rows = (['pm2_5', 'pm10', 'no2'] as const).map((k) => ({ k, v: a[k], lim: LIMIT_2030[k] }));
  const over = rows.filter((r) => r.v > r.lim).map((r) => gas(r.k));
  return (
    <div className="air-years">
      <h3>{t('weather.airYears', { a: a.period[0], b: a.period[1] })}</h3>
      {rows.map(({ k, v, lim }) => (
        <div key={k} className="air-row">
          <span>{gas(k)}</span>
          <span className="track" aria-hidden="true"><i className={v > lim ? 'over' : ''} style={{ width: `${Math.min(100, (v / lim) * 50)}%` }} /><u /></span>
          <b>{num(v, 1)}<small> / {lim}</small></b>
        </div>
      ))}
      <p className="hint">{t('weather.airLimit')} {over.length ? t('weather.airOver', { list: over.join(', ') }) : t('weather.airUnder')}</p>
    </div>
  );
}

const METRICS = ['temp', 'sun', 'rain'] as const;
/** Klima po mjesecima: dodir na mjesec daje sve brojke tog mjeseca. */
function ClimateMonths({ c }: { c: Climate }) {
  const t = useT();
  const [metric, setMetric] = useState<(typeof METRICS)[number]>('temp');
  const [pick, setPick] = useState(() => new Date().getMonth());
  const m = c.months[pick], y = c.year;
  const top = Math.max(...c.months.map((x) => x.max)), low = Math.min(0, ...c.months.map((x) => x.min)), span = top - low;
  const days = (x: Month) => (metric === 'sun' ? x.sunny : x.rain_days);
  return (
    <section className="wx" id="wx-climate">
      <h2>{t('weather.climate')}</h2>
      <p className="hint">{t('weather.climatePeriod', { a: c.period[0], b: c.period[1] })}</p>
      <div className="tabs" role="group" aria-label={t('weather.climate')}>
        {METRICS.map((k) => <button key={k} className={metric === k ? 'on' : ''} aria-pressed={metric === k} onClick={() => setMetric(k)}>{t(`weather.metric.${k}`)}</button>)}
      </div>
      <p className="hint">{t(`weather.about.${metric}`)}</p>
      <div className={`months ${metric}`}>
        {c.months.map((x, i) => (
          <button key={i} aria-pressed={pick === i} onClick={() => setPick(i)}
            aria-label={`${month(i, 'long')}: ${metric === 'temp' ? t('weather.monthTemp', { min: num(x.min), max: num(x.max) }) : t('weather.days', { n: days(x) })}`}>
            <span className="plot-col" aria-hidden="true">
              {metric === 'temp'
                ? <i style={{ bottom: `${((x.min - low) / span) * 100}%`, height: `${((x.max - x.min) / span) * 100}%` }}><em>{num(x.max)}</em><s>{num(x.min)}</s></i>
                : <i style={{ bottom: 0, height: `${(days(x) / 31) * 100}%` }}><em>{days(x)}</em></i>}
            </span>
            <span aria-hidden="true">{month(i, 'short').replace('.', '').slice(0, 3)}</span>
          </button>
        ))}
      </div>
      <div className="card quiet month-card" aria-live="polite">
        <h3>{month(pick, 'long').replace(/^./, (s) => s.toUpperCase())}</h3>
        <p>{t('weather.monthMean', { mean: deg(m.mean, 1), min: num(m.min), max: num(m.max) })}</p>
        <p>{t('weather.monthSun', { n: m.sunny, h: num(Math.round(m.sun_hours / 10) * 10) })}</p>
        <p>{t('weather.monthRain', { n: m.rain_days, mm: num(m.rain_mm) })}</p>
      </div>
      <h3>{t('weather.wholeYear')}</h3>
      <div className="facts">
        <p><b>{deg(y.mean, 1)}</b>{t('weather.yearMean')}</p>
        <p><b>{num(y.sun_hours)} h</b>{t('weather.yearSun')}</p>
        <p><b>{num(y.sunny)}</b>{t(plural(y.sunny, 'weather.sunny.one', 'weather.sunny.few', 'weather.sunny.many'))}</p>
        <p><b>{num(y.rain_days)}</b>{t(plural(y.rain_days, 'weather.rainy.one', 'weather.rainy.few', 'weather.rainy.many'))}</p>
        <p><b>{num(y.rain_mm)} mm</b>{t('weather.yearRain')}</p>
        <p><b>{num(y.frost_days)}</b>{t(plural(y.frost_days, 'weather.frosty.one', 'weather.frosty.few', 'weather.frosty.many'))}</p>
        {y.hot_days != null && <p><b>{num(y.hot_days)}</b>{t(plural(y.hot_days, 'weather.hot.one', 'weather.hot.few', 'weather.hot.many'))}</p>}
      </div>
    </section>
  );
}

/** Winklerovi razredi topline za vinovu lozu (zbroj temperatura iznad 10 °C, travanj do listopad). */
const vine = (gdd: number) => [850, 1390, 1670, 1940, 2220].filter((x) => gdd >= x).length as 0 | 1 | 2 | 3 | 4 | 5;
function Growing({ c }: { c: Climate }) {
  const t = useT();
  const { last, last_late, first } = c.frost;
  return (
    <section className="wx">
      <h2>{t('weather.growing')}</h2>
      <div className="lines">
        <div><Icon name="snow" /><span className="grow"><b>{t('weather.lastFrost')}</b><small>{last == null ? t('weather.frostRare') : t('weather.about.date', { date: dayName(last) })}{last_late != null && ` ${t('weather.frostLate', { date: dayName(last_late) })}`}</small></span></div>
        <div><Icon name="snow" /><span className="grow"><b>{t('weather.firstFrost')}</b><small>{first == null ? t('weather.frostRare') : t('weather.about.date', { date: dayName(first) })}</small></span></div>
        <div><Icon name="sun" /><span className="grow"><b>{t('weather.vine')}</b><small>{t(`vine.${vine(c.year.growing_heat)}`)} {t('weather.vineSum', { n: num(c.year.growing_heat) })}</small></span></div>
      </div>
    </section>
  );
}

/** Ruža vjetrova: dulja latica znači da s te strane puše češće. */
function Wind({ c }: { c: Climate }) {
  const t = useT();
  const top = Math.max(...c.wind.from), k = c.wind.from.indexOf(top);
  const local = c.coastal && ({ 1: 'wind.bura', 3: 'wind.jugo', 7: 'wind.maestral' } as Record<number, MessageKey>)[k];
  return (
    <section className="wx">
      <h2>{t('weather.wind')}</h2>
      <div className="rose">
        <svg viewBox="-60 -60 120 120" aria-hidden="true">
          <circle r="42" /><circle r="21" />
          {c.wind.from.map((v, i) => { const r = (v / top) * 42; return <path key={i} className={i === k ? 'on' : ''} d={`M0 0L${-r * 0.3} ${-r}H${r * 0.3}Z`} transform={`rotate(${i * 45})`} />; })}
          {(['dir.0', 'dir.2', 'dir.4', 'dir.6'] as const).map((d, i) => <text key={d} x={[0, 52, 0, -52][i]} y={[-47, 4, 56, 4][i]}>{t(d)[0]}</text>)}
        </svg>
        <p>{t('weather.windFrom', { dir: t(`dir.${k}` as MessageKey).toLowerCase(), n: top })}{local && ` (${t(local)})`}. {t('weather.windSpeed', { n: num(c.wind.speed * 3.6) })}</p>
      </div>
      <p className="hint">{t('weather.windNote')}</p>
    </section>
  );
}

const CLOUD = 'M7 19a4 4 0 0 1-.4-8A6 6 0 0 1 18 11.5a3.8 3.8 0 0 1-.5 7.5z';
const RAYS = 'M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8';
function SkyIcon({ sky, size = 28 }: { sky: Sky; size?: number }) {
  const t = useT();
  return (
    <svg className="sky" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={t(`sky.${sky}`)}>
      {sky === 'sun' && <><circle className="s" cx="12" cy="12" r="5" /><path className="r" d={RAYS} /></>}
      {sky === 'partly' && <><circle className="s" cx="15.5" cy="8" r="5" /><path className="c" d={CLOUD} /></>}
      {sky === 'cloud' && <path className="c" d={CLOUD} />}
      {(sky === 'rain' || sky === 'snow') && <><path className="c" d={CLOUD} transform="translate(0 -4)" /><path className={sky === 'rain' ? 'w' : 'w dots'} d={sky === 'rain' ? 'M8.5 18l-1 3.5M13 18l-1 3.5M17.5 18l-1 3.5' : 'M8 18.5v.01M12.5 18.5v.01M17 18.5v.01M10 22v.01M14.5 22v.01'} /></>}
    </svg>
  );
}

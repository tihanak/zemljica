/**
 * Dodaci u dijelu "Vrijeme i klima": solarni paneli na krovu, temperatura mora, opasnost od požara i poplave.
 */
import { useId, useState } from 'react';
import { fmtEur, locale, useT } from '../i18n';
import type { MessageKey } from '../i18n/hr';
import { ENERGY_PRICE, GRID_PRICE, payback, ROOF_M2, ROOFS, SIZES, TILT, yieldPerKw, type Roof } from '../lib/solar';
import { fmtDistance } from '../lib/explore';
import { Icon } from './Icon';

const num = (n: number, digits = 0) => n.toLocaleString(locale(), { maximumFractionDigits: digits });
const near = (n: number, step: number) => num(Math.round(n / step) * step);
const month = (i: number, style: 'long' | 'short') => new Date(2025, i, 1).toLocaleDateString(locale(), { month: style });
const short = (i: number) => month(i, 'short').replace('.', '').slice(0, 3);

/** Stupci po mjesecima s brojkom iznad svakog; cijeli niz čita se i kao rečenica. */
function MonthBars({ values, kind, text, label }: { values: number[]; kind: string; text: (v: number) => string; label: string }) {
  const top = Math.max(...values, 1);
  return (
    <div className={`months still ${kind}`} role="img" aria-label={`${label}: ${values.map((v, i) => `${month(i, 'long')} ${text(v)}`).join(', ')}`}>
      {values.map((v, i) => (
        <span key={i} className="col" aria-hidden="true">
          <span className="plot-col"><i style={{ bottom: 0, height: `${(v / top) * 100}%` }}><em>{text(v)}</em></i></span>
          <span>{short(i)}</span>
        </span>
      ))}
    </div>
  );
}

const USES = [2000, 3000, 4000, 5000, 7000, 10000];
export function Solar({ radiation, temp, lat }: { radiation: number[]; temp: number[]; lat: number }) {
  const t = useT(), id = useId();
  const [kw, setKw] = useState(5), [roof, setRoof] = useState<Roof>('S'), [use, setUse] = useState(4000);
  const perKw = yieldPerKw(radiation, temp, lat, roof), p = payback(perKw, kw, use);
  const years = p.years.map((y) => Math.round(y));
  return (
    <section className="wx" id="wx-solar">
      <h2>{t('solar.title')}</h2>
      <p>{t('solar.perKw', { n: near(perKw.reduce((s, x) => s + x, 0), 10), roof: t(`solar.roof.${roof}`).toLowerCase() })}</p>
      <div className="solar-form">
        <label className="label" htmlFor={`${id}r`}>{t('solar.roof')}<select id={`${id}r`} value={roof} onChange={(e) => setRoof(e.target.value as Roof)}>{(Object.keys(ROOFS) as Roof[]).map((r) => <option key={r} value={r}>{t(`solar.roof.${r}`)}</option>)}</select></label>
        <label className="label" htmlFor={`${id}k`}>{t('solar.size')}<select id={`${id}k`} value={kw} onChange={(e) => setKw(Number(e.target.value))}>{SIZES.map((k) => <option key={k} value={k}>{t('solar.sizeOption', { kw: k, m: Math.round(k * ROOF_M2) })}</option>)}</select></label>
        <label className="label wide" htmlFor={`${id}u`}>{t('solar.use')}<select id={`${id}u`} value={use} onChange={(e) => setUse(Number(e.target.value))}>{USES.map((u) => <option key={u} value={u}>{num(u)} kWh</option>)}</select></label>
      </div>
      <div className="facts" aria-live="polite">
        <p><b>{near(p.made, 50)}</b>{t('solar.made')}</p>
        <p><b>{fmtEur(Math.round(p.saving / 10) * 10)}</b>{t('solar.saving')}</p>
        <p className="long"><b>{t('solar.years', { a: years[0], b: years[1] })}</b>{t('solar.back', { a: fmtEur(p.price[0]), b: fmtEur(p.price[1]) })}</p>
      </div>
      <h3>{t('solar.months')}</h3>
      <MonthBars values={perKw.map((y) => y * kw)} kind="sun" text={(v) => String(Math.round(v))} label={t('solar.months')} />
      <p className="hint">{t('solar.how', { own: Math.round((p.own / p.made) * 100), grid: num(GRID_PRICE, 3), sold: num(0.9 * ENERGY_PRICE, 3), tilt: TILT })}</p>
      <p className="hint">{t('solar.not')}</p>
    </section>
  );
}

export interface SeaData { period: [number, number]; months: number[]; distance_m: number }
const SWIM = 20;
/** Niz mjeseci s morem od 20 °C naviše: "od lipnja do listopada". */
function season(months: number[]) {
  const ok = months.map((x, i) => (x >= SWIM ? i : -1)).filter((i) => i >= 0);
  return ok.length ? [ok[0], ok[ok.length - 1]] as const : null;
}
export function SeaFacts({ sea, now }: { sea: SeaData; now: { temp: number; run: string } | null }) {
  const t = useT(), s = season(sea.months);
  return (
    <section className="wx" id="wx-sea">
      <h2>{t('sea.title')}</h2>
      <p>{sea.distance_m < 50 ? t('sea.atCoast') : t('sea.distance', { d: fmtDistance(sea.distance_m) })}</p>
      {now && <p className="big-fact"><b>{num(now.temp)} °C</b> {t('sea.now')}</p>}
      <MonthBars values={sea.months} kind="sea" text={(v) => String(Math.round(v))} label={t('sea.months')} />
      <p>{s && t('sea.swim', { n: SWIM, a: month(s[0], 'long'), b: month(s[1], 'long') })}</p>
      <p className="hint">{t('sea.note', { a: sea.period[0], b: sea.period[1] })}</p>
    </section>
  );
}

export interface FireData { level: 0 | 1 | 2; high: number; very: number; months: number[]; wood: number; grass: number }
export interface FloodData { years: number | null; depth_m: number | null }
export const FLOOD_MAP = 'https://www.voda.hr/hr/geoportal';
export function Risks({ fire, flood }: { fire: FireData; flood: FloodData | null }) {
  const t = useT();
  const worst = fire.months.map((n, i) => ({ n, i })).filter((x) => x.n >= 5).map((x) => month(x.i, 'long'));
  const level = !flood ? null : flood.years == null ? 0 : flood.years <= 50 ? 2 : 1;
  return (
    <section className="wx" id="wx-risk">
      <h2>{t('risk.title')}</h2>
      <div className="lines">
        <div className="risk"><Icon name="flood" /><span className="grow"><b>{t('risk.flood')}</b>
          {level != null && <em data-level={level}>{t(`risk.level.${level}` as MessageKey)}</em>}
          <small>{!flood ? t('flood.noData') : flood.years == null ? t('flood.none') : t('flood.years', { n: flood.years })}{flood?.depth_m != null && ` ${t('flood.depth', { n: num(flood.depth_m, 1) })}`}</small>
          <small>{t('flood.official')} <a href={FLOOD_MAP} target="_blank" rel="noreferrer">{t('flood.map')} ↗</a></small></span></div>
        <div className="risk"><Icon name="fire" /><span className="grow"><b>{t('risk.fire')}</b>
          <em data-level={fire.level}>{t(`risk.level.${fire.level}` as MessageKey)}</em>
          <small>{t('fire.days', { n: num(fire.high) })}{worst.length > 0 && ` ${t('fire.months', { list: worst.join(', ') })}`}</small>
          <small>{t('fire.around', { wood: fire.wood, grass: fire.grass })}</small></span></div>
      </div>
      <p className="hint">{t('risk.note')}</p>
    </section>
  );
}

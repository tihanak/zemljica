import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { fmtArea, fmtDate, fmtEur, isEnglish, locale, useT } from '../i18n';
import { Icon } from '../components/Icon';
import { TopBar } from '../components/TopBar';
import { buildLimits, buyTax, exchangeTax, readCoefficient, TRANSFER_TAX, VAT } from '../lib/calc';
import { BUILD_SOURCES, CHECKED, guideBySlug, GUIDES, HOME_CALC, TAX_SOURCES, type Source } from '../content/guides';

function Page({ title, children }: { title: string; children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  // s jednog vodiča na drugi ostaje isti zaslon, pa se vraća na vrh
  useEffect(() => { top.current?.scrollTo(0, 0); }, [title]);
  return <div className="page" ref={top}><TopBar /><div className="page-inner"><h1 className="page-title">{title}</h1>{children}</div></div>;
}

/** Odakle su pravila i kad su provjerena. */
function Sources({ items, note }: { items: Source[]; note: 'calc.noteTax' | 'calc.noteBuild' | 'guides.note' }) {
  const t = useT();
  return (
    <section className="card">
      <h3>{t('guides.sources')}</h3>
      <div className="lines">{items.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer"><span className="grow">{s.label}</span><Icon name="external" size={18} /></a>)}</div>
      <span className="hint">{t('guides.checked', { date: fmtDate(CHECKED) })} {t(note)}</span>
    </section>
  );
}

/** Popis alata i vodiča; isti je na profilu i na /alati. */
export function ToolLinks() {
  const t = useT();
  const lang = isEnglish() ? 'en' : 'hr';
  return (
    <div className="lines">
      <Link to="/alati/porez"><Icon name="percent" /><span className="grow"><b>{t('calc.tax')}</b><small>{t('calc.taxShort')}</small></span></Link>
      <Link to="/alati/gradnja"><Icon name="house" /><span className="grow"><b>{t('calc.build')}</b><small>{t('calc.buildShort')}</small></span></Link>
      {GUIDES.map((g) => <Link key={g.slug} to={`/vodici/${g.slug}`}><Icon name="guide" /><span className="grow"><b>{g.text[lang].title}</b><small>{g.text[lang].short}</small></span></Link>)}
    </div>
  );
}

export function ToolsScreen() {
  const t = useT();
  return <Page title={t('guides.title')}><p>{t('guides.intro')}</p><ToolLinks /></Page>;
}

export function GuideScreen() {
  const t = useT();
  const g = guideBySlug(useParams().slug);
  if (!g) return <Page title={t('guides.title')}><p>{t('guides.missing')}</p><ToolLinks /></Page>;
  const x = g.text[isEnglish() ? 'en' : 'hr'];
  return (
    <Page title={x.title}>
      <p className="lead">{x.lead}</p>
      {x.steps.map((s) => (
        <section key={s.h} className="guide-step">
          <h2>{s.h}</h2>
          <p>{s.p}</p>
          {s.list && <ul>{s.list.map((i) => <li key={i}>{i}</li>)}</ul>}
        </section>
      ))}
      {g.tool && <Link className="btn btn-block" to={`/alati/${g.tool}`}>{t(g.tool === 'porez' ? 'calc.tax' : 'calc.build')}</Link>}
      <Sources items={g.sources} note="guides.note" />
      <Link className="link" to="/alati">{t('guides.all')}</Link>
    </Page>
  );
}

/** Cijeli broj s razdjelnikom tisućica dok se upisuje. `value` su samo znamenke. */
function WholeNumber({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} inputMode="numeric" autoComplete="off" value={value && Number(value).toLocaleString(locale())} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 9))} />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
const digits = (v: string | null) => (Number(v) > 0 ? String(Math.round(Number(v))).slice(0, 9) : '');
const eur = (n: number) => fmtEur(n, Number.isInteger(n) ? 0 : 2);

/** Porez na promet pri kupnji ili zamjeni; iznos može doći iz oglasa (?iznos=). */
export function TaxScreen() {
  const t = useT();
  const [params] = useSearchParams();
  const [swap, setSwap] = useState(params.has('zamjena'));
  const [price, setPrice] = useState(digits(params.get('iznos')));
  const [give, setGive] = useState('');
  const [vat, setVat] = useState(false);
  const n = Number(price), g = Number(give);
  const buy = buyTax(n, vat), ex = exchangeTax(n, g);
  const pct = (x: number) => `${x * 100}${isEnglish() ? '%' : ' %'}`;
  return (
    <Page title={t('calc.tax')}>
      <div className="deal" role="group" aria-label={t('calc.kind')}>
        <button type="button" aria-pressed={!swap} onClick={() => setSwap(false)}>{t('calc.buying')}</button>
        <button type="button" aria-pressed={swap} onClick={() => setSwap(true)}>{t('calc.swapping')}</button>
      </div>
      <WholeNumber id="tx-price" label={t(swap ? 'calc.get' : vat ? 'calc.priceNoVat' : 'calc.price')} value={price} onChange={setPrice} />
      {swap
        ? <WholeNumber id="tx-give" label={t('calc.give')} value={give} onChange={setGive} />
        : <label className="tick"><input type="checkbox" checked={vat} onChange={(e) => setVat(e.target.checked)} /><span>{t('calc.vat')}</span></label>}
      <section className="result" aria-live="polite">
        {n <= 0 ? <p>{t(swap ? 'calc.enterGet' : 'calc.enterPrice')}</p> : swap ? (
          <>
            <p><b>{eur(ex.mine)}</b>{t('calc.mine', { pct: pct(TRANSFER_TAX) })}</p>
            {g > 0 && <p><b>{eur(ex.theirs)}</b>{t('calc.theirs', { pct: pct(TRANSFER_TAX) })}</p>}
            {g > 0 && <p className="hint">{ex.difference === 0 ? t('calc.even') : t(ex.difference > 0 ? 'calc.youAdd' : 'calc.theyAdd', { price: eur(Math.abs(ex.difference)) })}</p>}
          </>
        ) : (
          <>
            <p><b>{eur(buy.tax)}</b>{t(vat ? 'calc.vatLine' : 'calc.taxLine', { pct: pct(vat ? VAT : TRANSFER_TAX), price: eur(n) })}</p>
            <p><b>{eur(buy.total)}</b>{t(vat ? 'calc.totalVat' : 'calc.total')}</p>
          </>
        )}
      </section>
      <section className="card">
        <h3>{t('calc.notIncluded')}</h3>
        <p>{t('calc.notIncludedText')}</p>
        <p>{t('calc.firstHome')} <a href={HOME_CALC} target="_blank" rel="noreferrer">{t('calc.firstHomeLink')} ↗</a></p>
        <Link className="link" to="/vodici/porez-i-zamjena">{t('calc.taxGuide')}</Link>
      </section>
      <Sources items={TAX_SOURCES} note="calc.noteTax" />
    </Page>
  );
}

/** Čestica i dio koji se smije pokriti, u istom mjerilu. */
function PlotSketch({ share, footprint, free }: { share: number; footprint: number; free: number }) {
  const t = useT();
  const side = Math.sqrt(share) * 200;
  return (
    <figure className="plot">
      <svg viewBox="-3 -3 206 206" role="img" aria-label={t('calc.sketch', { a: fmtArea(footprint), b: fmtArea(free) })}>
        <rect width="200" height="200" fill="var(--road)" stroke="var(--ink)" strokeWidth="3" />
        <rect x={(200 - side) / 2} y={(200 - side) / 2} width={side} height={side} fill="var(--head)" />
      </svg>
      <figcaption>
        <span><i style={{ background: 'var(--head)' }} />{t('calc.covered')}<b>{fmtArea(footprint)}</b></span>
        <span><i style={{ background: 'var(--road)' }} />{t('calc.free')}<b>{fmtArea(free)}</b></span>
      </figcaption>
    </figure>
  );
}

/** KIG i KIS: koliko se najviše smije izgraditi. Koeficijenti se ne pogađaju, upisuju se iz prostornog plana. */
export function BuildScreen() {
  const t = useT();
  const [params] = useSearchParams();
  const [area, setArea] = useState(digits(params.get('m2')));
  const [kigText, setKig] = useState('');
  const [kisText, setKis] = useState('');
  const m2 = Number(area), kig = readCoefficient(kigText), kis = readCoefficient(kisText);
  const badKig = kigText.trim() !== '' && !(kig != null && kig > 0 && kig <= 1), badKis = kisText.trim() !== '' && !(kis != null && kis > 0 && kis <= 20);
  const r = buildLimits(m2, badKig ? undefined : kig, badKis ? undefined : kis);
  const ph = (v: number) => t('calc.eg', { n: v.toLocaleString(locale()) });
  const ready = m2 > 0 && (r.footprint != null || r.gross != null);
  return (
    <Page title={t('calc.build')}>
      <p>{t('calc.buildIntro')}</p>
      <WholeNumber id="bd-area" label={t('calc.area')} value={area} onChange={setArea} hint={params.get('m2') ? t('calc.areaFrom') : undefined} />
      <div className="pair-fields">
        <div className="field">
          <label htmlFor="bd-kig">kig</label>
          <input id="bd-kig" inputMode="decimal" autoComplete="off" maxLength={6} placeholder={ph(0.3)} aria-invalid={badKig} aria-describedby="bd-kig-h" value={kigText} onChange={(e) => setKig(e.target.value)} />
          <span id="bd-kig-h" className="hint">{badKig ? <b>{t('calc.badKig')}</b> : t('calc.kig')}</span>
        </div>
        <div className="field">
          <label htmlFor="bd-kis">kis</label>
          <input id="bd-kis" inputMode="decimal" autoComplete="off" maxLength={6} placeholder={ph(0.9)} aria-invalid={badKis} aria-describedby="bd-kis-h" value={kisText} onChange={(e) => setKis(e.target.value)} />
          <span id="bd-kis-h" className="hint">{badKis ? <b>{t('calc.badKis')}</b> : t('calc.kis')}</span>
        </div>
      </div>
      <section className="result" aria-live="polite">
        {!ready ? <p>{t('calc.enterBuild')}</p> : (
          <>
            {r.footprint != null && <p><b>{fmtArea(r.footprint)}</b>{t('calc.footprint')}</p>}
            {r.gross != null && <p><b>{fmtArea(r.gross)}</b>{t('calc.gross')}</p>}
            {r.floors != null && r.floors >= 1 && <p className="hint">{t('calc.floors', { n: r.floors.toLocaleString(locale(), { maximumFractionDigits: 1 }) })}</p>}
            {r.floors != null && r.floors < 1 && <p className="hint">{t('calc.floorsLess')}</p>}
          </>
        )}
      </section>
      {ready && r.footprint != null && <PlotSketch share={kig!} footprint={r.footprint} free={r.free!} />}
      <section className="card">
        <h3>{t('calc.where')}</h3>
        <p>{t('calc.whereText')}</p>
        <Link className="link" to="/vodici/sto-smijem-graditi">{t('calc.buildGuide')}</Link>
      </section>
      <Sources items={BUILD_SOURCES} note="calc.noteBuild" />
    </Page>
  );
}

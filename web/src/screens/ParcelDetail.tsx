import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fmtArea, fmtDate, isEnglish, landUseName, plural, quoted, useContactLabel, useT } from '../i18n';
import { api, photoUrl, type Parcel } from '../lib/api';
import { isLand, isUnit, landStyle, perimeter, plan, sidesOf, walkMinutes } from '../lib/land';
import type { MessageKey } from '../i18n/hr';
import { useSession } from '../lib/session';
import { ago, shareListing } from '../lib/share';
import { LangSwitch } from '../components/LangSwitch';
import { Courts } from '../components/Courts';
import { Gallery } from '../components/Gallery';
import { OwnerBadge, OwnerTrust, ReportListing } from '../components/Ownership';
import { Icon } from '../components/Icon';
import { LandOutline, LandShape } from '../components/LandShape';
import { ParcelShape } from '../components/ParcelShape';
import { DayStrip, StoryTimeline } from '../components/Story';
import { WeatherSummary } from '../components/Weather';
import { Walk } from '../components/Walk';
import { ComparablePrices } from '../components/ComparablePrices';
import { PropertyFacts } from '../components/PropertyFields';
import { RentFacts } from '../components/DealFields';
import { isRent, priceOf, unitPrice } from '../lib/deal';
import { priceArea } from '../lib/property';
import { ExchangeInfo } from '../components/ExchangeFields';
import { completeness } from '../lib/complete';
import { Marks, titleCase, useFavorite } from './ParcelSheet';

export type DetailStep = 'view' | 'walk' | 'write' | 'sent';

/** Oglas u boji svoje zemlje → "Obiđi među" → poruka vlasniku → poslano. */
export function ParcelDetail({ parcel: p, start = 'view', onClose }: { parcel: Parcel; start?: DetailStep; onClose: () => void }) {
  const [step, setStep] = useState<DetailStep>(start);
  const [convId, setConvId] = useState<string | null>(null);
  const l = p.listing!;
  return (
    <section className="overlay" style={landStyle(l.land_type)} role="dialog" aria-modal="true" aria-label={l.title}>
      {step === 'view' && <Ad parcel={p} onClose={onClose} onStep={setStep} />}
      {step === 'walk' && <Walk listing={l} onBack={() => setStep('view')} onContact={() => setStep('write')} />}
      {step === 'write' && <Write parcel={p} onBack={() => setStep('view')} onSent={(id) => { setConvId(id); setStep('sent'); }} />}
      {step === 'sent' && <Sent parcel={p} convId={convId} onClose={onClose} />}
    </section>
  );
}

function Ad({ parcel: p, onClose, onStep }: { parcel: Parcel; onClose: () => void; onStep: (s: DetailStep) => void }) {
  const t = useT();
  const contact = useContactLabel();
  const l = p.listing!;
  const fav = useFavorite(p.id);
  const first = l.owner_name.split(' ')[0];
  const photos = l.photos.map((id) => photoUrl(l.id, id)).filter(Boolean);
  const area = l.parcels.reduce((s, x) => s + x.area_m2, 0);
  const brojevi = l.parcels.map((x) => x.broj).join(', ');
  const { rings } = plan(l.geometry);
  const m = rings.length ? perimeter(sidesOf(rings[0])) : 0, min = walkMinutes(m);
  const unit = isUnit(l.land_type), land = isLand(l.land_type);
  const per = land ? area : priceArea(l.land_type, l.property, area);
  const { full } = completeness(l);
  const dropped = l.price_history.length > 1 && l.price_history[0].price_eur > l.price_eur;

  return (
    <>
      <div className="ad-tools">
        <button className="sq" aria-label={t('common.back')} onClick={onClose}><Icon name="back" /></button>
        <span>
          <LangSwitch className="sq" />
          <button className="sq" aria-label={t('parcel.share')} onClick={() => shareListing(l, brojevi, titleCase(p.ko_name), t)}><Icon name="share" /></button>
          <button className={'sq' + (fav.saved ? ' on' : '')} aria-pressed={fav.saved} aria-label={fav.saved ? t('parcel.following') : t('parcel.follow')} onClick={fav.toggle}><Icon name="bookmark" /></button>
        </span>
      </div>
      <div className="ad">
        {photos.length ? <Gallery urls={photos} alt={l.title} height={320} /> : <div className="ad-shape"><LandShape geometry={(unit && l.building) || l.geometry} type={l.land_type} height={250} /></div>}
        <div className="ad-field">
          <div className="col">
            <h1>{l.owner_quote ? quoted(l.owner_quote) : l.title}</h1>
            <p>{l.owner_name}</p>
            <OwnerBadge verifiedAt={l.verified_at} />
            <Marks full={full} exchange={l.exchange} />
          </div>
        </div>
        {!unit && <button className="walk-btn" onClick={() => onStep('walk')}>
          <span className="col row">
            <LandOutline geometry={l.geometry} size={64} />
            <span><b>{t('walk.title')}</b>{t(plural(min, 'walk.sub.one', 'walk.sub.few', 'walk.sub.many'), { m, n: min })}</span>
          </span>
        </button>}
        <div className="ad-body col">
          {isRent(l) && <RentFacts rent={l.rent} offer={l} />}
          {!land && <PropertyFacts type={l.land_type} property={l.property} />}
          {!unit && <section><Courts area={area} /></section>}
          <section className="facts">
            <p><b>{t(`land.${l.land_type}`)}</b>{t(land ? 'parcel.kind' : 'parcel.kindRealty')}</p>
            <p><b>{brojevi}</b>{t('parcel.number', { ko: titleCase(p.ko_name) })}</p>
            {per && <p><b>{isRent(l) ? unitPrice(l.price_eur / per, l, t) : priceOf(Math.max(1, Math.round(l.price_eur / per)), l, t)}</b>{t(isRent(l) && land ? 'parcel.perHa' : land || !l.property.living_m2 ? 'parcel.perM2' : 'parcel.perM2living')}</p>}
            <p><b>{p.buildings.length ? [...new Set(p.buildings.map(landUseName))].join(', ') : p.land_use.map((u) => landUseName(u.name)).join(', ') || '—'}</b>{p.buildings.length ? t('parcel.onIt') : t('parcel.cadastreUse')}</p>
          </section>
          {l.exchange && <ExchangeInfo note={l.exchange_note} price={l.price_eur} />}
          <ComparablePrices parcelId={p.id} listingId={l.id} />
          {(l.owner_quote || l.description) && (
            <section>
              {l.owner_quote && <h2>{l.title}</h2>}
              {l.description && <p className="desc">{l.description}</p>}
              {isEnglish() && <p className="hint">{t('parcel.ownWords')}</p>}
            </section>
          )}
          <WeatherSummary parcel={p} />
          <StoryTimeline story={l.story} ownerFirst={first} />
          <DayStrip day={l.day} ownerFirst={first} />
          {l.notes.length > 0 && (
            <section><h2>{t('parcel.sketch')}</h2><div className="notes-shape"><ParcelShape geometry={l.geometry} type={l.land_type} notes={l.notes} alt={t('parcel.sketch')} /></div></section>
          )}
          {l.price_history.length > 1 && (
            <section>
              <h2>{t('parcel.priceHistory')}</h2>
              {l.price_history.map((h, i) => (
                <div key={i} className="row between hist"><span>{fmtDate(h.changed_at)}</span>{i === l.price_history.length - 1 ? <b>{priceOf(h.price_eur, l, t)}</b> : <s>{priceOf(h.price_eur, l, t)}</s>}</div>
              ))}
            </section>
          )}
          <section>
            <h2>{t('guides.before')}</h2>
            <div className="lines">
              {!isRent(l) && <Link to={`/alati/porez?iznos=${l.price_eur}`}><Icon name="percent" /><span className="grow"><b>{t('calc.tax')}</b></span></Link>}
              {!unit && !isRent(l) && <Link to={`/alati/gradnja?m2=${Math.round(area)}`}><Icon name="house" /><span className="grow"><b>{t('calc.build')}</b></span></Link>}
              <Link to={isRent(l) ? '/vodici/zk-izvadak' : '/vodici/prije-kupnje'}><Icon name="guide" /><span className="grow"><b>{t(isRent(l) ? 'guides.zk' : 'guides.check')}</b></span></Link>
            </div>
          </section>
          <section className="trust">
            <OwnerTrust verifiedAt={l.verified_at} />
            {full && <span><Icon name="full" size={20} />{t('full.meaning')}</span>}
            <span><Icon name="clock" size={20} />{l.reply_hours == null ? t('parcel.replyNew') : l.reply_hours <= 24 ? t('parcel.replyHours', { n: Math.max(1, Math.round(l.reply_hours)) }) : t('parcel.replyDay')}</span>
            {l.confirmed_at && <span><Icon name="check" size={20} />{t(isRent(l) ? 'parcel.confirmedAgoRent' : 'parcel.confirmedAgo', { when: ago(l.confirmed_at, t) })}</span>}
            <span className="hint">{t('parcel.noAgency')} {t('map.attribution')}.</span>
          </section>
          <ReportListing listingId={l.id} />
        </div>
      </div>
      <div className="cta-bar">
        <div className="col row">
          <span><span className="price">{priceOf(l.price_eur, l, t)}</span>{dropped && <s className="hint">{t('parcel.priceWas', { price: priceOf(l.price_history[0].price_eur, l, t) })}</s>}</span>
          <button className="btn" onClick={() => onStep('write')}>{contact(first)}</button>
        </div>
      </div>
    </>
  );
}

const QUICK = {
  sale: ['inquiry.q1', 'inquiry.q2', 'inquiry.q3', 'inquiry.q4'],
  rent: ['inquiry.q1', 'inquiry.q2', 'inquiry.r1', 'inquiry.r2'],
  lease: ['inquiry.q1', 'inquiry.q2', 'inquiry.r2', 'inquiry.r3'],
} as const;

function Write({ parcel: p, onBack, onSent }: { parcel: Parcel; onBack: () => void; onSent: (convId: string) => void }) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const l = p.listing!;
  const land = isLand(l.land_type);
  const quick: readonly MessageKey[] = [...QUICK[!isRent(l) ? 'sale' : land ? 'lease' : 'rent'], ...(l.exchange ? ['inquiry.x1' as const] : [])];
  const [picked, setPicked] = useState<number[]>([]);
  const [own, setOwn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  // dok korisnik ne počne pisati sam, poruka se slaže iz odabranih pitanja
  const msg = own ?? t('inquiry.greeting') + lower(picked.length ? picked.map((i) => t(quick[i])).join(' ') : t(land ? 'inquiry.default' : 'inquiry.defaultRealty'));
  const toggle = (i: number) => {
    if (own !== null) { setOwn(`${own.trimEnd()}\n${t(quick[i])}`); setPicked((x) => [...new Set([...x, i])]); return; }
    setPicked((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]));
  };

  const send = async () => {
    if (!me) { nav(`/profil?next=${encodeURIComponent(`/?cestica=${p.id}&oglas=${l.id}`)}`); return; }
    setBusy(true); setError(null);
    try {
      const r = await api<{ conversationId: string }>(`/api/listings/${l.id}/inquiries`, { body: { body: msg.trim() } });
      await api(`/api/favorites/${p.id}`, { method: 'PUT' }).catch(() => {});
      onSent(r.conversationId);
    } catch (e: any) { setError(e.message); setBusy(false); }
  };
  return (
    <div className="tint">
      <div className="col">
        <button className="sq" aria-label={t('common.back')} onClick={onBack}><Icon name="back" /></button>
        <h1>{t('inquiry.quick')}</h1>
        <p>{t('inquiry.to', { name: l.owner_name.split(' ')[0] })}</p>
        <div className="choices">
          {quick.map((k, i) => <button key={k} aria-pressed={picked.includes(i)} onClick={() => toggle(i)}>{t(k)}</button>)}
        </div>
        <div className="field">
          <label htmlFor="msg">{t('inquiry.message')}</label>
          <textarea id="msg" rows={5} value={msg} onChange={(e) => setOwn(e.target.value)} maxLength={4000} />
        </div>
        {!l.verified_at && <p className="small"><b>{t('owner.warn')}</b></p>}
        <p className="small">{t('inquiry.private')}</p>
        {!me && <div className="error">{t('inquiry.loginFirst')}</div>}
        {error && <div className="error" role="alert">{error}</div>}
        <span className="grow" />
        <button className="btn btn-block" onClick={send} disabled={busy || !msg.trim()}>{me ? t('inquiry.send') : t('auth.login')}</button>
      </div>
    </div>
  );
}

function Sent({ parcel: p, convId, onClose }: { parcel: Parcel; convId: string | null; onClose: () => void }) {
  const t = useT();
  const l = p.listing!;
  return (
    <div className="tint">
      <div className="col">
        <span className="grow" />
        <LandOutline geometry={l.geometry} size={150} />
        <h1 className="huge">{t('inquiry.sent', { name: l.owner_name.split(' ')[0] })}</h1>
        <p>{t('inquiry.sentText')}</p>
        <span className="grow" />
        <Link className="btn btn-block" to={`/poruke/${convId}`} onClick={onClose}>{t('inquiry.openConversation')}</Link>
        <button className="btn alt btn-block" onClick={onClose}>{t('inquiry.back')}</button>
      </div>
    </div>
  );
}

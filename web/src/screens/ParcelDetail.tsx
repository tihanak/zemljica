import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dative, fmtArea, fmtDate, fmtEur, useT } from '../i18n';
import { api, photoUrl, type Parcel } from '../lib/api';
import { useSession } from '../lib/session';
import { ago, shareListing } from '../lib/share';
import { Icon } from '../components/Icon';
import { ParcelShape } from '../components/ParcelShape';
import { Gallery } from '../components/Gallery';
import { DayArc, StoryTimeline } from '../components/Story';
import { titleCase, useFavorite } from './ParcelSheet';
import { brand } from '../brand';

type Step = 'view' | 'write' | 'sent';

/** Z-Cestica (upoznaj zemljicu) → upit → Z-Poslano. */
export function ParcelDetail({ parcel: p, onClose }: { parcel: Parcel; onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const { me } = useSession();
  const l = p.listing!;
  const fav = useFavorite(p.id);
  const [step, setStep] = useState<Step>('view');
  const [msg, setMsg] = useState('');
  const [convId, setConvId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = l.owner_name.split(' ')[0];
  const photos = l.photos.map((id) => photoUrl(l.id, id));
  const area = l.parcels.reduce((s, x) => s + x.area_m2, 0);
  const quick = ['inquiry.q1', 'inquiry.q2', 'inquiry.q3', 'inquiry.q4'] as const;

  const send = async () => {
    if (!me) { nav('/profil?next=/'); return; }
    setBusy(true); setError(null);
    try {
      const body = msg.trim() || `${t('inquiry.greeting')}zanima me ova zemljica. Mogu li dobiti više informacija?`;
      const r = await api<{ conversationId: string }>(`/api/listings/${l.id}/inquiries`, { body: { body } });
      if (!fav.saved) { await api(`/api/favorites/${p.id}`, { method: 'PUT' }).catch(() => {}); fav.setSaved(true); }
      setConvId(r.conversationId);
      setStep('sent');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  if (step === 'sent') {
    return (
      <section className="overlay night" role="dialog" aria-modal="true" aria-label={t('inquiry.sentTitle')}>
        <div className="overlay-body" style={{ justifyContent: 'center', gap: 18 }}>
          {photos.length ? (
            <div style={{ position: 'relative', width: '78%', maxWidth: 320, aspectRatio: '4 / 3', alignSelf: 'center' }}>
              <img src={photos[0]} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 26, display: 'block' }} />
              <svg viewBox="0 0 1000 750" preserveAspectRatio="none" style={{ position: 'absolute', inset: '-9%', width: '118%', height: '118%', overflow: 'visible' }} aria-hidden="true">
                <path d="M60,350 C70,60 880,10 960,220 C1040,440 800,720 470,720 C140,720 10,570 60,390 C90,290 200,200 330,165" fill="none" stroke={brand.colors.ember} strokeWidth={14} strokeLinecap="round" />
              </svg>
            </div>
          ) : (
            <div style={{ width: '78%', maxWidth: 320, aspectRatio: '1', alignSelf: 'center' }}>
              <ParcelShape geometry={l.geometry} ring outline={false} />
            </div>
          )}
          <h2 className="big-title">{t('inquiry.sentTitle')}<br /><span>{t('inquiry.sentTitle2')}</span></h2>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: brand.colors.mutedLight }}>
            {t('inquiry.sentText', { name: first })} {t('inquiry.saved')}
          </p>
          <div style={{ flex: 1, minHeight: 10 }} />
          <Link className="btn btn-ember btn-block btn-tall" to={`/poruke/${convId}`} onClick={onClose}>{t('inquiry.openConversation')}</Link>
          <button className="btn btn-light btn-block btn-tall" onClick={onClose}>{t('inquiry.back')}</button>
        </div>
      </section>
    );
  }

  return (
    <section className="overlay" role="dialog" aria-modal="true" aria-label={l.title}>
      <div className="hero-shape">
        <button className="round-btn" aria-label={t('common.back')} onClick={step === 'write' ? () => setStep('view') : onClose}><Icon name="back" width={2.5} /></button>
        {photos.length && step === 'view' ? (
          <Gallery urls={photos} alt={l.title} height={320} />
        ) : (
          <div style={{ background: brand.colors.olive, padding: '62px 14px 18px', borderRadius: '0 0 32px 32px' }}>
            <span className="pill night mono" style={{ position: 'absolute', top: 'calc(24px + env(safe-area-inset-top))', right: 16 }}>{t('parcel.kc')} {l.parcels.map((x) => x.broj).join(', ')}</span>
            <div style={{ width: '100%', aspectRatio: step === 'write' ? '2.2' : '1', maxHeight: step === 'write' ? 170 : 420, margin: '0 auto' }}>
              <ParcelShape geometry={l.geometry} notes={step === 'write' ? [] : l.notes} glow alt={`${l.title}, ${t('parcel.kc')} ${p.broj}`} />
            </div>
          </div>
        )}
      </div>

      {step === 'view' ? (
        <>
          <div className="overlay-body" style={{ gap: 16 }}>
            {l.owner_quote && <p className="big-quote">„{l.owner_quote}”</p>}
            <div className="row" style={{ gap: 10 }}>
              <span className="avatar">{first.charAt(0)}</span>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <b style={{ fontSize: 15 }}>{t('parcel.verifiedShort', { name: l.owner_name })}</b>
                <span className="hint">{t('parcel.verifiedHow', { date: fmtDate(l.verified_at) })}</span>
              </div>
            </div>
            <div className="trust">
              <span><Icon name="clock" size={16} />{l.reply_hours == null ? t('parcel.replyNew') : l.reply_hours <= 24 ? t('parcel.replyHours', { n: l.reply_hours }) : t('parcel.replyDay')}</span>
              {l.confirmed_at && <span><Icon name="check" size={16} />{t('parcel.confirmedAgo', { when: ago(l.confirmed_at, t) })}</span>}
            </div>
            <div className="row between" style={{ gap: 10, alignItems: 'flex-start' }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{l.title}</h2>
              <button className="round-btn white" style={{ width: 40, height: 40, flex: 'none', boxShadow: 'none', background: brand.colors.paper }} aria-label={t('parcel.share')}
                onClick={() => shareListing(l, l.parcels.map((x) => x.broj).join(', '), titleCase(p.ko_name), t)}><Icon name="share" size={18} /></button>
            </div>
            {l.description && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, whiteSpace: 'pre-line', color: '#2B3550' }}>{l.description}</p>}
            <StoryTimeline story={l.story} ownerFirst={first} />
            <DayArc day={l.day} ownerFirst={first} />
            {photos.length > 0 && (
              <div className="sketch">
                <div className="shape"><ParcelShape geometry={l.geometry} notes={l.notes} glow /></div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <b style={{ fontSize: 15 }}>{t('parcel.sketch')}</b>
                  <span className="mono" style={{ fontSize: 12 }}>{t('parcel.kc')} {l.parcels.map((x) => x.broj).join(', ')} · {fmtArea(area)}</span>
                  {l.notes.length > 0 && <span className="hand" style={{ fontSize: 20, color: brand.colors.emberDeep }}>{t('parcel.notes', { n: l.notes.length })}</span>}
                </div>
              </div>
            )}
            <div className="facts">
              <div><div className="k">{t('parcel.area')}</div><div className="v mono">{fmtArea(area)}</div></div>
              <div><div className="k">{t('parcel.use')}</div><div className="v">{p.land_use.length ? p.land_use.map((u) => titleCase(u.name)).join(', ') : '—'}</div></div>
              <div><div className="k">{t('parcel.buildings')}</div><div className="v">{p.buildings.length ? p.buildings.map(titleCase).join(', ') : t('parcel.none')}</div></div>
              <div><div className="k">K.O.</div><div className="v">{titleCase(p.ko_name)}</div></div>
            </div>
            {l.price_history.length > 1 && (
              <div className="price-hist">
                <span className="label">{t('parcel.priceHistory')}</span>
                {l.price_history.map((h, i) => (
                  <div key={i} className="row between"><span className="hint">{fmtDate(h.changed_at)}</span><span className={'mono' + (i === l.price_history.length - 1 ? '' : ' strike')}>{fmtEur(h.price_eur)}</span></div>
                ))}
              </div>
            )}

            <span className="hint">{t('parcel.noAgency')} {t('map.attribution')}.</span>
          </div>
          <div className="cta-bar" style={{ position: 'sticky', bottom: 0, background: brand.colors.white, borderTop: `1px solid ${brand.colors.line}` }}>
            <span style={{ display: 'flex', flexDirection: 'column' }}>
              <span className="price" style={{ fontSize: 20 }}>{fmtEur(l.price_eur)}</span>
              {l.price_history.length > 1 && l.price_history[0].price_eur > l.price_eur && <span className="was">↓ {t('parcel.priceWas', { price: fmtEur(l.price_history[0].price_eur) })}</span>}
            </span>
            <button className="btn btn-ember btn-tall" style={{ flex: 1 }} onClick={() => setStep('write')}>{t('parcel.contact', { name: dative(first) })}</button>
          </div>
        </>
      ) : (
        <div className="overlay-body">
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{t('parcel.contact', { name: dative(first) })}</h2>
          {!me && <div className="error">{t('inquiry.loginFirst')} <Link to="/profil?next=/">{t('auth.login')}</Link></div>}
          <span className="label">{t('inquiry.quick')}</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {quick.map((k) => (
              <button key={k} className="quick" onClick={() => setMsg((m) => (m ? m + '\n' + t(k) : t('inquiry.greeting') + t(k).charAt(0).toLowerCase() + t(k).slice(1)))}>{t(k)}</button>
            ))}
          </div>
          <div className="field">
            <label htmlFor="msg">{t('inquiry.message')}</label>
            <textarea id="msg" rows={5} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={4000} />
          </div>
          <span className="hint">{t('inquiry.private')}</span>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-ember btn-block btn-tall" onClick={send} disabled={busy}>{t('inquiry.send')}</button>
        </div>
      )}
    </section>
  );
}

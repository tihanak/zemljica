import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtArea, locale, useT } from '../i18n';
import { api, type Listing } from '../lib/api';
import { useConfig } from '../lib/config';
import { dealKey, MIN_PRICE, type Deal } from '../lib/deal';
import { isUnit, kindOf, type LandType } from '../lib/land';
import { fromDraft, needsEnergy, type PropertyDraft } from '../lib/property';
import { useSession } from '../lib/session';
import { toast } from '../lib/toast';
import { exchangeDraft, ExchangeFields, fromExchange } from './ExchangeFields';
import { Icon } from './Icon';
import { PhoneCode } from './PhoneCode';
import { PropertyFields } from './PropertyFields';

/**
 * Tko objavljuje: ime kako piše u zemljišnoj knjizi i mobitel. Neprijavljen vlasnik ovdje kodom iz SMS-a
 * otvara račun, pa mu za objavu ne trebaju ni e-mail ni lozinka. `onReady` dobiva ime tek kad je broj potvrđen.
 */
export function OwnerForm({ children, disabled, onReady }: { children?: ReactNode; disabled?: boolean; onReady: (name: string) => Promise<void> }) {
  const t = useT();
  const { me, login } = useSession();
  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const known = me?.display_name.includes(' ') ? me.display_name : '';
  const full = (name ?? known).trim();

  const publish = async () => {
    setBusy(true); setError(null);
    try { await onReady(full); } catch (e: any) { setError(e.message); setBusy(false); }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    if (!/\S{2,}\s+\S{2,}/.test(full)) { setError(t('publish.needName')); return; }
    if (me?.phone) publish(); else setAsking(true);
  };
  const verify = async (code: string) => {
    const r = await api<{ token: string }>('/api/auth/phone/verify', { body: { phone, code, name: full } });
    await login(r.token);
    // broj je potvrđen: ako objava zapne, obrazac se vraća s porukom i ne traži novi kod
    setAsking(false);
    await publish();
  };
  if (asking) return <PhoneCode phone={phone} onCode={verify} onBack={() => setAsking(false)} />;
  return (
    <form className="paint-form" onSubmit={submit}>
      {children}
      <div className="field"><label htmlFor="own-name">{t('publish.name')}</label>
        <input id="own-name" required maxLength={80} autoComplete="name" value={name ?? known} onChange={(e) => setName(e.target.value)} />
        <span className="hint">{t('publish.nameHint')}</span></div>
      {!me?.phone && (
        <div className="field"><label htmlFor="own-phone">{t('publish.phone')}</label>
          <input id="own-phone" type="tel" required autoComplete="tel" placeholder="091 234 5678" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <span className="hint">{t('publish.phoneHint')}</span></div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <button className="btn btn-block" disabled={busy || disabled}>{busy ? t('publish.busy') : t(me?.phone ? 'publish.now' : 'publish.next')}</button>
      <span className="hint">{t('publish.promise')}</span>
    </form>
  );
}

/** Fotografije odabrane prije nego što oglas postoji. */
function PhotoPicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const t = useT();
  const max = useConfig().freePhotos;
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return (
    <div className="field">
      <span className="label">{t('publish.photos')}</span>
      <div className="photo-grid">
        {urls.map((u, i) => (
          <div key={u} className="ph"><img src={u} alt="" />
            <button type="button" aria-label={t('listing.photoRemove')} onClick={() => onChange(files.filter((_, j) => j !== i))}><Icon name="close" size={14} width={2.5} /></button></div>
        ))}
        {files.length < max && (
          <>
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" id="pub-photo" onChange={(e) => { onChange([...files, ...Array.from(e.target.files ?? [])].slice(0, max)); e.target.value = ''; }} />
            <label htmlFor="pub-photo" className="add"><Icon name="camera" size={22} />{t('listing.photoPick')}</label>
          </>
        )}
      </div>
    </div>
  );
}

/** Cijela objava u jednom koraku: cijena, fotografije, ime i mobitel. Sve ostalo vlasnik može dodati kasnije na oglasu. */
export function QuickPublish({ parcels, type, deal, disabled }: { parcels: { id: number; area_m2: number }[]; type: LandType; deal: Deal; disabled?: boolean }) {
  const t = useT();
  const nav = useNavigate();
  const [price, setPrice] = useState('');
  const [prop, setProp] = useState<PropertyDraft>({});
  const [unit, setUnit] = useState('');
  const [swap, setSwap] = useState(() => exchangeDraft());
  const [files, setFiles] = useState<File[]>([]);
  // nacrt ostaje isti ako objava zapne pa vlasnik pokuša ponovno
  const draft = useRef<{ id: string; sent: Set<File> } | null>(null);

  const publish = async (ownerName: string) => {
    const property = fromDraft(prop, type), area = parcels.reduce((s, p) => s + p.area_m2, 0);
    const title = [t(`land.${type}`), property.living_m2 ? fmtArea(property.living_m2) : !isUnit(type) && fmtArea(area)].filter(Boolean).join(', ');
    const body = { title, property, landType: type, unitLabel: isUnit(type) ? unit.trim() : undefined, deal, ...fromExchange(swap, deal), priceEur: Number(price) };
    if (draft.current) await api(`/api/listings/${draft.current.id}`, { method: 'PATCH', body });
    else draft.current = { id: (await api<Listing>('/api/listings', { body: { ...body, kind: kindOf(type), parcelIds: parcels.map((p) => p.id) } })).id, sent: new Set() };
    const d = draft.current;
    let lost = 0;
    for (const f of files) {
      if (d.sent.has(f)) continue;
      const form = new FormData();
      form.append('file', f);
      try { await api(`/api/listings/${d.id}/photos`, { form }); d.sent.add(f); } catch { lost++; }
    }
    await api(`/api/listings/${d.id}/publish`, { body: { ownerName } });
    // oglas bez jedne fotografije i dalje vrijedi, a fotografija se može dodati na oglasu
    if (lost) toast(t('publish.photoLost', { n: lost }));
    nav(`/prodajem/${d.id}?objavljeno=1`, { replace: true });
  };
  const energy = !needsEnergy(type) || !!prop.energy;
  return (
    <OwnerForm onReady={publish} disabled={disabled || Number(price) < MIN_PRICE[deal] || !energy}>
      <div className="field"><label htmlFor="pp">{t(dealKey({ deal, land_type: type }, 'map.priceLabel', 'rent.priceMonth', 'rent.priceYear'))}</label>
        <input id="pp" required inputMode="numeric" autoComplete="off" value={price && Number(price).toLocaleString(locale())} onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 9))} /></div>
      {deal === 'prodaja' && <ExchangeFields value={swap} onChange={setSwap} />}
      <PropertyFields type={type} value={prop} onChange={setProp} unitLabel={unit} onUnitLabel={setUnit} only={['living_m2', 'energy']} />
      <PhotoPicker files={files} onChange={setFiles} />
    </OwnerForm>
  );
}

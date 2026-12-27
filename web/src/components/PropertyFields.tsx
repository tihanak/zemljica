import { useT } from '../i18n';
import type { MessageKey } from '../i18n/hr';
import { isUnit, type LandType } from '../lib/land';
import { areaKey, extrasOf, fieldsOf, isOption, needsEnergy, OPTIONS, propertyText, type Property, type PropertyDraft, type PropertyKey } from '../lib/property';

/** Obrazac s podacima o nekretnini. `only` skraćuje obrazac za brzu objavu s karte. */
export function PropertyFields({ type, value, onChange, unitLabel, onUnitLabel, only }: {
  type: LandType; value: PropertyDraft; onChange: (v: PropertyDraft) => void; unitLabel: string; onUnitLabel: (v: string) => void; only?: PropertyKey[];
}) {
  const t = useT();
  const fields = fieldsOf(type).filter((k) => !only || only.includes(k));
  if (!fields.length) return null;
  const set = (k: PropertyKey, v: string | string[]) => onChange({ ...value, [k]: v });
  return (
    <div className="prop-fields">
      {isUnit(type) && (
        <div className="field wide">
          <label htmlFor="pr-unit">{t('prop.unit')}</label>
          <input id="pr-unit" required maxLength={60} autoComplete="off" placeholder={t('prop.unitPh')} value={unitLabel} onChange={(e) => onUnitLabel(e.target.value)} />
          <span className="hint">{t('prop.unitHint')}</span>
        </div>
      )}
      {fields.filter((k) => k !== 'extras').map((k) => (
        <div key={k} className={'field' + (k === 'energy' ? ' wide' : '')}>
          <label htmlFor={`pr-${k}`}>{t(k === 'living_m2' ? areaKey(type) : (`prop.${k}` as MessageKey))}{k === 'living_m2' && ' (m²)'}{k === 'height_m' && ' (m)'}</label>
          {isOption(k) ? (
            <select id={`pr-${k}`} value={value[k] ?? ''} onChange={(e) => set(k, e.target.value)}>
              <option value="">{t('prop.pick')}</option>
              {OPTIONS[k].map((o) => <option key={o} value={o}>{k === 'energy' && o !== 'izuzeto' ? o : t(`prop.${k}.${o}` as MessageKey)}</option>)}
            </select>
          ) : (
            <input id={`pr-${k}`} inputMode={k === 'floor' ? 'text' : 'decimal'} autoComplete="off" value={(value[k as Exclude<PropertyKey, 'extras'>] as string) ?? ''}
              required={k === 'living_m2' && isUnit(type)} placeholder={k === 'floor' ? t('prop.floorPh') : ''}
              onChange={(e) => set(k, e.target.value.replace(k === 'floor' ? /[^\d-]/g : /[^\d.,]/g, '').slice(0, 9))} />
          )}
          {k === 'energy' && needsEnergy(type) && <span className="hint">{t('prop.energyHint')}</span>}
        </div>
      ))}
      {fields.includes('extras') && (
        <div className="field wide">
          <span className="label">{t('prop.extras')}</span>
          <div className="type-chips">
            {extrasOf(type).map((x) => {
              const on = !!value.extras?.includes(x);
              return <button key={x} type="button" aria-pressed={on} onClick={() => set('extras', on ? value.extras!.filter((y) => y !== x) : [...(value.extras ?? []), x])}>{t(`extra.${x}` as MessageKey)}</button>;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Podaci o nekretnini u oglasu: velike vrijednosti u mreži, a dodaci kao oznake. */
export function PropertyFacts({ type, property: p }: { type: LandType; property: Property }) {
  const t = useT();
  const rows = fieldsOf(type).map((k) => [k, propertyText(p, k, t)] as const).filter((r): r is readonly [PropertyKey, string] => !!r[1]);
  const extras = (p.extras ?? []).filter((x) => extrasOf(type).includes(x));
  if (!rows.length && !extras.length) return null;
  return (
    <section>
      <h2>{t('prop.title')}</h2>
      <div className="facts">
        {rows.map(([k, v]) => <p key={k} className={v.length > 14 ? 'long' : undefined}><b>{v}</b>{t(k === 'living_m2' ? areaKey(type) : (`prop.${k}` as MessageKey)).toLowerCase()}</p>)}
      </div>
      {extras.length > 0 && <div className="chips static">{extras.map((x) => <span key={x}>{t(`extra.${x}` as MessageKey)}</span>)}</div>}
    </section>
  );
}

import { useContext } from 'react';
import { LangContext, type Lang } from '../i18n';

const src = (name: string) => `${import.meta.env.BASE_URL}logo/${name}.svg`;
/** Natpis i slogan po jeziku: "zemljica" ili "Kinland", isto pismo i isti znak. Mjere su iz crteža. */
const ART: Record<Lang, { name: [string, number, number]; slogan: [string, number, number] }> = {
  hr: { name: ['natpis', 338, 92], slogan: ['slogan', 935, 115] },
  en: { name: ['natpis-en', 319, 92], slogan: ['slogan-en', 1083, 128] },
};

/** Znak (šapa od pet uskih čestica), natpis i slogan. Ime čita element koji ga okružuje. */
export function Logo() {
  const { name, slogan } = ART[useContext(LangContext).lang];
  return (
    <>
      <img className="logo-mark" src={src('znak')} alt="" width={46} height={50} />
      <span className="logo-text">
        <img className="logo-name" src={src(name[0])} alt="" width={name[1]} height={name[2]} />
        <img className="logo-slogan" src={src(slogan[0])} alt="" width={slogan[1]} height={slogan[2]} />
      </span>
    </>
  );
}

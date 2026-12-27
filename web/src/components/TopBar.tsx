import { Link } from 'react-router-dom';
import { useContext } from 'react';
import { nameIn } from '../brand';
import { LangContext, useT } from '../i18n';
import { Icon } from './Icon';
import { LangSwitch } from './LangSwitch';
import { Logo } from './Logo';
import { BackButton, useBack } from './BackBar';

/** Tamno zaglavlje s logom, jezikom, tražilicom i profilom, isto na svim zaslonima. Ispod njega je "Natrag", osim na karti (`onMap`). */
export function TopBar({ onMap = false }: { onMap?: boolean }) {
  const t = useT();
  const back = useBack();
  const id = nameIn(useContext(LangContext).lang);
  return (
    <div className="topwrap">
    <header className="topbar">
      <Link to="/" className="logo" aria-label={`${id.name}. ${id.slogan}`}><Logo /></Link>
      <nav className="topbar-tools" aria-label={t('nav.tools')}>
        <LangSwitch />
        {/* karta ima svoje istaknuto polje za pretragu */}
        {!onMap && <Link to="/?trazi=1" aria-label={t('map.search')}><Icon name="search" size={26} /></Link>}
        <Link to="/profil" aria-label={t('nav.profile')}><Icon name="user" size={26} /></Link>
      </nav>
    </header>
    {!onMap && <div className="backbar"><BackButton onClick={back} /></div>}
    </div>
  );
}

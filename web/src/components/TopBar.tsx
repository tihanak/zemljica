import { Link } from 'react-router-dom';
import { brand } from '../brand';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { Logo } from './Logo';

/** Tamno zaglavlje s logom, tražilicom i profilom, isto na svim zaslonima. */
export function TopBar() {
  const t = useT();
  return (
    <header className="topbar">
      <Link to="/" className="logo" aria-label={`${brand.name} ${brand.byline}. ${brand.slogan}`}><Logo /></Link>
      <nav className="topbar-tools" aria-label={t('nav.tools')}>
        <Link to="/?trazi=1" aria-label={t('map.search')}><Icon name="search" size={26} /></Link>
        <Link to="/profil" aria-label={t('nav.profile')}><Icon name="user" size={26} /></Link>
      </nav>
    </header>
  );
}

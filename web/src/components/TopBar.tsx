import { Link } from 'react-router-dom';
import { brand } from '../brand';
import { useT } from '../i18n';
import { Icon } from './Icon';

/** Znak: četiri čestice, svaka u boji svoje zemlje. */
export function Mark({ size = 34 }: { size?: number }) {
  const L = brand.land;
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <path fill={L.maslinik.color} d="M1 6 16 1l-2 14L3 18Z" />
      <path fill={L.oranica.color} d="M18 1 33 5l-3 13-14-3Z" />
      <path fill={L.kuca.color} d="M3 20l11-3 3 15-11-3Z" />
      <path fill={brand.colors.sea} d="M16 17l14 3-3 11-8 2Z" />
    </svg>
  );
}

/** Tamno zaglavlje s logom, tražilicom i profilom, isto na svim zaslonima. */
export function TopBar() {
  const t = useT();
  return (
    <header className="topbar">
      <Link to="/" className="logo" aria-label={`${brand.name} ${brand.byline}`}><Mark /><span>{brand.name}</span><small>{brand.byline}</small></Link>
      <nav className="topbar-tools" aria-label={t('nav.tools')}>
        <Link to="/?trazi=1" aria-label={t('map.search')}><Icon name="search" size={26} /></Link>
        <Link to="/profil" aria-label={t('nav.profile')}><Icon name="user" size={26} /></Link>
      </nav>
    </header>
  );
}

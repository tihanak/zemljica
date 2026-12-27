import { useLocation, useNavigate } from 'react-router-dom';
import { useT } from '../i18n';
import { DEMO } from '../lib/api';
import { Icon } from './Icon';

/** Ima li se kamo vratiti unutar aplikacije (React Router broji korake u history.state.idx). */
export const canGoBack = () => (window.history.state?.idx ?? 0) > 0;
/** Prethodno mjesto, a ako je zaslon otvoren izravno poveznicom, karta. */
export function useBack() {
  const nav = useNavigate();
  const { key } = useLocation();
  // pregled ne dira adresu preglednika, pa ondje korak postoji čim zaslon nije početni
  const inner = DEMO && key !== 'default';
  return () => (canGoBack() || inner ? nav(-1) : nav('/'));
}

export function BackButton({ onClick, label }: { onClick: () => void; label?: string }) {
  const t = useT();
  return <button type="button" className="back-link" onClick={onClick}><Icon name="back" size={20} />{label ?? t('common.back')}</button>;
}

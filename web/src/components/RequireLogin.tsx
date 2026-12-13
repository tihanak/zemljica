import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSession } from '../lib/session';
import { useT } from '../i18n';

export function RequireLogin({ children }: { children: ReactNode }) {
  const { me, loading } = useSession();
  const loc = useLocation();
  const t = useT();
  if (loading) return <div className="page"><div className="page-inner"><p>{t('common.loading')}</p></div></div>;
  if (!me) return <Navigate to={`/profil?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken, type Me } from './api';
import { clearLocal, localSaved } from './localSaved';

interface Session { me: Me | null; loading: boolean; refresh: () => Promise<void>; login: (token: string) => Promise<void>; logout: () => void }
const Ctx = createContext<Session>(null as any);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    if (!getToken()) { setMe(null); setLoading(false); return; }
    try { setMe(await api<Me>('/api/me')); } catch { setMe(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30000); // nepročitane poruke
    return () => clearInterval(t);
  }, [refresh]);
  const login = async (token: string) => {
    setToken(token);
    // čestice spremljene u pregledniku prije prijave prelaze na račun
    const ids = localSaved();
    if (ids.length) await api('/api/favorites/sync', { body: { ids } }).then(clearLocal).catch(() => {});
    await refresh();
  };
  const logout = () => { setToken(null); setMe(null); };
  return <Ctx.Provider value={{ me, loading, refresh, login, logout }}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);

/**
 * Spremljene čestice prije prijave (prema Ivanovoj Zemljici): čuvaju se u pregledniku,
 * a nakon prijave se spajaju s računom (POST /api/favorites/sync).
 */
const KEY = 'zemljica.saved.local';

export function localSaved(): number[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown[]).filter((x): x is number => typeof x === 'number'); } catch { return []; }
}
function write(ids: number[]) { try { if (ids.length) localStorage.setItem(KEY, JSON.stringify(ids)); else localStorage.removeItem(KEY); } catch { /* bez spremanja */ } }
export function toggleLocal(id: number): boolean {
  const ids = localSaved();
  const on = !ids.includes(id);
  write(on ? [...ids, id].slice(-500) : ids.filter((x) => x !== id));
  return on;
}
export const clearLocal = () => write([]);

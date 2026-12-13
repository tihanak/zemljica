import { useEffect, useState } from 'react';

type Listener = (msg: string) => void;
const listeners = new Set<Listener>();

/** Kratka poruka na dnu ekrana (npr. "Poveznica je kopirana"). */
export function toast(msg: string) { listeners.forEach((l) => l(msg)); }

export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const l: Listener = (m) => { setMsg(m); clearTimeout(timer); timer = window.setTimeout(() => setMsg(null), 3800); };
    listeners.add(l);
    return () => { listeners.delete(l); clearTimeout(timer); };
  }, []);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}

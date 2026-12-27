import { HttpError } from './errors.js';

// jednostavno ograničenje pokušaja po ključu (u memoriji poslužitelja)
const hits = new Map<string, number[]>();
export function limit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new HttpError(429, 'Previše pokušaja. Pokušaj ponovno kasnije.');
  list.push(now);
  hits.set(key, list);
}

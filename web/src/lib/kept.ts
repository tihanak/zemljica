import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const kept = new Map<string, unknown>();

/** Kao useState, ali vrijednost preživi zatvaranje zaslona: "natrag" u pretragu ne gubi filtre ni rezultate. `force` ima prednost pred sačuvanim. */
export function useKept<T>(key: string, init: T, force?: T): [T, Dispatch<SetStateAction<T>>] {
  const [v, set] = useState<T>(() => force ?? (kept.has(key) ? (kept.get(key) as T) : init));
  useEffect(() => { kept.set(key, v); }, [key, v]);
  return [v, set];
}
export const keep = (key: string, v: unknown) => { kept.set(key, v); };

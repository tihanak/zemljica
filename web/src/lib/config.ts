import { useEffect, useState } from 'react';
import { api, type AppConfig } from './api';

const DEFAULT: AppConfig = { subscriptionsEnabled: false, subscriptionPriceEur: 0, freePhotos: 10, buildingZoneWms: '', confirmDays: 30 };
let cached: Promise<AppConfig> | null = null;

/** Postavke s poslužitelja (pretplata, broj fotografija, sloj građevinskog područja). */
export function useConfig() {
  const [c, setC] = useState<AppConfig>(DEFAULT);
  useEffect(() => {
    cached ??= api<AppConfig>('/api/config').catch(() => { cached = null; return DEFAULT; });
    cached.then(setC);
  }, []);
  return c;
}

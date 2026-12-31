/** Solarni paneli: proizvodnja prema objavljenim vrijednostima PVGIS-a i obračun viška. */
import { describe, expect, it } from 'vitest';
import { climateAt } from '../src/lib/weather.js';
import { ENERGY_PRICE, GRID_PRICE, payback, selfShare, yieldPerKw } from '../../web/src/lib/solar.js';

const year = (lat: number, lng: number, h: number, roof: 'S' | 'SE' | 'E' | 'N' = 'S') => {
  const c = climateAt(lat, lng, h)!;
  return yieldPerKw(c.radiation, c.months.map((m) => m.mean), lat, roof).reduce((s, x) => s + x, 0);
};
describe('solarni paneli', () => {
  it.each([['Zagreb', 45.8, 16, 120, 1229], ['Šibenik', 43.74, 15.9, 50, 1506], ['Hvar', 43.17, 16.44, 40, 1493], ['Delnice', 45.4, 14.8, 700, 1133]])('%s je unutar 6 %% od PVGIS-a', (_, lat, lng, h, pvgis) => {
    expect(Math.abs(year(lat, lng, h) / pvgis - 1)).toBeLessThan(0.06);
  });
  it('jug daje najviše, sjever najmanje', () => {
    const v = (['S', 'SE', 'E', 'N'] as const).map((r) => year(46.3, 16.33, 172, r));
    expect(v).toEqual([...v].sort((a, b) => b - a));
  });
  it('ušteda: vlastita struja po punoj cijeni, višak najviše 90 % cijene energije i manje kad se preda više nego preuzme', () => {
    const p = payback(Array(12).fill(100), 4, 4000); // 400 kWh na mjesec, potrošnja 333
    expect(selfShare(4, 4000)).toBeCloseTo(0.3);
    expect(p.own).toBeCloseTo(12 * 120);
    expect(p.sold).toBeCloseTo(12 * 280);
    const bought = 4000 / 12 - 120;
    expect(p.saving).toBeCloseTo(12 * (120 * GRID_PRICE + 280 * 0.9 * ENERGY_PRICE * (bought / 280)));
    expect(p.years[0]).toBeLessThan(p.years[1]);
  });
});

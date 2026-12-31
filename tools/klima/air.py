"""Prosjek kvalitete zraka 2024.–2026. (CAMS Europe, 0,1°): raw_air.npz. Redovi idu od sjevera (71,95°) prema jugu."""
import numpy as np, time, sys
from concurrent.futures import ThreadPoolExecutor
from omr import read
S, E = 473352, int(np.floor((np.datetime64('2026-12-29') - np.datetime64('1970-01-01')) / np.timedelta64(1, 'h')))  # 2024-01-01
N, J0 = round((71.95 - 46.65) * 10), round((13.35 + 24.95) * 10)   # 46,65 → 42,25 N; 13,35 → 19,55 E
def one(v, k):
    a, _ = read(f'data/cams_europe/{v}/chunk_{k}.om', (slice(N, N + 45), slice(J0, J0 + 63), slice(max(0, S - k * 193), min(193, E - k * 193))))
    return np.nansum(a, -1), np.isfinite(a).sum(-1)
if __name__ == '__main__':
    assert np.datetime64('1970-01-01') + np.timedelta64(S, 'h') == np.datetime64('2024-01-01T00'); out = {}
    for v in ('pm2_5', 'pm10', 'nitrogen_dioxide'):
        t = time.time()
        with ThreadPoolExecutor(24) as ex: r = list(ex.map(lambda k: one(v, k), range(S // 193, (E - 1) // 193 + 1)))
        n = sum(x[1] for x in r); out[v] = sum(x[0] for x in r) / n
        print(v, round(time.time() - t), 's', n.min() / (E - S), out[v].min(), out[v].max(), flush=True)
    np.savez_compressed('raw_air.npz', **out)
    for n, la, lo in [('Zagreb', 45.8, 16.0), ('Varaždin', 46.3, 16.33), ('Sisak', 45.48, 16.37), ('Osijek', 45.55, 18.7), ('Split', 43.51, 16.45), ('Gospić', 44.55, 15.37), ('Rijeka', 45.33, 14.44), ('Mljet', 42.75, 17.5)]:
        i, j = round((46.65 - la) * 10), round((lo - 13.35) * 10); print(n, [round(float(out[v][i, j]), 1) for v in out])

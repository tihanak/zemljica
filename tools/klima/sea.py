"""Temperatura mora po mjesecima, 2023.–2026. (Copernicus Marine, 1/12°, korak 6 h): raw_sea.npz. Dulji niz nije u javnom spremištu."""
import numpy as np, sys
from concurrent.futures import ThreadPoolExecutor
from omr import read
V, STEP, N = 'data/meteofrance_sea_surface_temperature/sea_surface_temperature', 6, 60   # 60 koraka po 6 h u datoteci
LA, LO = slice(1464, 1513), slice(2321, 2388)      # 42,0 → 46,0 N; 13,42 → 18,92 E (mreža počinje na 80 S, 180 W)
A, B = (int((np.datetime64(d) - np.datetime64('1970-01-01')) / np.timedelta64(STEP, 'h')) for d in ('2023-01-01', sys.argv[1]))
def one(k):
    a, b = max(0, A - k * N), min(N, B - k * N)
    return read(f'{V}/chunk_{k}.om', (LA, LO, slice(a, b)))[0], np.arange(k * N + a, k * N + b)
if __name__ == '__main__':
    with ThreadPoolExecutor(12) as ex: r = list(ex.map(one, range(A // N, (B - 1) // N + 1)))
    x = np.concatenate([p[0] for p in r], 2); t = np.concatenate([p[1] for p in r])
    m = (np.datetime64('1970-01-01T00') + t * np.timedelta64(STEP, 'h')).astype('datetime64[M]').astype(int) % 12
    out = np.stack([np.nanmean(x[..., m == k], -1) for k in range(12)], -1)
    np.savez_compressed('raw_sea.npz', sea=out); print(out.shape, np.isfinite(out[..., 0]).sum(), 'udio podataka', np.isfinite(x).any((0, 1)).mean())
    for n, la, lo in [('Rovinj', 45.08, 13.6), ('Rijeka', 45.3, 14.4), ('Split', 43.45, 16.4), ('Dubrovnik', 42.6, 18.1)]:
        i, j = round((la + 80) * 12) - LA.start, round((lo + 180) * 12) - LO.start; print(n, out[i, j].round(1))

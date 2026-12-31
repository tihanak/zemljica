"""
Klima Hrvatske iz ERA5-Land i ERA5 (Copernicus), 1996.–2025., za aplikaciju zemljica.
Piše raw_<što>.npz, a pack.py ih slaže. Upute: README.md. Pokretanje: python climate.py temp|tref|rain|sun|wind
"""
import sys, json, time, datetime as dt
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from omr import read
Y0, Y1 = 1996, 2025
OFF = [-4, -2, 0, 2, 4]              # pomaci temperature (°C) za razliku visine čestice i ćelije modela
LAT0, LAT1, LON0, LON1 = 42.3, 46.6, 13.4, 19.5
HERE = dt.datetime(1970, 1, 1)
hours = lambda y: int((dt.datetime(y, 1, 1) - HERE).total_seconds() // 3600)

def box(res):
    n = round(1 / res)
    a = lambda x, o: int(round((x + o) * n))
    return slice(a(LAT0, 90), a(LAT1, 90) + 1), slice(a(LON0, 180), a(LON1, 180) + 1)

def year(ds, var, y, res):
    """Sat po sat za godinu y, zona UTC+1 (dan po srednjoeuropskom vremenu)."""
    la, lo = box(res); p = f'data/{ds}/{var}/'
    n = hours(y + 1) - hours(y)
    if y <= 2021:
        a, _ = read(f'{p}year_{y}.om', (la, lo, slice(0, n)))
    else:
        s, e, parts = hours(y), hours(y + 1), []
        for k in range(s // 504, (e - 1) // 504 + 1):
            parts.append(read(f'{p}chunk_{k}.om', (la, lo, slice(max(s, k * 504) - k * 504, min(e, (k + 1) * 504) - k * 504)))[0])
        a = np.concatenate(parts, axis=2)
    a = np.roll(a, 1, axis=2); a[..., 0] = a[..., 1]
    assert a.shape[2] == n, (var, y, a.shape, n)
    return a

def months(y): 
    d0 = dt.date(y, 1, 1); nd = (dt.date(y + 1, 1, 1) - d0).days
    return np.array([(d0 + dt.timedelta(i)).month - 1 for i in range(nd)]), nd
def by_month(x, m): return np.stack([x[..., m == k].sum(-1) for k in range(12)], -1)
def mean_month(x, m): return np.stack([x[..., m == k].mean(-1) for k in range(12)], -1)
def daily(a): return a.reshape(*a.shape[:2], -1, 24)

def temp(y):
    a = year('copernicus_era5_land', 'temperature_2m', y, .1); m, nd = months(y); d = daily(a)
    mean, mx, mn = d.mean(-1), d.max(-1), d.min(-1)
    r = dict(tmean=mean_month(mean, m), tmax=mean_month(mx, m), tmin=mean_month(mn, m))
    seas = (m >= 3) & (m <= 9); half = nd // 2 + 14  # granica proljeće/jesen: sredina srpnja
    idx = np.arange(nd)
    fr, hot, gdd, last, first = [], [], [], [], []
    for o in OFF:
        f = mn + o < 0
        fr.append(f.sum(-1)); hot.append((mx + o >= 30).sum(-1))
        gdd.append(np.clip(mean[..., seas] + o - 10, 0, None).sum(-1))
        last.append(np.where(f & (idx < half), idx, -1).max(-1))            # -1 = bez mraza
        first.append(np.where(f & (idx >= half), idx, 999).min(-1))
    for k, v in dict(frost=fr, hot=hot, gdd=gdd, last=last, first=first).items(): r[k] = np.stack(v, -1)
    r['frostm'] = by_month((mn < 0).astype(float), m)
    return r
def tmean_only(y): return dict(tref=np.nanmean(year('copernicus_era5_land', 'temperature_2m', y, .1), axis=-1))
def rain(y):
    d = daily(year('copernicus_era5', 'precipitation', y, .25)).sum(-1); m, _ = months(y)
    return dict(prec=by_month(d, m), wet=by_month((d >= 1).astype(float), m))
def sun(y):
    """Osunčanost po Ångströmu (FAO-56): n/N = (H/H0 − 0,25) / 0,50."""
    d = daily(year('copernicus_era5', 'shortwave_radiation', y, .25)).sum(-1) * 3600 / 1e6  # MJ/m² na dan
    m, nd = months(y); J = np.arange(1, nd + 1); lat = np.radians(np.arange(d.shape[0]) * .25 + box(.25)[0].start / 4 - 90)[:, None]
    dr = 1 + .033 * np.cos(2 * np.pi * J / 365); de = .409 * np.sin(2 * np.pi * J / 365 - 1.39)
    ws = np.arccos(-np.tan(lat) * np.tan(de))
    H0 = 24 * 60 / np.pi * .082 * dr * (ws * np.sin(lat) * np.sin(de) + np.cos(lat) * np.cos(de) * np.sin(ws)); N = 24 / np.pi * ws
    f = np.clip((d / H0[:, None, :] - .25) / .5, 0, 1)
    return dict(sunh=by_month(f * N[:, None, :], m), sunny=by_month((f >= .6).astype(float), m), dull=by_month((f < .2).astype(float), m), rad=by_month(d, m) / 3.6)
def wind(y):
    u, v = (year('copernicus_era5', n, y, .25) for n in ('wind_u_component_10m', 'wind_v_component_10m'))
    s = np.hypot(u, v); dirs = (np.degrees(np.arctan2(-u, -v)) + 360) % 360; k = np.round(dirs / 45).astype(int) % 8
    ok = s >= 1
    return dict(wind=mean_month(daily(s).mean(-1), months(y)[0]), rose=np.stack([((k == i) & ok).mean(-1) for i in range(8)], -1))

def run(fn, ys, w):
    t = time.time()
    with ThreadPoolExecutor(w) as ex: rs = list(ex.map(fn, ys))
    print(fn.__name__, round(time.time() - t), 's', flush=True)
    return {k: np.stack([r[k] for r in rs]) for k in rs[0]}
if __name__ == '__main__':
    what = sys.argv[1]; Y = range(Y0, Y1 + 1)
    jobs = dict(temp=(temp, Y), tref=(tmean_only, range(1961, 1991)), rain=(rain, Y), sun=(sun, Y), wind=(wind, Y))
    fn, ys = jobs[what]; np.savez_compressed(f'raw_{what}.npz', **run(fn, ys, 10 if what != 'wind' else 5))

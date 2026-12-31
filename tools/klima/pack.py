"""Slaže api/data/climate-hr.json iz raw_*.npz: samo ćelije koje dodiruju Hrvatsku."""
import gzip, sys, json, numpy as np
from climate import box
from omr import read
T, R, S, W = (dict(np.load(f'raw_{k}.npz')) for k in ('temp', 'rain', 'sun', 'wind'))
FI, SEA = dict(np.load('raw_fire.npz')), np.load('raw_sea.npz')['sea']
ref = np.nanmean(np.load('raw_tref.npz')['tref'], 0); Q = dict(np.load('raw_air.npz'))
H, _ = read('data/copernicus_era5_land/static/HSURF.om', box(.1))
# --- granica Hrvatske (Natural Earth 1:10m, javno dobro) iz TopoJSON-a
tj = json.load(open(sys.argv[2])); sc, tr = tj['transform']['scale'], tj['transform']['translate']
arcs = [np.cumsum(np.array(a), 0) * sc + tr for a in tj['arcs']]
g = next(x for x in tj['objects']['countries']['geometries'] if x['properties']['name'] == 'Croatia')
ring = lambda r: np.concatenate([arcs[i] if i >= 0 else arcs[~i][::-1] for i in r])
rings = [ring(p[0]) for p in (g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']])]
def near(lat, lon, d):
    """Je li točka u Hrvatskoj ili bliže od d stupnjeva granici/obali."""
    hit = False
    for r in rings:
        if np.min(np.hypot((r[:, 0] - lon) * .71, r[:, 1] - lat)) < d: return True
        x, y = r[:, 0], r[:, 1]; x2, y2 = np.roll(x, 1), np.roll(y, 1)
        c = (y > lat) != (y2 > lat)
        if (np.sum(lon < (x2[c] - x[c]) * (lat - y[c]) / (y2[c] - y[c]) + x[c]) % 2): hit = not hit
    return hit
i1 = lambda a: [int(round(float(v))) for v in a]
i10 = lambda a: i1(np.asarray(a) * 10)
def grid(res, fn, shape, pad):
    b = box(res); n = round(1 / res); la0, lo0 = b[0].start / n - 90, b[1].start / n - 180; cells = {}
    for i in range(shape[0]):
        for j in range(shape[1]):
            if near(la0 + i * res, lo0 + j * res, pad):
                c = fn(i, j)
                if c: cells[f'{i},{j}'] = c
    return dict(res=res, lat0=round(la0, 3), lon0=round(lo0, 3), cells=cells)
sea = np.isnan(T['tmean'][0, :, :, 0])
def landcell(i, j):
    if sea[i, j]: return None
    nb = sea[max(0, i - 1):i + 2, max(0, j - 1):j + 2]
    med = lambda k, none: [None if (v := float(np.median(T[k][:, i, j, o]))) in (none,) or v < 0 or v > 366 else int(v) for o in range(5)]
    late = lambda: [None if (v := float(np.percentile(T['last'][:, i, j, o], 90))) < 0 else int(v) for o in range(5)]
    return dict(e=int(round(float(H[i, j]))), c=int(nb.any()), m=i10(T['tmean'][:, i, j].mean(0)), x=i10(T['tmax'][:, i, j].mean(0)), n=i10(T['tmin'][:, i, j].mean(0)),
        f=i1(T['frost'][:, i, j].mean(0)), h=i1(T['hot'][:, i, j].mean(0)), g=i1(T['gdd'][:, i, j].mean(0)),
        l=med('last', -1), z=late(), a=med('first', 999), w=int(round(float((T['tmean'][:, i, j].mean() - ref[i, j]) * 10))),
        d=i10(FI['high'][:, i, j].mean(0)), t=int(round(float(FI['very'][:, i, j].mean(0).sum()))))
# --- osunčanost: model je u gorju previše vedar, pa se prostorna razlika ispravlja prema postajama DHMZ-a (godišnji sati, 1971.–2000.)
ST = [(44.55,15.37,1971),(44.53,14.47,2555),(45.26,15.22,1898),(45.59,14.63,1679),(45.24,13.94,2008),(45.33,14.44,2190),(45.08,13.64,2409),(44.81,14.98,2081),(42.64,18.09,2665),(43.17,16.44,2738),(44.04,16.21,2409),(43.51,16.43,2628),(44.13,15.21,2555),(46.05,17.07,2044),(46.03,16.55,1898),(45.55,18.69,1898),(45.5,16.37,1898),(45.16,18.0,1898),(46.31,16.34,2008),(45.82,16.03,1898)]
b = box(.25); LA, LO = b[0].start / 4 - 90, b[1].start / 4 - 180
su = S['sunh'].mean(0); q = lambda la, lo: (round((la - LA) * 4), round((lo - LO) * 4))
ratio = np.array([o / su[q(la, lo)].sum() for la, lo, o in ST]); ratio /= np.median(ratio)
print('ispravak', ratio.round(2))
def corr(la, lo):
    d = np.array([np.hypot(a - la, (o - lo) * .71) for a, o, _ in ST]); w = 1 / (d + .15) ** 2; return float((w * ratio).sum() / w.sum())
rad = S['rad'].mean(0); J = np.arange(1, 366); mon = np.array([(np.datetime64("2025-01-01") + np.timedelta64(int(x) - 1, "D")).astype('datetime64[M]').astype(int) % 12 for x in J])
def slope(lat):
    """Koliko kWh/m² nosi jedan sat sunca (Ångström: 0,5 · H0 / N), po mjesecima."""
    la = np.radians(lat); dr = 1 + .033 * np.cos(2 * np.pi * J / 365); de = .409 * np.sin(2 * np.pi * J / 365 - 1.39); ws = np.arccos(-np.tan(la) * np.tan(de))
    H0 = 24 * 60 / np.pi * .082 * dr * (ws * np.sin(la) * np.sin(de) + np.cos(la) * np.cos(de) * np.sin(ws)) / 3.6
    return np.array([(.5 * H0 / (24 / np.pi * ws))[mon == m].mean() for m in range(12)])
def era(i, j):
    k = corr(LA + i * .25, LO + j * .25); r = W['rose'][:, i, j].mean(0)
    return dict(s=i1(rad[i, j] + slope(LA + i * .25) * su[i, j] * (k - 1)), p=i1(R['prec'][:, i, j].mean(0)), r=i10(R['wet'][:, i, j].mean(0)), u=i1(su[i, j] * k), q=i10(S['sunny'][:, i, j].mean(0) * k), v=i10(W['wind'][:, i, j].mean(0)), o=i1(r / r.sum() * 100))
# kvaliteta zraka: redovi idu od sjevera
def aq(i, j): return i10([Q[k][44 - i, j] for k in ('pm2_5', 'pm10', 'nitrogen_dioxide')])
air = dict(res=.1, lat0=42.25, lon0=13.35, cells={f'{i},{j}': aq(i, j) for i in range(45) for j in range(63) if near(42.25 + i * .1, 13.35 + j * .1, .1)})
# more: samo ćelije uz našu obalu (do 0,35° od granice)
more = dict(res=1 / 12, lat0=42.0, lon0=2321 / 12 - 180, cells={f'{i},{j}': i10(SEA[i, j]) for i in range(SEA.shape[0]) for j in range(SEA.shape[1]) if np.isfinite(SEA[i, j]).all() and near(42 + i / 12, 2321 / 12 - 180 + j / 12, .35)})
out = dict(period=[1996, 2025], ref=[1961, 1990], offsets=[-4, -2, 0, 2, 4], land=grid(.1, landcell, H.shape, .1), sky=grid(.25, era, su.shape[:2], .27), dust=air, dustPeriod=[2024, 2026], sea=more, seaPeriod=[2023, 2026])
s = json.dumps(out, separators=(',', ':')); open(sys.argv[1], 'w').write(s); print(len(s), len(out['land']['cells']), len(out['sky']['cells']))
# raslinje oko čestice (cover.py): 0,005°, udio u koracima od 5 %, prvo šuma i grmlje pa trava; izvan Hrvatske 0
C = np.load('raw_cover.npz'); ny, nx = C['wood'].shape[0] // 2, C['wood'].shape[1] // 2
keep = np.repeat(np.repeat([[near(42.25 + (i + .5) * .05, 13.25 + (j + .5) * .05, .05) for j in range(nx // 10)] for i in range(ny // 10)], 10, 0), 10, 1)
layers = [(np.round(C[k].reshape(ny, 2, nx, 2).mean((1, 3)) / 5) * keep).astype('uint8').tobytes() for k in ('wood', 'grass')]
z = gzip.compress(b''.join(layers), 9, mtime=0); open(sys.argv[1].replace('climate-hr.json', 'cover-hr.bin.gz'), 'wb').write(z); print('raslinje', ny, nx, len(z))
for n, la, lo in [('Varaždin', 46.3, 16.3), ('Gospić', 44.5, 15.4), ('Split', 43.6, 16.4), ('Osijek',45.5,18.7)]:
    g = out['land']; c = g['cells'][f"{round((la - g['lat0']) * 10)},{round((lo - g['lon0']) * 10)}"]; a = out['sky']['cells'][f'{q(la, lo)[0]},{q(la, lo)[1]}']; print(n, c, a, sum(a['u']), sum(a['q']) / 10)

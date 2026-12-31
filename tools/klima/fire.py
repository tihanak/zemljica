"""
Vremenska opasnost od požara 1996.–2025.: kanadski indeks FWI (Van Wagner i Pickett, 1985) u 12 h (UTC+1).
Temperatura i vlaga su iz ERA5-Land (0,1°, samo kopno, jer ERA5 uz obalu miješa more), vjetar i oborina iz najbliže ćelije ERA5.
Isti indeks i razrede koristi europski sustav EFFIS: visoka od 21,3, vrlo visoka od 38. Piše raw_fire.npz.
"""
import numpy as np, sys
from concurrent.futures import ThreadPoolExecutor
from climate import year, months, by_month, box, Y0, Y1
LE = [6.5, 7.5, 9, 12.8, 13.9, 13.9, 12.4, 10.9, 9.4, 8, 7, 6]; LF = [-1.6, -1.6, -1.6, .9, 3.8, 5.8, 6.4, 5, 2.4, .4, -1.6, -1.6]

def fwi(T, H, W, R, mon):
    """T °C, H %, W km/h u podne, R mm u 24 h do podneva; vrijeme je zadnja os."""
    s = T.shape[:-1]; F, P, D = np.full(s, 85.), np.full(s, 6.), np.full(s, 15.); out = np.zeros(T.shape)
    for d in range(T.shape[-1]):
        t, h, w, r, k = T[..., d], np.clip(H[..., d], 1, 100), W[..., d], R[..., d], mon[d]
        # FFMC: sitno gorivo
        m = 147.2 * (101 - F) / (59.5 + F); rf = np.maximum(r - .5, 1e-9)
        wet = m + 42.5 * rf * np.exp(-100 / (251 - m)) * (1 - np.exp(-6.93 / rf)) + np.where(m > 150, .0015 * (m - 150) ** 2 * np.sqrt(rf), 0)
        m = np.where(r > .5, np.minimum(wet, 250), m)
        ed = .942 * h ** .679 + 11 * np.exp((h - 100) / 10) + .18 * (21.1 - t) * (1 - np.exp(-.115 * h))
        ew = .618 * h ** .753 + 10 * np.exp((h - 100) / 10) + .18 * (21.1 - t) * (1 - np.exp(-.115 * h))
        q = lambda x: (.424 * (1 - x ** 1.7) + .0694 * np.sqrt(w) * (1 - x ** 8)) * .581 * np.exp(.0365 * t)
        m = np.where(m > ed, ed + (m - ed) * 10 ** -q(h / 100), np.where(m < ew, ew - (ew - m) * 10 ** -q((100 - h) / 100), m))
        F = 59.5 * (250 - m) / (147.2 + m)
        # DMC: rastresiti sloj
        re = np.maximum(.92 * r - 1.27, 0); mo = 20 + np.exp(5.6348 - P / 43.43)
        b = np.where(P <= 33, 100 / (.5 + .3 * P), np.where(P <= 65, 14 - 1.3 * np.log(np.maximum(P, 1e-9)), 6.2 * np.log(np.maximum(P, 1e-9)) - 17.2))
        pr = np.maximum(244.72 - 43.43 * np.log(mo + 1000 * re / (48.77 + b * re) - 20), 0)
        P = np.where(r > 1.5, pr, P) + 1.894 * (np.maximum(t, -1.1) + 1.1) * (100 - h) * LE[k] * 1e-4
        # DC: duboka suša
        rd = np.maximum(.83 * r - 1.27, 0); dr = np.maximum(D - 400 * np.log(1 + 3.937 * rd / (800 * np.exp(-D / 400))), 0)
        D = np.where(r > 2.8, dr, D) + np.maximum(.36 * (np.maximum(t, -2.8) + 2.8) + LF[k], 0) / 2
        # ISI, BUI, FWI
        mf = 147.2 * (101 - F) / (59.5 + F); isi = .208 * np.exp(.05039 * w) * 91.9 * np.exp(-.1386 * mf) * (1 + mf ** 5.31 / 4.93e7)
        x = np.maximum(P + .4 * D, 1e-9)
        bui = np.maximum(np.where(P <= .4 * D, .8 * P * D / x, P - (1 - .8 * D / x) * (.92 + (.0114 * P) ** 1.7)), 0)
        B = .1 * isi * np.where(bui <= 80, .626 * bui ** .809 + 2, 1000 / (25 + 108.64 * np.exp(-.023 * bui)))
        out[..., d] = np.where(B <= 1, B, np.exp(2.72 * (.434 * np.log(np.maximum(B, 1.0001))) ** .647))
    return out

def near(a):
    """0,25° → najbliža ćelija mreže 0,1°."""
    f, c = box(.1), box(.25)
    ix = lambda k: np.clip(np.round((np.arange(f[k].start, f[k].stop) / 10 * 4) - c[k].start).astype(int), 0, a.shape[k] - 1)
    return a[ix(0)][:, ix(1)]
def one(y):
    g = lambda v: near(year('copernicus_era5', v, y, .25))
    land = lambda v: year('copernicus_era5_land', v, y, .1)
    noon = lambda a: a.reshape(*a.shape[:2], -1, 24)[..., 12]
    T, Td, u, v = noon(land('temperature_2m')), noon(land('dew_point_2m')), noon(g('wind_u_component_10m')), noon(g('wind_v_component_10m'))
    es = lambda t: np.exp(17.625 * t / (243.04 + t)); p = g('precipitation')
    p = np.concatenate([np.zeros((*p.shape[:2], 11)), p], 2)[..., :p.shape[2]]     # 24 h zaključno s podnevom
    R = p.reshape(*p.shape[:2], -1, 24).sum(-1); m, _ = months(y)
    f = fwi(T, 100 * es(Td) / es(T), np.hypot(u, v) * 3.6, R, m)
    return by_month((f >= 21.3).astype(float), m), by_month((f >= 38).astype(float), m)
if __name__ == '__main__':
    # provjera na objavljenom primjeru: 13. 4., 17 °C, 42 %, 25 km/h, 0 mm → FWI 10,1
    assert abs(fwi(*(np.array([[x]]) for x in (17., 42., 25., 0.)), [3])[0, 0] - 10.1) < .1
    ys = range(Y0, Y1 + 1) if len(sys.argv) < 2 else [int(sys.argv[1])]
    with ThreadPoolExecutor(5) as ex: r = list(ex.map(one, ys))
    hi, vh = (np.stack([x[i] for x in r]) for i in (0, 1)); np.savez_compressed('raw_fire.npz', high=hi, very=vh)
    for n, la, lo in [('Varaždin', 46.3, 16.3), ('Osijek', 45.5, 18.7), ('Gospić', 44.5, 15.5), ('Rovinj', 45, 13.75), ('Zadar', 44, 15.25), ('Split', 43.6, 16.5), ('Knin', 44, 16.2), ('Hvar', 43.2, 16.6), ('Dubrovnik', 42.7, 18.1)]:
        i, j = round((la - 42.3) * 10), round((lo - 13.4) * 10); print(n, hi.mean(0)[i, j].sum().round(1), vh.mean(0)[i, j].sum().round(1))

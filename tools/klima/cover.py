"""
Raslinje koje može gorjeti oko čestice: ESA WorldCover 2021 (10 m, CC BY 4.0) sažet na 0,0025° (oko 250 m).
Piše raw_cover.npz: udio šume i grmlja (wood) i trave (grass) u % površine, red 0 je na jugu. Pločice: python cover.py <mapa s N42E012.tif ...>
"""
import sys, numpy as np, rasterio
from rasterio.windows import Window
RES, F = 0.0025, 30                      # 30 × 30 piksela WorldCovera
LAT0, LAT1, LON0, LON1 = 42.25, 46.75, 13.25, 19.75
if __name__ == '__main__':
    ny, nx = round((LAT1 - LAT0) / RES), round((LON1 - LON0) / RES); wood, grass = (np.zeros((ny, nx), 'uint8') for _ in range(2))
    for la in (42, 45):
        for lo in (12, 15, 18):
            with rasterio.open(f'{sys.argv[1]}/N{la}E{lo:03d}.tif') as src:
                assert src.width == src.height == 36000
                for top in range(0, 36000, 3000):
                    a = src.read(1, window=Window(0, top, 36000, 3000)).reshape(100, F, 1200, F)
                    lat = la + 3 - (top / F + np.arange(100) + 1) * RES; i = np.round((lat - LAT0) / RES).astype(int); j = np.round((lo - LON0) / RES).astype(int) + np.arange(1200)
                    yi, xj = (i >= 0) & (i < ny), (j >= 0) & (j < nx)
                    for out, cls in ((wood, (10, 20)), (grass, (30,))):
                        v = np.round(np.isin(a, cls).mean((1, 3)) * 100).astype('uint8'); out[np.ix_(i[yi], j[xj])] = v[np.ix_(yi, xj)]
    np.savez_compressed('raw_cover.npz', wood=wood, grass=grass); print(wood.shape, wood.mean(), grass.mean())

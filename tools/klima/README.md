# Klima Hrvatske za aplikaciju

Pravi `api/data/climate-hr.json`. Dovoljno je ponoviti jednom godišnje (oko 10 minuta, bez ključa), uz pomak godina na vrhu `climate.py` i `air.py`.

```bash
python3 -m venv v && v/bin/pip install omfiles numpy requests
for x in temp tref rain sun wind; do v/bin/python climate.py $x; done
v/bin/python air.py
v/bin/python fire.py
v/bin/python sea.py 2026-12-30                             # zadnji dan niza
v/bin/pip install rasterio && v/bin/python cover.py worldcover   # šest pločica ESA WorldCover, vidi dolje
npm pack world-atlas@2 && tar xzf world-atlas-2*.tgz      # granica države (Natural Earth, javno dobro)
v/bin/python pack.py ../../api/data/climate-hr.json package/countries-10m.json
```

- `omr.py` čita javno spremište Open-Meteo na AWS-u u blokovima.
- `climate.py` računa dnevne pa mjesečne vrijednosti: ERA5-Land za temperaturu (0,1°), ERA5 za oborinu, zračenje i vjetar (0,25°). Osunčanost je po Ångströmu (FAO-56).
- `air.py` računa trogodišnji prosjek PM2,5, PM10 i NO₂ (CAMS Europe).
- `fire.py` računa indeks opasnosti od požara FWI za svaki dan (razredi kao u sustavu EFFIS).
- `sea.py` računa mjesečni prosjek temperature mora (Copernicus Marine).
- `cover.py` računa udio šume, grmlja i trave iz ESA WorldCover 2021. Pločice `N42E012`, `N42E015`, `N42E018`, `N45E012`, `N45E015` i `N45E018` preuzmi u mapu `worldcover` s `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_<pločica>_Map.tif` i spremi kao `<pločica>.tif`. Rezultat je `api/data/cover-hr.bin.gz`.
- `pack.py` zadržava samo ćelije koje dodiruju Hrvatsku i ispravlja osunčanost prema postajama.

# Klima Hrvatske za aplikaciju

Pravi `api/data/climate-hr.json`. Dovoljno je ponoviti jednom godišnje (oko 10 minuta, bez ključa), uz pomak godina na vrhu `climate.py` i `air.py`.

```bash
python3 -m venv v && v/bin/pip install omfiles numpy requests
for x in temp tref rain sun wind; do v/bin/python climate.py $x; done
v/bin/python air.py
npm pack world-atlas@2 && tar xzf world-atlas-2*.tgz      # granica države (Natural Earth, javno dobro)
v/bin/python pack.py ../../api/data/climate-hr.json package/countries-10m.json
```

- `omr.py` čita javno spremište Open-Meteo na AWS-u u blokovima.
- `climate.py` računa dnevne pa mjesečne vrijednosti: ERA5-Land za temperaturu (0,1°), ERA5 za oborinu, zračenje i vjetar (0,25°). Osunčanost je po Ångströmu (FAO-56).
- `air.py` računa trogodišnji prosjek PM2,5, PM10 i NO₂ (CAMS Europe).
- `pack.py` zadržava samo ćelije koje dodiruju Hrvatsku i ispravlja osunčanost prema postajama.

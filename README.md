# zemljica

Na engleskom se aplikacija zove **Kinland** (isti znak, svoj natpis i slogan). Jezik se mijenja jednim dodirom u zaglavlju, na uvodu, u profilu ili poveznicom s `?lang=en`. Hrvatski su tekstovi u `web/src/i18n/hr.ts`, a engleski u `en.ts`; provjera tipova ne prolazi ako prijevod nedostaje. Greške i obavijesti poslužitelja prevodi `web/src/i18n/server.ts`, a nazive iz katastra `landUse.ts`. Ono što vlasnik sam napiše ostaje na jeziku na kojem je napisano.

Mobilna web aplikacija (PWA): otvoriš katastarsku kartu na terenu, dodirneš česticu, vidiš je li na prodaju i pišeš izravno vlasniku. Bez agencija i bez provizije. **Osnovni oglas je besplatan zauvijek**; dodatne mogućnosti (isticanje, više fotografija, izvještaj o čestici) bit će neobavezni plaćeni dodaci.

**Pregled na mobitelu** (bez poslužitelja, isječak stvarnog katastra Varaždina, izmišljeni primjeri oglasa): https://claude.ai/artifact/KKMPDZLruPQVdgPSa57Xsy (prethodni dizajn, Zemljica 2: https://claude.ai/artifact/3GBs9X2ra7nUxbatT2DuEh)

**Pokrivenost:** uvoz radi za cijelu Hrvatsku (svih ~3.500 katastarskih općina iz DGU ATOM servisa). Za lokalni razvoj dovoljna su 4 k.o. oko Varaždina.

> Dizajn „Polja": boja govori kakva je zemlja (maslinik, voćnjak, vinograd, oranica, livada, šuma, kuća), a oglas i razgovor preuzimaju boju svoje zemlje. Kupac u „Obiđi među" hoda granicom čestice, a vlasnik uz svaku stranu napiše što je ondje; strane svijeta i duljine računaju se iz katastra. Spremljene zemljice prikazuju se u istom mjerilu. Ime, boje zemlje i fontovi su u [`web/src/brand.ts`](web/src/brand.ts) i [`web/src/styles.css`](web/src/styles.css), ikone i logo u `web/public/`, a tekstovi sučelja u [`web/src/i18n/`](web/src/i18n/) (hrvatski + engleski). Prethodni dizajn „Zemljica 2" sačuvan je u povijesti grane `mvp-varazdin`.

## Što radi (MVP)

| Dio | Stanje |
| --- | --- |
| Katastarska karta s GPS-om, dodir na česticu, pretraga po k.o. i broju | gotovo |
| Kartica čestice: k.č., k.o., površina, način uporabe, zgrade, oznaka „na prodaju", cijena | gotovo |
| Upit vlasniku i poruke unutar aplikacije (e-mail i telefon ostaju skriveni) | gotovo |
| Oglas vlasnika na jednu ili više čestica | gotovo |
| Objava u jednom koraku: čestica, cijena, fotografije, ime i mobitel potvrđen SMS kodom; oglas je odmah vidljiv | gotovo, SMS u probnom načinu |
| Vlasništvo: oznaka „još nije provjereno”, ručna usporedba imena s javnom zemljišnom knjigom, „provjereni vlasnik” uz osobnu, prijava oglasa | gotovo (ručno) |
| Vlasnikova rečenica, bilješke nacrtane prstom po obliku čestice | gotovo |
| Galerija fotografija (do 10 u besplatnom oglasu), prikaz preko cijelog ekrana | gotovo (pohrana na disku poslužitelja) |
| Vrsta zemlje uz oglas, filtar po vrsti na karti, „Obiđi među" s vlasnikovim opisima strana | gotovo |
| Nekretnine: kuća, stan, vikendica, stara kuća, seosko imanje, poslovni prostor, hala, turistički objekt, cijela zgrada, garaža; podaci o nekretnini (površina, sobe, kat, energetski razred...), više oglasa u istoj zgradi (migracija 013) | gotovo |
| Svaki filtar se poništava dodirom, „Poništi sve", gumb „Natrag" na svim zaslonima koji čuva pretragu i pogled na kartu | gotovo |
| Zamjena uz prodaju (cijena ostaje obavezna), filtar „moguća zamjena" (migracija 015) | gotovo |
| Oznaka „Potpuni podaci": vlasnik vidi što još nedostaje, kupac vidi oznaku; uvjeti su u `web/src/lib/complete.ts` i ne ovise o provjeri vlasništva | gotovo |
| Kalkulator poreza (kupnja, zamjena, PDV) i kalkulator KIG/KIS, vodiči na hrvatskom i engleskom; tekstovi, izvori i datum provjere u `web/src/content/guides.ts`, stope u `web/src/lib/calc.ts` | gotovo; pravila provjerena 27. 12. 2026. |
| „Vrijeme i klima” uz svaku česticu i u oglasu, u prosjecima: kvaliteta zraka, solarni paneli, temperatura mora, opasnost od požara, pretraga po klimi, sunčani i kišni dani, temperatura po mjesecima, mraz, toplina za vinovu lozu, vjetar (vidi „Vrijeme i klima” niže) | gotovo |
| Besplatan osnovni oglas | gotovo; pretplata ostaje u kodu, uključuje se s `SUBSCRIPTIONS_ENABLED=true` |
| Spremljene čestice, HR/EN sučelje, rad kao instalirana aplikacija (PWA) | gotovo |
| Obavijesti e-mailom | samo zapis u log |
| Plaćeni dodaci, NIAS prijava, fiskalizacija | nije u ovoj verziji |

## Pokretanje na svom računalu

Potrebno: [Node.js 22+](https://nodejs.org) i [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
git clone https://github.com/tihanak/zemljica.git
cd zemljica
cp .env.example .env
npm install

npm run db:up            # pokreće PostgreSQL + PostGIS u Dockeru
npm run import:varazdin  # preuzima katastar 4 k.o. s DGU-a i uvozi ga (oko 1 minute)
npm run seed             # testni korisnici i nekoliko DEMO oglasa
npm run dev              # API na :8787, aplikacija na http://localhost:5173
```

Otvori **http://localhost:5173**. Na mobitelu u istoj Wi-Fi mreži otvori `http://<IP-računala>:5173` (GPS u pregledniku traži HTTPS, pa na mobitelu za pravi test lokacije treba objava na poslužitelju ili tunel, npr. `npx localtunnel --port 5173`).

**Testni računi** (lozinka `zemljica123`):

- `kupac@zemljica.test`: šalje upite
- `vlasnik@zemljica.test`: ima DEMO oglase i jedan započeti razgovor
- `admin@zemljica.test`: provjera vlasništva (Profil → Provjera vlasništva)

### Katastar cijele Hrvatske

```bash
npm run import -w api -- --all                 # sve k.o. iz DGU feeda, 3 paralelno
npm run import -w api -- --all --limit 50      # probno: prvih 50 k.o.
npm run import -w api -- 312169 312215         # pojedine k.o. po matičnom broju (npr. Ivanec, Lepoglava)
npm run import -w api -- --zip ./ko-331325.zip # iz već preuzete datoteke
```

`--all` preskače k.o. koje su već ažurne, pa se prekinut uvoz samo ponovno pokrene, a tjedno osvježavanje (npr. cron u nedjelju noću) uvozi samo ono što je DGU promijenio. Neuspjele k.o. zapisuju se u `api/.cache/import-errors.json` i uvoze se pri sljedećem pokretanju. Čestice koje su dio oglasa nikad se ne brišu.

Za cijelu Hrvatsku (mjereno 13. 12. 2026.): oko 1,6 GB preuzimanja (paketi se brišu nakon uvoza), svih 3.502 k.o. s 14,56 milijuna čestica, baza 8,3 GB, uvoz oko 75 minuta s 3 paralelna preuzimanja. Dodir na česticu traje 5 do 45 ms, pločica karte 25 do 85 ms. Za produkciju je dovoljan poslužitelj s 4 GB RAM-a i 40 GB diska.

**Druge zemlje** (Slovenija, BiH, Srbija) imaju svoje katastarske servise i formate. Uvoz za njih bit će zaseban modul pored `api/src/import/dgu.ts` koji puni iste tablice (`cadastral_municipality`, `parcel`, `building`), pa ostatak aplikacije ostaje isti.

### Pregled bez poslužitelja (za prezentaciju)

```bash
npm run export:demo -w api   # isječak katastra iz lokalne baze u web/public/demo/
npm run build:demo -w web    # web/dist-demo: statična aplikacija, API se oponaša u pregledniku
```

Fotografije primjera stavljaju se u `web/public/demo/foto/` (nisu u repozitoriju).

### Testovi

```bash
npm test          # API: cijeli tok oglas → objava → osobna i prijava → pretplata → upit (treba pokrenutu bazu)
npm run typecheck
```

## Kako je složeno

```
api/   Node + Fastify + PostgreSQL/PostGIS
  migrations/               shema (čestice, zgrade, korisnici, oglasi, fotografije, pretplate, poruke)
  src/import/               uvoz DGU ATOM paketa (GML) bez GDAL-a
  src/routes/               REST API + vektorske pločice /tiles/{z}/{x}/{y}.pbf iz PostGIS-a
  src/lib/billing.ts        plaćanje: "stub" sada, mjesto za Stripe
  src/tools/export-demo.ts  izvoz isječka za pregled bez poslužitelja
web/   React + MapLibre GL + Vite PWA
  src/brand.ts              ime, boje, fontovi, početni prikaz karte, podloga
  src/i18n/                 tekstovi (hr, en)
  src/lib/land.ts           vrste zemlje i nekretnina, strane čestice i njihove duljine
  src/lib/property.ts       podaci o nekretnini: koja polja ima koja vrsta
  src/lib/saleLayer.ts      obojene čestice na prodaju i cijene na karti
  src/screens/              Karta, Oglas, Spremljeno, Prodajem, Poruke, Profil, Admin
  src/lib/demo.ts           oponašanje API-ja za pregled (VITE_DEMO=1)
```

Oglas je javno vidljiv čim administrator potvrdi vlasništvo (pogled `live_listing` u bazi). Ako se uključi `SUBSCRIPTIONS_ENABLED=true`, uz to treba i aktivna pretplata.

## Vrijeme i klima

Svi izvori dopuštaju komercijalnu uporabu uz navođenje izvora (piše na dnu zaslona) i ne traže ključ ni pretplatu.

| Podatak | Izvor | Kako stiže |
| --- | --- | --- |
| Klima 1996.–2025. (temperatura, mraz, sunce, kiša, vjetar) | ERA5-Land i ERA5, Copernicus | unaprijed izračunato u `api/data/climate-hr.json`, skripte u `tools/klima/` |
| Prosjek zraka 2024.–2026. | CAMS Europe, Copernicus | isto |
| Temperatura mora 2023.–2026. | Copernicus Marine, 1/12° | isto; prikazuje se do 15 km od obale |
| Opasnost od požara | indeks FWI iz ERA5 i ERA5-Land, raslinje iz ESA WorldCover 2021 (CC BY 4.0) | isto, raslinje u `api/data/cover-hr.bin.gz`; ocjena mala, srednja ili velika naša je |
| Solarni paneli | zračenje ERA5; cijene, tarife i pravila otkupa u `web/src/lib/solar.ts` | računa se u aplikaciji; **cijene struje vrijede do 31. 3. 2027. pa ih tada provjeriti** |
| Poplave rijeka | karta opasnosti JRC-a (Copernicus EMS) | čitač je spreman (`api/src/lib/flood.ts`), a dok nema `api/data/flood-hr.bin.gz` prikazuje se samo poveznica na službenu kartu Hrvatskih voda |

- Besplatni API Open-Meteo (`api.open-meteo.com`) **ne** smije se koristiti u komercijalnoj aplikaciji. Zato čitamo njihovo javno AWS spremište, koje je pod CC BY 4.0.
- Prikazuju se samo višegodišnji prosjeci, bez prognoze i trenutačnih mjerenja (Tihanina odluka 31. 12. 2026.). Poslužitelj zato ništa ne dohvaća izvana.
- Pretraga po klimi: `everywhere: true` traži po cijeloj Hrvatskoj, ali samo čestice s oglasom.
- Solarni paneli odstupaju od PVGIS-a oko 5 %, a u Gorskom kotaru do 10 %.
- Točnost: Varaždin 11,6 °C, 870 mm i 117 kišnih dana, a postaja za 1991.–2020. ima 11,7 °C, 866 mm i 116 dana. Slabije je uz samu obalu (1 do 2 °C prehladno, zato se ondje ne prikazuju vrući dani) i za buru. Osunčanost modela u gorju je previsoka, pa je prostorno ispravljena prema godišnjim satima 20 postaja.

## Podaci i pravila

- **Katastar:** katastarski plan Državne geodetske uprave preuzet s ATOM servisa (`oss.uredjenazemlja.hr`). Ponovna uporaba je besplatna i dopuštena u komercijalne svrhe uz oznaku *„Sadrži podatke Državne geodetske uprave"* s nazivom i datumom podataka (Pravilnik NN 56/23, čl. 19). Oznaka se prikazuje na karti.
- **GDPR:** uvoze se samo broj, površina i način uporabe čestice. Podaci o posjednicima se ne preuzimaju. Kupcima se prikazuje samo ime i inicijal prezimena vlasnika oglasa. Dokumenti za provjeru spremaju se izvan javnog weba i vidi ih samo administrator.
- **Podloga karte:** OpenStreetMap pločice su dobre za razvoj. Za javno lansiranje treba vlastiti ili plaćeni izvor (npr. MapTiler) jer OSM ne dopušta veći promet; mijenja se u `brand.ts`.
- **Pismo:** Sofia Sans i Sofia Sans Extra Condensed (SIL Open Font License 1.1), poslužuju se iz `web/public/fonts/`.

## Prije pilota

- [ ] Pisano potvrditi s DGU-om uvjete javnog prikaza katastarskog sloja i učestalost osvježavanja
- [ ] Plaćeni dodaci: Stripe + fiskalizacija računa (`api/src/lib/billing.ts`)
- [ ] Slanje e-mail obavijesti (`api/src/lib/notify.ts`)
- [ ] Fotografije u S3-kompatibilnoj pohrani u EU (sada disk poslužitelja), smanjivanje i uklanjanje EXIF lokacije
- [ ] Pružatelj SMS poruka (`api/src/lib/sms.ts`, `SMS_PROVIDER`); bez njega se u produkciji ne može objaviti oglas. Iza posrednika postaviti `TRUST_PROXY`
- [ ] Uvjeti korištenja, politika privatnosti, pravna provjera
- [ ] Objava na poslužitelju u EU (Hetzner/DigitalOcean) s HTTPS-om

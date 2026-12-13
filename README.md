# Zemljica

Mobilna web aplikacija (PWA): otvoriš katastarsku kartu na terenu, dodirneš česticu, vidiš je li na prodaju i pišeš izravno provjerenom vlasniku. Bez agencija i bez provizije: vlasnik plaća mjesečnu pretplatu dok oglas traje.

**Pilot:** Varaždinska županija, katastarske općine Varaždin, Biškupec, Jalkovec i Varaždinske Toplice (oko 26.000 čestica).

> „Zemljica" je radni naziv. Ime, boje i fontovi su na jednom mjestu ([`web/src/brand.ts`](web/src/brand.ts) i ikone u `web/public/`), a tekstovi sučelja u [`web/src/i18n/`](web/src/i18n/) (hrvatski + engleski), pa se izgled i jezik mogu promijeniti bez diranja ostatka koda.

## Što radi (MVP)

| Dio | Stanje |
| --- | --- |
| Katastarska karta s GPS-om, dodir na česticu, pretraga po k.o. i broju | gotovo |
| Kartica čestice: k.č., k.o., površina, način uporabe, zgrade, oznaka „na prodaju", cijena | gotovo |
| Upit vlasniku i poruke unutar aplikacije (e-mail i telefon ostaju skriveni) | gotovo |
| Oglas vlasnika na jednu ili više čestica | gotovo |
| Provjera vlasništva: učitavanje osobne i ZK izvatka, ručna provjera u adminu | gotovo (ručno) |
| Mjesečna pretplata | **testni način**, ništa se ne naplaćuje (Stripe dolazi kasnije) |
| Spremljene čestice, HR/EN sučelje, rad kao instalirana aplikacija (PWA) | gotovo |
| Obavijesti e-mailom | samo zapis u log |
| Fotografije oglasa, NIAS prijava, fiskalizacija | nije u ovoj verziji |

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

### Dodavanje drugih katastarskih općina

```bash
npm run import -w api -- 312169 312215     # po matičnom broju k.o. (npr. Ivanec, Lepoglava)
npm run import -w api -- --zip ./ko-331325.zip   # iz već preuzete datoteke
```

Matični brojevi su u [DGU ATOM feedu](https://oss.uredjenazemlja.hr/oss/public/atom/atom_feed.xml). Ponovni uvoz osvježava podatke; čestice koje su dio oglasa nikad se ne brišu.

### Testovi

```bash
npm test          # API: cijeli tok oglas → provjera → pretplata → upit (treba pokrenutu bazu)
npm run typecheck
```

## Kako je složeno

```
api/   Node + Fastify + PostgreSQL/PostGIS
  migrations/001_init.sql   shema (čestice, zgrade, korisnici, oglasi, pretplate, poruke)
  src/import/               uvoz DGU ATOM paketa (GML) bez GDAL-a
  src/routes/               REST API + vektorske pločice /tiles/{z}/{x}/{y}.pbf iz PostGIS-a
  src/lib/billing.ts        pretplata: "stub" sada, mjesto za Stripe
web/   React + MapLibre GL + Vite PWA
  src/brand.ts              ime, boje, fontovi, početni prikaz karte, podloga
  src/i18n/                 tekstovi (hr, en)
  src/screens/              Karta, Spremljeno, Prodajem, Poruke, Profil, Admin
```

Oglas je javno vidljiv samo kad ga je administrator odobrio **i** ima aktivnu pretplatu (pogled `live_listing` u bazi).

## Podaci i pravila

- **Katastar:** katastarski plan Državne geodetske uprave preuzet s ATOM servisa (`oss.uredjenazemlja.hr`). Ponovna uporaba je besplatna i dopuštena u komercijalne svrhe uz oznaku *„Sadrži podatke Državne geodetske uprave"* s nazivom i datumom podataka (Pravilnik NN 56/23, čl. 19). Oznaka se prikazuje na karti.
- **GDPR:** uvoze se samo broj, površina i način uporabe čestice. Podaci o posjednicima se ne preuzimaju. Kupcima se prikazuje samo ime i inicijal prezimena vlasnika oglasa. Dokumenti za provjeru spremaju se izvan javnog weba i vidi ih samo administrator.
- **Podloga karte:** OpenStreetMap pločice su dobre za razvoj. Za javno lansiranje treba vlastiti ili plaćeni izvor (npr. MapTiler) jer OSM ne dopušta veći promet; mijenja se u `brand.ts`.

## Prije pilota

- [ ] Pisano potvrditi s DGU-om uvjete javnog prikaza katastarskog sloja i učestalost osvježavanja
- [ ] Stripe Billing + fiskalizacija računa (`api/src/lib/billing.ts`)
- [ ] Slanje e-mail obavijesti (`api/src/lib/notify.ts`)
- [ ] Fotografije u oglasu (S3-kompatibilna pohrana u EU)
- [ ] Uvjeti korištenja, politika privatnosti, pravna provjera
- [ ] Objava na poslužitelju u EU (Hetzner/DigitalOcean) s HTTPS-om

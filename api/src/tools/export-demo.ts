/**
 * Izvoz malog isječka katastra (Varaždin i okolica) u statične GeoJSON datoteke za
 * pregled aplikacije bez poslužitelja (web, VITE_DEMO=1). Primjeri oglasa su izmišljeni
 * i stoje na stvarnim česticama iz DGU podataka.
 *
 *   npm run export:demo -w api
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, q, one } from '../db.js';
import { DIMS_SQL, ensureCoast } from '../routes/insight.js';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../web/public/demo');
const BBOX = [16.318, 46.283, 16.352, 46.315]; // Varaždin: centar, Banfica, južni rub prema Jalkovcu i Biškupcu
const ENV = `ST_MakeEnvelope(${BBOX.join(',')}, 4326)`;

type Note = { t: 'line'; pts: [number, number][] } | { t: 'text'; x: number; y: number; s: string };
const EXAMPLES: {
  near: [number, number]; use: string; min: number; max: number; house?: boolean; kind: 'kuca' | 'zemljiste' | 'nekretnina';
  title: string; owner: string; quote: string; price: number; description: string; notes: Note[]; photo?: string;
  story: { year: string; text: string }[]; day?: { morning: string; noon: string; evening: string };
  /** Vrsta zemlje kad je vlasnik odabrao drukčiju od katastra, i opisi strana međe redom obilaska. */
  land?: string; sides?: string[];
  /** Namjena zgrade iz katastra koja mora stajati na čestici (uz `house` je to KUĆA). */
  building?: string;
  /** Nekretnine: podaci iz oglasa, oznaka dijela zgrade i naslov primjera s kojim dijeli zgradu. */
  property?: Record<string, unknown>; unit?: string; sameAs?: string;
  /** Najam ili zakup: uvjeti; bez njih je primjer na prodaju. */
  rent?: Record<string, unknown>;
  /** Uz prodaju prihvaća i zamjenu: rečenica o tome što bi uzeo. */
  exchange?: string;
}[] = [
  {
    near: [16.3285, 46.2995], use: 'DVORIŠTE', min: 650, max: 1400, house: true, kind: 'kuca', owner: 'Ivana Horvat',
    title: 'Obiteljska kuća s dvorištem i orahom', price: 245000,
    property: { living_m2: 148, rooms: 5, baths: 2, floors: 2, year: 1978, condition: 'useljivo', energy: 'C', heating: 'plin', parking: 2, papers: 'uporabna', extras: ['terasa', 'vrt', 'spremiste', 'struja', 'voda', 'kanalizacija'] },
    quote: 'Tu smo odgojili troje djece, a orah u dvorištu stariji je od kuće.',
    description: 'Kuća iz 1978., obnovljena 2015. (krov, stolarija, plinsko grijanje). Dvorište ograđeno, voćke i vrt. Do centra 15 minuta pješice.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [{ t: 'text', x: 300, y: 430, s: 'orah, 70 god.' }, { t: 'line', pts: [[380, 600], [430, 640], [500, 655], [580, 640]] }, { t: 'text', x: 420, y: 720, s: 'vrt' }],
    photo: 'foto/kuca-1.jpg',
    story: [{ year: '1952.', text: 'Djed je u dvorištu posadio orah.' }, { year: '1978.', text: 'Roditelji su sagradili kuću od opeke.' }, { year: '2015.', text: 'Novi krov, stolarija i grijanje.' }],
    day: { morning: '6:40 sunce u kuhinji', noon: '13:00 hlad pod orahom', evening: '19:30 zalazak iza vrta' },
    sides: ['Ulica je mirna, auto stane pred kućom.', 'Susjeda Štefica. Preko ograde dijelimo rajčice.', 'Iza je vrt, a orah je u kutu.', 'Ovuda ujutro prvo dođe sunce.'],
  },
  {
    near: [16.3335, 46.2878], use: 'VOĆNJAK', min: 900, max: 6000, kind: 'zemljiste', owner: 'Marko Novak',
    title: 'Voćnjak s jabukama i šljivama', price: 9500,
    quote: 'Djed je ove jabuke cijepio 1974. i još rađaju svake jeseni.',
    description: 'Stari voćnjak (jabuke, šljive, dvije kruške). Pristup s nerazvrstane ceste, struja na 50 m.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [{ t: 'text', x: 280, y: 470, s: 'jabuke' }, { t: 'text', x: 480, y: 620, s: 'šljive' }, { t: 'line', pts: [[250, 760], [400, 790], [560, 780], [700, 740]] }],
    story: [{ year: '1974.', text: 'Djed je cijepio prve jabuke.' }, { year: '1991.', text: 'Otac je posadio šljive uz put.' }, { year: '2022.', text: 'Zadnja velika berba, 40 gajbi.' }],
    sides: ['Ovuda se dolazi. Kolica stanu između prvih jabuka.', 'Uz ovu stranu su šljive, u rujnu miriše cijeli put.', 'Tu je stara kruška. Nju nitko ne dira.', 'Susjed kosi do međe, nikad se nismo svađali.'],
  },
  {
    near: [16.3440, 46.2905], use: 'ORANICA', min: 2500, max: 20000, kind: 'zemljiste', owner: 'Ana Kolar',
    title: 'Oranica uz put, ravna', price: 18000,
    quote: 'Sunce je tu od jutra do mraka. Najbolje bundeve u cijelom kraju.',
    description: 'Ravna oranica, obrađivana svake godine. Pristup s puta s dvije strane.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [{ t: 'text', x: 330, y: 500, s: 'bundeve' }, { t: 'line', pts: [[300, 560], [420, 575], [560, 570]] }],
    photo: 'foto/oranica-1.jpg',
    story: [{ year: '1965.', text: 'Baka je ovdje sijala kukuruz.' }, { year: '2009.', text: 'Prve bundeve za tržnicu.' }],
    day: { morning: 'sunce od izlaska', noon: 'bez hlada', evening: 'zalazak nad poljem' },
    sides: ['Put je tvrd i kad pada kiša.', 'Ovdje je zemlja najbolja, tu su bile bundeve.', 'Dalje su samo polja.', 'S ove strane puše, ali se vidi najdalje.'],
  },
  {
    near: [16.3215, 46.2925], use: 'ORANICA', min: 1500, max: 12000, kind: 'zemljiste', owner: 'Petar Babić',
    title: 'Oranica na rubu grada', price: 14000, exchange: 'Uzeo bih i vinograd ili voćnjak do 30 km od Varaždina.',
    quote: 'Kukuruz smo pobrali u listopadu. Zemlja je spremna za proljeće.',
    description: 'Ravna oranica uz naselje, pristup s puta. Prema prostornom planu dio je u građevinskom području (provjeriti u gradu).\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [{ t: 'text', x: 300, y: 500, s: 'do grada 5 min' }],
    photo: 'foto/oranica-2.jpg',
    story: [{ year: '1999.', text: 'Kupili smo je od susjeda.' }, { year: '2026.', text: 'Zadnja berba kukuruza u listopadu.' }],
  },
  {
    near: [16.3405, 46.3040], use: 'DVORIŠTE', min: 400, max: 1500, house: true, kind: 'kuca', owner: 'Mirjana Šimić',
    title: 'Drvena kuća s vrtom', price: 168000,
    property: { living_m2: 96, rooms: 3, baths: 1, floors: 1, year: 1983, condition: 'useljivo', energy: 'D', heating: 'plin', parking: 1, papers: 'uporabna', extras: ['terasa', 'vrt', 'struja', 'voda', 'kanalizacija'] },
    quote: 'Otac ju je sam složio od ariša. Svaka greda ima svoju priču.',
    description: 'Drvena kuća od ariša, dvije spavaće sobe, terasa i uređen vrt. Plin, struja i voda priključeni.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [{ t: 'text', x: 320, y: 480, s: 'terasa' }, { t: 'line', pts: [[300, 540], [360, 560], [440, 560]] }],
    photo: 'foto/kuca-2.jpg',
    story: [{ year: '1983.', text: 'Otac je složio kuću od ariša.' }, { year: '2004.', text: 'Dograđena terasa prema vrtu.' }, { year: '2021.', text: 'Novi vrt s ružama.' }],
    day: { morning: 'jutarnja kava na terasi', noon: 'hlad pod krošnjom', evening: 'zalazak iza ruža' },
  },
  {
    near: [16.3335, 46.2842], use: 'ŠUMA', min: 5000, max: 9000, kind: 'zemljiste', owner: 'Nikola Horvatić',
    title: 'Šuma hrasta i graba', price: 21000,
    quote: 'Hrastovi su stariji od kuće u kojoj sam rođen.',
    description: 'Mješovita šuma, zadnja sječa 2009. Traktorski put prolazi uz rub.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [{ year: '1958.', text: 'Djed je dobio šumu u nasljedstvo.' }, { year: '2009.', text: 'Zadnja sječa, posađeni mladi hrastovi.' }],
    sides: ['Traktorski put ide uz sam rub.', 'Tu rastu vrganji. Točno mjesto kažem kupcu.', 'Najgušći dio, ljeti je tu hladno.', 'Izlaz na livadu.'],
  },
  {
    near: [16.3381, 46.2914], use: 'LIVADA', min: 1500, max: 6000, kind: 'zemljiste', owner: 'Marija Kos',
    title: 'Livada koja se još kosi', price: 16500,
    quote: 'Tu smo se kao djeca igrali do mraka.',
    description: 'Ravna livada, kosi se dvaput godišnje.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [{ year: '1987.', text: 'Prvi nogomet na pokošenoj travi.' }],
    sides: ['Prilaz s puta, bez ograde.', 'Uz ovu stranu u proljeće rastu visibabe.', 'Dalje je susjedova oranica.', 'Odavde se vidi zvonik.'],
  },
  {
    near: [16.3368, 46.2888], use: 'ORANICA', min: 1800, max: 6000, kind: 'zemljiste', owner: 'Josip Vidović', land: 'vinograd',
    title: 'Mladi vinograd, graševina', price: 27000, exchange: 'Mijenjam i za manji stan u gradu, razliku dogovorimo.',
    quote: 'Tata je redove sadio po konopcu.',
    description: 'Vinograd posađen 2016. na bivšoj oranici (u katastru je još oranica). 900 trsova.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [{ year: '2016.', text: 'Posadili smo 900 trsova graševine.' }, { year: '2019.', text: 'Prvo vino, taman za jednu svadbu.' }],
    sides: ['Ulaz između redova, traktor prolazi.', 'Najsunčaniji red, prvi dozrije.', 'Susjed ima voće, dogovorimo se oko prskanja.', 'Ovdje stoji klupa. Ostaje novom vlasniku.'],
  },
  {
    near: [16.3345, 46.2985], use: 'DVORIŠTE', min: 200, max: 6000, building: 'STAMBENA ZGRADA', kind: 'nekretnina', land: 'stan', owner: 'Tomislav Jurić',
    title: 'Trosoban stan s balkonom', price: 139000,
    quote: 'Balkon gleda na dvorište, pa ujutro čuješ samo ptice.',
    description: 'Stan na drugom katu, dvije spavaće sobe i dnevni boravak s kuhinjom. Lift, podrumsko spremište.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 68, rooms: 3, floor: 2, floors: 4, baths: 1, year: 1986, condition: 'useljivo', energy: 'C', heating: 'toplana', parking: 1, papers: 'uporabna', extras: ['lift', 'balkon', 'spremiste'] }, unit: 'ulaz A, 2. kat, stan 7',
  },
  {
    near: [16.3345, 46.2985], use: 'DVORIŠTE', min: 200, max: 6000, building: 'STAMBENA ZGRADA', kind: 'nekretnina', land: 'stan', owner: 'Lana Križan',
    title: 'Garsonijera za prvi stan', price: 76000,
    quote: 'Moj prvi stan. Nadam se da će biti i tvoj.',
    description: 'Garsonijera u prizemlju, nova kuhinja i kupaonica 2023.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 31, rooms: 1, floor: 0, floors: 4, baths: 1, year: 1986, condition: 'useljivo', energy: 'C', heating: 'toplana', papers: 'uporabna', extras: ['klima'] }, unit: 'ulaz A, prizemlje, stan 1', sameAs: 'Trosoban stan s balkonom',
  },
  {
    near: [16.3345, 46.2985], use: 'DVORIŠTE', min: 200, max: 6000, building: 'STAMBENA ZGRADA', kind: 'nekretnina', land: 'garaza', owner: 'Tomislav Jurić',
    title: 'Garaža u nizu', price: 14500,
    quote: 'Suha je, u njoj je dvadeset godina zimovao moj stari auto.',
    description: 'Garaža u nizu iza zgrade, struja i metalna vrata.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 16, spot: 'garaza', floor: 0, height_m: 2.4, extras: ['struja'] }, unit: 'garaža 12', sameAs: 'Trosoban stan s balkonom',
  },
  {
    near: [16.3375, 46.3055], use: 'DVORIŠTE', min: 100, max: 5000, building: 'POSLOVNA ZGRADA', kind: 'nekretnina', land: 'poslovni', owner: 'Goran Matić',
    title: 'Poslovni prostor s izlogom', price: 118000,
    quote: 'Trideset godina ovdje je bila naša papirnica.',
    description: 'Prostor u prizemlju s dva izloga, skladištem i čajnom kuhinjom.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 84, use: 'trgovina', floor: 0, floors: 2, year: 1994, condition: 'useljivo', energy: 'D', heating: 'plin', parking: 2, papers: 'uporabna', extras: ['izlog', 'klima', 'spremiste'] }, unit: 'E-2, prizemlje',
  },
  {
    near: [16.3265, 46.2935], use: 'DVORIŠTE', min: 800, max: 20000, building: 'INDUSTRIJSKA ZGRADA', kind: 'nekretnina', land: 'hala', owner: 'Zlatko Hudek',
    title: 'Hala s utovarnom rampom', price: 320000,
    quote: 'Kamion uđe, okrene se i izađe bez manevriranja.',
    description: 'Proizvodna hala s uredom i sanitarnim čvorom, asfaltirano dvorište.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 640, height_m: 6.5, year: 2006, condition: 'useljivo', energy: 'D', heating: 'plin', parking: 12, papers: 'uporabna', extras: ['rampa', 'pristup', 'struja', 'voda', 'kanalizacija'] },
  },
  {
    near: [16.3425, 46.2965], use: 'DVORIŠTE', min: 300, max: 1500, building: 'KUĆA', kind: 'nekretnina', land: 'vikendica', owner: 'Vesna Tomić',
    title: 'Vikendica s voćkama', price: 59000,
    quote: 'Petkom popodne zaboraviš da postoji ponedjeljak.',
    description: 'Mala zidana vikendica s natkrivenom terasom i nekoliko voćaka.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 46, rooms: 2, baths: 1, year: 1991, condition: 'useljivo', energy: 'F', heating: 'drva', parking: 1, papers: 'legalizirano', extras: ['terasa', 'vrt', 'struja', 'voda'] },
  },
  {
    near: [16.3300, 46.3035], use: 'DVORIŠTE', min: 300, max: 2500, building: 'KUĆA', kind: 'nekretnina', land: 'stara', owner: 'Dragutin Bregar',
    title: 'Stara kuća za obnovu', price: 48000,
    quote: 'Zidovi su debeli pola metra, a podrum je i ljeti hladan.',
    description: 'Zidana kuća s početka prošlog stoljeća, krov treba zamijeniti. Struja i voda su na čestici.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 82, floors: 1, rooms: 3, year: 1908, condition: 'obnova', energy: 'izuzeto', papers: 'prije1968', extras: ['vrt', 'struja', 'voda', 'pristup'] },
  },
  {
    near: [16.3395, 46.2935], use: 'DVORIŠTE', min: 1500, max: 12000, building: 'GOSPODARSKA ZGRADA', kind: 'nekretnina', land: 'imanje', owner: 'Barica Sokač',
    title: 'Imanje sa štalom i štagljem', price: 185000,
    quote: 'Kokoši su otišle s bakom, ali gnijezda su još tu.',
    description: 'Kuća, štala, štagalj i dvorište s bunarom. Prostora ima i za konje.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 110, rooms: 4, baths: 1, year: 1964, condition: 'obnova', energy: 'G', heating: 'drva', papers: 'prije1968', extras: ['vrt', 'spremiste', 'struja', 'voda', 'pristup'] },
  },
  {
    near: [16.3480, 46.2990], use: 'DVORIŠTE', min: 600, max: 4000, building: 'KUĆA', kind: 'nekretnina', land: 'turizam', owner: 'Snježana Lončar',
    title: 'Pansion s osam soba', price: 410000,
    quote: 'Gosti se vraćaju zbog doručka u vrtu.',
    description: 'Uhodan mali pansion, sve sobe imaju svoju kupaonicu. Namještaj ostaje.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 290, units: 8, beds: 17, year: 2012, condition: 'useljivo', energy: 'B', parking: 9, papers: 'uporabna', extras: ['terasa', 'vrt', 'klima'] },
  },
  {
    near: [16.3445, 46.3015], use: 'DVORIŠTE', min: 300, max: 3000, building: 'ZGRADA MJEŠOVITE UPORABE', kind: 'nekretnina', land: 'zgrada', owner: 'Krešimir Vlah',
    title: 'Zgrada s četiri stana i lokalom', price: 560000,
    quote: 'Prizemlje radi, a stanovi su puni već godinama.',
    description: 'Zgrada u jednom vlasništvu: lokal u prizemlju i četiri stana na katovima.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 420, units: 5, floors: 3, year: 1972, condition: 'useljivo', energy: 'E', heating: 'plin', parking: 6, papers: 'uporabna', extras: ['izlog', 'spremiste'] },
  },
  // najam i zakup
  {
    near: [16.3362, 46.3015], use: 'DVORIŠTE', min: 200, max: 6000, building: 'STAMBENA ZGRADA', kind: 'nekretnina', land: 'stan', owner: 'Dora Benko',
    title: 'Dvosoban stan blizu centra', price: 480,
    quote: 'Do trga pješice stigneš prije nego ti se kava ohladi.',
    description: 'Namješten stan na prvom katu, slobodan od veljače. Režije se plaćaju posebno.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 52, rooms: 2, floor: 1, floors: 4, baths: 1, year: 1979, condition: 'useljivo', energy: 'C', heating: 'toplana', papers: 'uporabna', extras: ['balkon', 'klima'] }, unit: 'ulaz B, stan 4',
    rent: { deposit_eur: 480, available_from: '2027-02-01', min_months: 12 },
  },
  {
    near: [16.3362, 46.3015], use: 'DVORIŠTE', min: 200, max: 6000, building: 'STAMBENA ZGRADA', kind: 'nekretnina', land: 'stan', owner: 'Filip Rogina',
    title: 'Garsonijera za studenta', price: 320,
    quote: 'Ovdje sam naučio kuhati. Štednjak je preživio.',
    description: 'Mala namještena garsonijera, internet uključen u cijenu.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 27, rooms: 1, floor: 3, floors: 4, baths: 1, year: 1979, condition: 'useljivo', energy: 'C', heating: 'toplana', papers: 'uporabna' }, unit: 'ulaz B, stan 11', sameAs: 'Dvosoban stan blizu centra',
    rent: { deposit_eur: 320, available_from: '2026-12-01', min_months: 6 },
  },
  {
    near: [16.3310, 46.3005], use: 'DVORIŠTE', min: 300, max: 1500, building: 'KUĆA', kind: 'kuca', owner: 'Renata Špoljar',
    title: 'Kuća s vrtom za obitelj', price: 850,
    quote: 'Tražimo nekoga tko će zalijevati ruže.',
    description: 'Kuća s tri spavaće sobe, vrtom i natkrivenim mjestom za auto. Kućni ljubimci su dobrodošli.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 120, rooms: 4, baths: 2, floors: 2, year: 1998, condition: 'useljivo', energy: 'C', heating: 'plin', parking: 2, papers: 'uporabna', extras: ['terasa', 'vrt', 'struja', 'voda', 'kanalizacija'] },
    rent: { deposit_eur: 1700, available_from: '2027-03-01', min_months: 24 },
  },
  {
    near: [16.3395, 46.3070], use: 'DVORIŠTE', min: 100, max: 5000, building: 'POSLOVNA ZGRADA', kind: 'nekretnina', land: 'poslovni', owner: 'Hrvoje Lukač',
    title: 'Ured s dvije prostorije', price: 390,
    quote: 'Tih kat, dobro svjetlo i susjedi koji pozdrave.',
    description: 'Uredski prostor na prvom katu s čajnom kuhinjom.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], property: { living_m2: 46, use: 'ured', floor: 1, floors: 2, year: 2003, condition: 'useljivo', energy: 'C', heating: 'plin', parking: 1, papers: 'uporabna', extras: ['klima'] }, unit: 'E-6, 1. kat',
    rent: { deposit_eur: 780, available_from: '2026-12-15', min_months: 12 },
  },
  {
    near: [16.3425, 46.2890], use: 'ORANICA', min: 4000, max: 30000, kind: 'zemljiste', owner: 'Zdravko Hren',
    title: 'Oranica u zakup', price: 260,
    quote: 'Meni leđa više ne daju, a zemlja ne voli stajati.',
    description: 'Ravna oranica, obrađena do ove jeseni. Tražim nekoga tko će je raditi barem pet godina.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [], sides: ['Pristup s poljskog puta.', 'Ovdje se zadržava voda kad jako pada.', 'Uz susjedov kukuruz.', 'Najviše sunca cijeli dan.'],
    rent: { available_from: '2027-01-15', min_months: 60, deposit_eur: 0 },
  },
];
/** Isti id pri svakom izvozu, da se spremljeno stanje pregleda ne udvostruči. */
const idOf = (title: string) => createHash('sha1').update(`zemljica-primjer:${title}`).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-5$3-8$4-$5');

async function main() {
  mkdirSync(OUT, { recursive: true });
  await ensureCoast();

  const parcels = await q<{ f: any }>(
    `SELECT json_build_object('type','Feature','id',p.id,'geometry',ST_AsGeoJSON(p.geom, 6)::json,
       'properties', json_build_object('id',p.id,'broj',p.broj,'ko',p.ko_id,'a',round(p.area_m2),'use',coalesce(p.land_use->0->>'name',''),
       'lu', (SELECT coalesce(json_agg(json_build_array(x->>'name', round((x->>'area_m2')::numeric))), '[]') FROM jsonb_array_elements(p.land_use) x),
       -- nagib, strana i visina (faza 4), ako su izračunati (npm run import:terrain)
       'sl', t.slope_pct, 'asp', t.aspect_deg, 'h', CASE WHEN t.parcel_id IS NULL THEN NULL ELSE json_build_array(t.elev_min, t.elev_max) END,
       -- Ivanovi filtri: širina, duljina i smjer dulje osi okvira, udaljenost do puta (m) i mora (km)
       'w', round(d.w::numeric, 1), 'l', round(d.l::numeric, 1), 'ax', d.axis, 'rd', rd.m, 'sea', sea.km)) f
     FROM parcel p LEFT JOIN parcel_terrain t ON t.parcel_id = p.id
     CROSS JOIN LATERAL ${DIMS_SQL('p.geom')} d
     LEFT JOIN LATERAL (SELECT round(ST_Distance(ST_Transform(r.geom, 3765), ST_Transform(p.geom, 3765)))::int AS m FROM parcel r
        WHERE r.id <> p.id AND coalesce(r.land_use->0->>'name', '') ~ '(PUT|CESTA|ULICA|AUTOCESTA|TRG)' AND r.geom && ST_Expand(p.geom, 0.007)
        ORDER BY r.geom <-> p.geom LIMIT 1) rd ON true
     LEFT JOIN LATERAL (SELECT round((ST_Distance(c.geom::geography, ST_PointOnSurface(p.geom)::geography) / 1000)::numeric)::int AS km FROM coastline c
        ORDER BY c.geom <-> p.geom LIMIT 1) sea ON true
     WHERE p.geom && ${ENV}`,
  );
  const buildings = await q<{ f: any }>(
    `SELECT json_build_object('type','Feature','geometry',ST_AsGeoJSON(b.geom, 6)::json,'properties',json_build_object('use',b.use_name)) f
     FROM building b WHERE b.geom && ${ENV}`,
  );
  const kos = await q(
    `SELECT k.id, k.name, k.data_updated, ST_XMin(e) AS west, ST_YMin(e) AS south, ST_XMax(e) AS east, ST_YMax(e) AS north, n::int AS parcels
     FROM cadastral_municipality k
     JOIN LATERAL (SELECT ST_Extent(p.geom)::geometry AS e, count(*) AS n FROM parcel p WHERE p.ko_id = k.id AND p.geom && ${ENV}) x ON n > 0
     ORDER BY k.name`,
  );

  const listings = [];
  const used = new Set<number>(), placed = new Map<string, { id: number; broj: string }>();
  for (const ex of EXAMPLES) {
    const p = (ex.sameAs && placed.get(ex.sameAs)) || await one<{ id: number; broj: string }>(
      `SELECT p.id, p.broj FROM parcel p
       WHERE p.geom && ${ENV} AND p.land_use->0->>'name' = $1 AND p.area_m2 BETWEEN $2 AND $3 AND NOT (p.id = ANY($6::bigint[]))
         AND CASE WHEN $4::text IS NULL THEN NOT EXISTS (SELECT 1 FROM building b WHERE b.geom && p.geom AND ST_Intersects(b.geom, p.geom))
             ELSE EXISTS (SELECT 1 FROM building b WHERE b.use_name = $4 AND b.geom && p.geom AND ST_Intersects(ST_PointOnSurface(b.geom), p.geom)) END
       ORDER BY p.geom <-> ST_SetSRID(ST_MakePoint($5, $7), 4326) LIMIT 1`,
      [ex.use, ex.min, ex.max, ex.building ?? (ex.house ? 'KUĆA' : null), ex.near[0], [...used], ex.near[1]],
    );
    if (!p) { console.log(`- nema čestice za "${ex.title}"`); continue; }
    used.add(p.id); placed.set(ex.title, p);
    listings.push({
      id: idOf(ex.title), kind: ex.kind, title: ex.title, description: ex.description, price_eur: ex.price,
      owner_name: ex.owner, owner_quote: ex.quote, notes: ex.notes, photo: ex.photo && existsSync(`${OUT}/${ex.photo}`) ? ex.photo : null, parcel_ids: [p.id],
      story: ex.story, day: ex.day ?? null, land_type: ex.land ?? (await one<{ t: string }>('SELECT land_type_for($1, $2) AS t', [ex.kind, ex.use]))!.t, sides: ex.sides ?? [],
      property: ex.property ?? {}, unit_label: ex.unit ?? null, deal: ex.rent ? 'najam' : 'prodaja', rent: ex.rent ?? {},
      exchange: !!ex.exchange, exchange_note: ex.exchange ?? null,
    });
    console.log(`✓ ${ex.title}: k.č. ${p.broj} (${p.id})`);
  }

  const fc = (rows: { f: any }[]) => JSON.stringify({ type: 'FeatureCollection', features: rows.map((r) => r.f) });
  writeFileSync(`${OUT}/cestice.json`, fc(parcels));
  writeFileSync(`${OUT}/zgrade.json`, fc(buildings));
  writeFileSync(`${OUT}/ko.json`, JSON.stringify(kos));
  writeFileSync(`${OUT}/oglasi.json`, JSON.stringify(listings, null, 1));
  // prostorni planovi (ISPU) čiji obuhvat siječe isječak pregleda
  const env = await one<{ a: number; b: number; c: number; d: number }>(`SELECT ST_XMin(e) a, ST_YMin(e) b, ST_XMax(e) c, ST_YMax(e) d FROM (SELECT ST_Transform(${ENV}, 3765) e) x`);
  const catalog = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../data/ispu-plans.json'), 'utf8')) as Record<string, [string, string, number, number, number, number][]>;
  const plans = Object.fromEntries(Object.entries(catalog).map(([k, list]) => [k, list.filter(([, , a, b, c, d]) => a < env!.c && c > env!.a && b < env!.d && d > env!.b && c - a < 200000)]).filter(([, l]) => l.length));
  writeFileSync(`${OUT}/planovi.json`, JSON.stringify(plans));
  console.log(`${parcels.length} čestica, ${buildings.length} zgrada, ${kos.length} k.o. → ${OUT}`);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });

/**
 * Izvoz malog isječka katastra (Varaždin i okolica) u statične GeoJSON datoteke za
 * pregled aplikacije bez poslužitelja (web, VITE_DEMO=1). Primjeri oglasa su izmišljeni
 * i stoje na stvarnim česticama iz DGU podataka.
 *
 *   npm run export:demo -w api
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, q, one } from '../db.js';
import { DIMS_SQL, ensureCoast } from '../routes/insight.js';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../web/public/demo');
const BBOX = [16.318, 46.283, 16.352, 46.315]; // Varaždin: centar, Banfica, južni rub prema Jalkovcu i Biškupcu
const ENV = `ST_MakeEnvelope(${BBOX.join(',')}, 4326)`;

type Note = { t: 'line'; pts: [number, number][] } | { t: 'text'; x: number; y: number; s: string };
const EXAMPLES: {
  near: [number, number]; use: string; min: number; max: number; house?: boolean; kind: 'kuca' | 'zemljiste';
  title: string; owner: string; quote: string; price: number; description: string; notes: Note[]; photo?: string;
  story: { year: string; text: string }[]; day?: { morning: string; noon: string; evening: string };
  /** Vrsta zemlje kad je vlasnik odabrao drukčiju od katastra, i opisi strana međe redom obilaska. */
  land?: string; sides?: string[];
}[] = [
  {
    near: [16.3285, 46.2995], use: 'DVORIŠTE', min: 650, max: 1400, house: true, kind: 'kuca', owner: 'Ivana Horvat',
    title: 'Obiteljska kuća s dvorištem i orahom', price: 245000,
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
    title: 'Oranica na rubu grada', price: 14000,
    quote: 'Kukuruz smo pobrali u listopadu. Zemlja je spremna za proljeće.',
    description: 'Ravna oranica uz naselje, pristup s puta. Prema prostornom planu dio je u građevinskom području (provjeriti u gradu).\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [{ t: 'text', x: 300, y: 500, s: 'do grada 5 min' }],
    photo: 'foto/oranica-2.jpg',
    story: [{ year: '1999.', text: 'Kupili smo je od susjeda.' }, { year: '2026.', text: 'Zadnja berba kukuruza u listopadu.' }],
  },
  {
    near: [16.3405, 46.3040], use: 'DVORIŠTE', min: 400, max: 1500, house: true, kind: 'kuca', owner: 'Mirjana Šimić',
    title: 'Drvena kuća s vrtom', price: 168000,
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
    title: 'Mladi vinograd, graševina', price: 27000,
    quote: 'Tata je redove sadio po konopcu.',
    description: 'Vinograd posađen 2016. na bivšoj oranici (u katastru je još oranica). 900 trsova.\n\nPRIMJER OGLASA ZA PREGLED: nije stvarna ponuda.',
    notes: [], story: [{ year: '2016.', text: 'Posadili smo 900 trsova graševine.' }, { year: '2019.', text: 'Prvo vino, taman za jednu svadbu.' }],
    sides: ['Ulaz između redova, traktor prolazi.', 'Najsunčaniji red, prvi dozrije.', 'Susjed ima voće, dogovorimo se oko prskanja.', 'Ovdje stoji klupa. Ostaje novom vlasniku.'],
  },
];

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
  const used = new Set<number>();
  for (const ex of EXAMPLES) {
    const p = await one<{ id: number; broj: string }>(
      `SELECT p.id, p.broj FROM parcel p
       WHERE p.geom && ${ENV} AND p.land_use->0->>'name' = $1 AND p.area_m2 BETWEEN $2 AND $3 AND NOT (p.id = ANY($6::bigint[]))
         AND $4 = EXISTS (SELECT 1 FROM building b WHERE (b.use_name = 'KUĆA' OR NOT $4) AND b.geom && p.geom AND ST_Intersects(b.geom, p.geom) AND (NOT $4 OR ST_Intersects(ST_PointOnSurface(b.geom), p.geom)))
       ORDER BY p.geom <-> ST_SetSRID(ST_MakePoint($5, $7), 4326) LIMIT 1`,
      [ex.use, ex.min, ex.max, !!ex.house, ex.near[0], [...used], ex.near[1]],
    );
    if (!p) { console.log(`- nema čestice za "${ex.title}"`); continue; }
    used.add(p.id);
    listings.push({
      id: randomUUID(), kind: ex.kind, title: ex.title, description: ex.description, price_eur: ex.price,
      owner_name: ex.owner, owner_quote: ex.quote, notes: ex.notes, photo: ex.photo && existsSync(`${OUT}/${ex.photo}`) ? ex.photo : null, parcel_ids: [p.id],
      story: ex.story, day: ex.day ?? null, land_type: ex.land ?? (await one<{ t: string }>('SELECT land_type_for($1, $2) AS t', [ex.kind, ex.use]))!.t, sides: ex.sides ?? [],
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

/**
 * Testni podaci za lokalni razvoj: tri korisnika i nekoliko DEMO oglasa na
 * stvarnim česticama iz uvezenog katastra. Ne pokretati na produkcijskoj bazi.
 *
 *   admin@zemljica.test / zemljica123   (administrator, provjera vlasništva)
 *   vlasnik@zemljica.test / zemljica123 (ima oglase)
 *   kupac@zemljica.test / zemljica123   (šalje upite)
 */
import bcrypt from 'bcryptjs';
import { pool, one, q } from './db.js';
import { migrate } from './migrate.js';

const PASSWORD = 'zemljica123';

async function user(email: string, name: string, role: 'user' | 'admin') {
  const hash = await bcrypt.hash(PASSWORD, 10);
  return one<{ id: string }>(
    `INSERT INTO app_user (email, password_hash, display_name, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role RETURNING id`,
    [email, hash, name, role],
  );
}

/** Pronađi stvarnu česticu prema k.o. i prevladavajućem načinu uporabe. */
async function pickParcel(koId: number, use: string, minArea: number, building: string | null) {
  return one<{ id: number; broj: string; area_m2: number }>(
    `SELECT p.id, p.broj, p.area_m2 FROM parcel p
     WHERE p.ko_id = $1 AND p.land_use->0->>'name' = $2 AND p.area_m2 >= $3
       AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM building b WHERE b.use_name = $4 AND b.geom && p.geom AND ST_Intersects(ST_PointOnSurface(b.geom), p.geom)))
       AND NOT EXISTS (SELECT 1 FROM listing_parcel lp WHERE lp.parcel_id = p.id)
     ORDER BY p.area_m2 LIMIT 1`,
    [koId, use, minArea, building],
  );
}

async function main() {
  await migrate(() => {});
  const kos = await q('SELECT id FROM cadastral_municipality');
  if (!kos.length) throw new Error('Prvo uvezi katastar: npm run import:varazdin');

  const admin = await user('admin@zemljica.test', 'Admin Zemljica', 'admin');
  const owner = await user('vlasnik@zemljica.test', 'Ivana Horvat', 'user');
  const buyer = await user('kupac@zemljica.test', 'Marko Kovačić', 'user');
  void admin;

  await q(`DELETE FROM listing WHERE owner_id = $1 AND title LIKE 'DEMO ·%'`, [owner!.id]);

  const demos = [
    { ko: 331325, use: 'DVORIŠTE', min: 500, building: 'KUĆA', kind: 'kuca', title: 'DEMO · Obiteljska kuća s dvorištem', price: 245000, property: { living_m2: 148, rooms: 5, floors: 2, year: 1978, energy: 'C' } },
    { ko: 336645, use: 'ORANICA', min: 3000, building: null, kind: 'zemljiste', title: 'DEMO · Oranica uz put', price: 18000, exchange: 'Uzeo bih i vinograd do 30 km.' },
    { ko: 331112, use: 'VOĆNJAK', min: 800, building: null, kind: 'zemljiste', title: 'DEMO · Voćnjak blizu sela', price: 9500 },
    { ko: 318680, use: 'LIVADA', min: 1500, building: null, kind: 'zemljiste', title: 'DEMO · Livada s pogledom na Toplice', price: 14000 },
    { ko: 331325, use: 'DVORIŠTE', min: 300, building: 'STAMBENA ZGRADA', kind: 'nekretnina', type: 'stan', unit: 'ulaz A, stan 7', title: 'DEMO · Trosoban stan', price: 139000, property: { living_m2: 68, rooms: 3, floor: 2, floors: 4, energy: 'C' } },
    { same: true, ko: 331325, use: 'DVORIŠTE', min: 300, building: 'STAMBENA ZGRADA', kind: 'nekretnina', type: 'garaza', unit: 'garaža 12', title: 'DEMO · Garaža u nizu', price: 14500, property: { living_m2: 16, spot: 'garaza' } },
    { ko: 331325, use: 'DVORIŠTE', min: 300, building: 'POSLOVNA ZGRADA', kind: 'nekretnina', type: 'poslovni', unit: 'E-2', title: 'DEMO · Poslovni prostor s izlogom', price: 118000, property: { living_m2: 84, use: 'trgovina', floor: 0, energy: 'D' } },
    { ko: 331325, use: 'DVORIŠTE', min: 300, building: 'STAMBENA ZGRADA', kind: 'nekretnina', type: 'stan', unit: 'stan 3', title: 'DEMO · Dvosoban stan za najam', price: 480, rent: { deposit_eur: 480, min_months: 12 }, property: { living_m2: 52, rooms: 2, floor: 1, floors: 4, energy: 'C' } },
    { ko: 336645, use: 'ORANICA', min: 5000, building: null, kind: 'zemljiste', title: 'DEMO · Oranica u zakup', price: 180, rent: { min_months: 60 } },
  ] as { ko: number; use: string; min: number; building: string | null; kind: string; title: string; price: number; type?: string; unit?: string; property?: object; /** uvjeti najma; bez njih je oglas prodajni */ rent?: object; /** prihvaća i zamjenu */ exchange?: string; /** na istoj čestici kao prethodni */ same?: boolean }[];

  const end = new Date(); end.setMonth(end.getMonth() + 1);
  let last: Awaited<ReturnType<typeof pickParcel>>;
  for (const d of demos) {
    const p = d.same && last ? last : await pickParcel(d.ko, d.use, d.min, d.building);
    last = p;
    if (!p) { console.log(`- preskačem "${d.title}" (nema odgovarajuće čestice)`); continue; }
    const l = await one<{ id: string }>(
      `INSERT INTO listing (owner_id, kind, title, description, price_eur, status, verified_at, confirmed_at, land_type, property, unit_label, deal, rent, exchange, exchange_note)
       VALUES ($1, $2, $3, $4, $5, 'approved', now(), now(), coalesce($7, land_type_for($2, $6)), $8, $9, $10, $11, $12, $13) RETURNING id`,
      [owner!.id, d.kind, d.title, 'Testni oglas za razvoj aplikacije – nije stvarna ponuda.', d.price, d.use, d.type ?? null, JSON.stringify(d.property ?? {}), d.unit ?? null, d.rent ? 'najam' : 'prodaja', JSON.stringify(d.rent ?? {}), !!d.exchange, d.exchange ?? null],
    );
    await q('INSERT INTO listing_parcel VALUES ($1, $2)', [l!.id, p.id]);
    await q(`INSERT INTO subscription (listing_id, provider, provider_ref, amount_eur, status, current_period_end) VALUES ($1, 'stub', 'seed', 15, 'active', $2)`, [l!.id, end]);
    console.log(`✓ ${d.title}: k.č. ${p.broj} (${p.area_m2} m²)`);
  }

  // Jedan započet razgovor
  const first = await one<{ id: string }>(`SELECT id FROM listing WHERE owner_id = $1 AND title LIKE 'DEMO ·%' ORDER BY price_eur DESC LIMIT 1`, [owner!.id]);
  if (first) {
    const c = await one<{ id: string }>(
      `INSERT INTO conversation (listing_id, buyer_id) VALUES ($1, $2) ON CONFLICT (listing_id, buyer_id) DO UPDATE SET listing_id = EXCLUDED.listing_id RETURNING id`,
      [first.id, buyer!.id],
    );
    await q(`INSERT INTO message (conversation_id, sender_id, body, created_at) VALUES ($1, $2, $3, now() - interval '2 hours'), ($1, $4, $5, now() - interval '1 hour')`, [
      c!.id, buyer!.id, 'Poštovani, je li cijena dogovorna? Mogu li doći pogledati ovaj vikend?',
      owner!.id, 'Dobar dan! Može u subotu oko 10 h. Cijena je okvirno dogovorna.',
    ]);
  }
  console.log(`\nKorisnici (lozinka: ${PASSWORD}): admin@zemljica.test, vlasnik@zemljica.test, kupac@zemljica.test`);
}

main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });

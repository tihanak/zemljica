import { z } from 'zod';

/** Vrste zemlje i nekretnina (boje na karti). Isti popis je u bazi (migracija 013) i u web/src/lib/land.ts. */
export const LandType = z.enum([
  'maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma',
  'kuca', 'stan', 'vikendica', 'stara', 'imanje', 'poslovni', 'hala', 'turizam', 'zgrada', 'garaza',
]);
export type LandType = z.infer<typeof LandType>;

const LAND = new Set<string>(['maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma']);
/** Dijelovi zgrade (posebni dijelovi nekretnine): na jednoj čestici ih može biti više. */
const UNITS = new Set<string>(['stan', 'poslovni', 'garaza']);
export const isUnit = (t: string) => UNITS.has(t);
export const kindOf = (t: LandType) => (LAND.has(t) ? 'zemljiste' : t === 'kuca' ? 'kuca' : 'nekretnina');
/** Zakon o energetskoj učinkovitosti u zgradarstvu (NN 155/25, čl. 14.): oglas za prodaju mora imati energetski razred. */
export const needsEnergy = (t: string) => !LAND.has(t) && t !== 'garaza';

/** "Obiđi među": vlasnikov opis pojedine strane. `dir` je strana svijeta 0-7 (0 = sjever). */
export const Sides = z.array(z.object({ dir: z.number().int().min(0).max(7), text: z.string().trim().max(200) })).max(4);

/** Podaci o nekretnini. Koja polja ima koja vrsta: PROPERTY_FIELDS u web/src/lib/property.ts. */
export const Property = z.object({
  living_m2: z.number().min(1).max(1_000_000),
  rooms: z.number().min(0.5).max(200),
  floor: z.number().int().min(-5).max(100),
  floors: z.number().int().min(1).max(100),
  baths: z.number().int().min(0).max(200),
  units: z.number().int().min(1).max(1000),
  beds: z.number().int().min(1).max(5000),
  parking: z.number().int().min(0).max(5000),
  height_m: z.number().min(1).max(100),
  year: z.number().int().min(1000).max(2100),
  condition: z.enum(['novo', 'useljivo', 'obnova', 'rusevina', 'gradnja']),
  energy: z.enum(['A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'izuzeto']),
  heating: z.enum(['plin', 'struja', 'drva', 'toplana', 'dizalica', 'nema']),
  papers: z.enum(['uporabna', 'gradevinska', 'legalizirano', 'prije1968', 'nema']),
  use: z.enum(['ured', 'trgovina', 'ugostiteljstvo', 'ordinacija', 'radionica', 'ostalo']),
  spot: z.enum(['garaza', 'mjesto', 'parking']),
  extras: z.array(z.enum(['lift', 'balkon', 'terasa', 'vrt', 'spremiste', 'klima', 'bazen', 'more', 'struja', 'voda', 'kanalizacija', 'rampa', 'izlog', 'pristup'])).max(14),
}).partial().strict();
export type Property = z.infer<typeof Property>;

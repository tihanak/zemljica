import { z } from 'zod';

/** Vrste zemlje (boje na karti). Isti popis je u bazi (migracija 007) i u web/src/lib/land.ts. */
export const LandType = z.enum(['maslinik', 'vocnjak', 'vinograd', 'oranica', 'livada', 'suma', 'kuca']);

/** "Obiđi među": vlasnikov opis pojedine strane. `dir` je strana svijeta 0-7 (0 = sjever). */
export const Sides = z.array(z.object({ dir: z.number().int().min(0).max(7), text: z.string().trim().max(200) })).max(4);

import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from './errors.js';
import { one } from '../db.js';

export interface AuthUser { id: string; role: 'user' | 'admin'; name: string; tv?: number }

declare module '@fastify/jwt' {
  interface FastifyJWT { payload: AuthUser; user: AuthUser }
}

export async function requireUser(req: FastifyRequest) {
  try {
    await req.jwtVerify();
  } catch {
    throw new HttpError(401, 'Prijavi se za nastavak');
  }
  // promjena lozinke, oporavak ili brisanje računa poništavaju sve ranije prijave
  const u = await one<{ token_version: number }>('SELECT token_version FROM app_user WHERE id = $1', [req.user.id]);
  if (!u || u.token_version !== (req.user.tv ?? 0)) throw new HttpError(401, 'Prijavi se ponovno');
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply) {
  await requireUser(req);
  if (req.user.role !== 'admin') throw new HttpError(403, 'Samo za administratore');
}

/** Javno ime: "Ivana M." – nikad puno prezime, e-mail ni telefon. */
export function publicName(displayName: string): string {
  const parts = displayName.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

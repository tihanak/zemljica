import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from './errors.js';

export interface AuthUser { id: string; role: 'user' | 'admin'; name: string }

declare module '@fastify/jwt' {
  interface FastifyJWT { payload: AuthUser; user: AuthUser }
}

export async function requireUser(req: FastifyRequest) {
  try {
    await req.jwtVerify();
  } catch {
    throw new HttpError(401, 'Prijavi se za nastavak');
  }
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

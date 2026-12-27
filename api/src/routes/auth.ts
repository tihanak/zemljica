import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { one } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { requireUser } from '../lib/auth.js';

const Register = z.object({
  email: z.string().trim().toLowerCase().email('Neispravan e-mail'),
  password: z.string().min(8, 'Lozinka mora imati barem 8 znakova'),
  displayName: z.string().trim().min(2, 'Upiši ime i prezime').max(80),
});
const Login = z.object({ email: z.string().trim().toLowerCase(), password: z.string() });

export async function authRoutes(app: FastifyInstance) {
  const sign = (u: { id: string; role: 'user' | 'admin'; display_name: string; token_version?: number }) =>
    app.jwt.sign({ id: u.id, role: u.role, name: u.display_name, tv: u.token_version ?? 0 }, { expiresIn: '30d' });

  app.post('/api/auth/register', async (req) => {
    const body = Register.parse(req.body);
    const exists = await one('SELECT 1 FROM app_user WHERE email = $1', [body.email]);
    if (exists) throw new HttpError(409, 'Račun s tim e-mailom već postoji');
    const hash = await bcrypt.hash(body.password, 10);
    const u = await one(
      `INSERT INTO app_user (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id, email, display_name, role, token_version`,
      [body.email, hash, body.displayName],
    );
    const token = sign(u);
    delete u.token_version;
    return { token, user: u };
  });

  app.post('/api/auth/login', async (req) => {
    const body = Login.parse(req.body);
    const u = await one('SELECT id, email, display_name, role, password_hash, token_version FROM app_user WHERE email = $1', [body.email]);
    if (!u?.password_hash || !(await bcrypt.compare(body.password, u.password_hash))) throw new HttpError(401, 'Pogrešan e-mail ili lozinka');
    delete u.password_hash;
    const token = sign(u);
    delete u.token_version;
    return { token, user: u };
  });

  app.get('/api/me', { preHandler: requireUser }, async (req) => {
    const u = await one('SELECT id, email, phone, display_name, role, created_at, password_hash IS NOT NULL AS has_password, recovery_issued_at IS NOT NULL AS has_recovery FROM app_user WHERE id = $1', [req.user.id]);
    if (!u) throw new HttpError(401, 'Prijavi se ponovno');
    const unread = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM message m
       JOIN conversation_v c ON c.id = m.conversation_id
       WHERE m.read_at IS NULL AND m.sender_id <> $1 AND (c.buyer_id = $1 OR c.owner_id = $1)`,
      [req.user.id],
    );
    const notes = await one<{ n: number }>('SELECT count(*)::int AS n FROM notification WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
    return { ...u, unread: unread?.n ?? 0, notifications: notes?.n ?? 0 };
  });
}

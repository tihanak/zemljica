import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';
import { parcelRoutes } from './routes/parcels.js';
import { listingRoutes } from './routes/listings.js';
import { messageRoutes } from './routes/messages.js';
import { adminRoutes } from './routes/admin.js';
import { alertRoutes } from './routes/alerts.js';
import { shareRoutes } from './routes/share.js';
import { exploreRoutes } from './routes/explore.js';
import { marketRoutes } from './routes/market.js';
import { phoneRoutes } from './routes/phone.js';
import { accountRoutes } from './routes/account.js';
import { insightRoutes } from './routes/insight.js';
import { leadRoutes } from './routes/leads.js';
import { sloveniaRoutes } from './routes/slovenia.js';
import { weatherRoutes } from './routes/weather.js';

export async function buildApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1_000_000, trustProxy: (_addr, hop) => hop < config.trustProxy });
  await app.register(cors, { origin: true });
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(multipart, { limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof ZodError) return reply.status(400).send({ error: err.issues[0]?.message ?? 'Neispravan zahtjev' });
    if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.message });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message });
    app.log.error(err);
    return reply.status(500).send({ error: 'Greška na poslužitelju' });
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/config', async () => ({ subscriptionsEnabled: config.subscriptionsEnabled, subscriptionPriceEur: config.subscriptionPriceEur, freePhotos: config.freePhotos, buildingZoneWms: config.buildingZoneWms || null, confirmDays: 30 }));
  await app.register(authRoutes);
  await app.register(phoneRoutes);
  await app.register(parcelRoutes);
  await app.register(listingRoutes);
  await app.register(messageRoutes);
  await app.register(adminRoutes);
  await app.register(alertRoutes);
  await app.register(shareRoutes);
  await app.register(exploreRoutes);
  await app.register(marketRoutes);
  await app.register(accountRoutes);
  await app.register(insightRoutes);
  await app.register(leadRoutes);
  await app.register(sloveniaRoutes);
  await app.register(weatherRoutes);

  // U produkciji API poslužuje i izgrađenu PWA (web/dist).
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api') || req.url.startsWith('/tiles') || req.url.startsWith('/o/')) return reply.status(404).send({ error: 'Nije pronađeno' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}

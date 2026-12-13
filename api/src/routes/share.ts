import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one } from '../db.js';
import { publicName } from '../lib/auth.js';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const eur = (n: number) => new Intl.NumberFormat('hr-HR').format(n) + ' €';

/** Oblik čestice kao SVG put u okviru 0..1000 (isti postupak kao u aplikaciji). */
function shapePath(geom: any): string {
  const polys: number[][][][] = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
  const outer = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
  const lat0 = (outer.reduce((s, c) => s + c[1], 0) / outer.length) * (Math.PI / 180);
  const pts = outer.map(([x, y]) => [x * Math.cos(lat0), -y]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1;
  const k = 860 / span, ox = (1000 - (Math.max(...xs) - minX) * k) / 2, oy = (1000 - (Math.max(...ys) - minY) * k) / 2;
  return 'M' + pts.map(([x, y]) => `${Math.round((x - minX) * k + ox)},${Math.round((y - minY) * k + oy)}`).join('L') + 'Z';
}

/**
 * 8. Dijeljenje oglasa: /o/:id je samostalna stranica (bez aplikacije i prijave) s oblikom čestice,
 * naslovnom fotografijom i oznakama za lijep pregled u WhatsAppu i na Facebooku.
 */
export async function shareRoutes(app: FastifyInstance) {
  app.get('/o/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).safeParse(req.params).data ?? { id: '' };
    const l = id ? await one(
      `SELECT l.id, l.title, l.price_eur, l.owner_quote, l.kind, u.display_name,
              (SELECT ST_AsGeoJSON(ST_Union(p.geom), 6)::json FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS geometry,
              (SELECT string_agg(p.broj, ', ' ORDER BY p.broj) FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS brojevi,
              (SELECT min(p.id) FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS parcel_id,
              (SELECT sum(p.area_m2) FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS area,
              (SELECT k.name FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id WHERE lp.listing_id = l.id LIMIT 1) AS ko,
              (SELECT ph.id FROM listing_photo ph WHERE ph.listing_id = l.id ORDER BY ph.pos, ph.created_at LIMIT 1) AS photo
       FROM live_listing l JOIN app_user u ON u.id = l.owner_id WHERE l.id = $1`, [id]) : null;
    reply.type('text/html; charset=utf-8');
    if (!l) return reply.status(404).send('<!DOCTYPE html><meta charset="utf-8"><title>zemljica</title><p style="font-family:sans-serif;padding:24px">Ovaj oglas više nije aktivan.</p>');
    const origin = `${req.protocol}://${req.headers.host}`;
    const img = l.photo ? `${origin}/api/listings/${l.id}/photos/${l.photo}` : '';
    const desc = `${l.owner_quote ? `„${l.owner_quote}” ` : ''}k.č. ${l.brojevi}, ${l.ko} · ${new Intl.NumberFormat('hr-HR').format(Math.round(l.area))} m² · ${eur(l.price_eur)}`;
    return reply.send(`<!DOCTYPE html><html lang="hr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(l.title)} · zemljica</title>
<meta property="og:title" content="${esc(l.title)} · ${esc(eur(l.price_eur))}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:url" content="${esc(origin + '/o/' + l.id)}">${img ? `<meta property="og:image" content="${esc(img)}">` : ''}
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;800&family=IBM+Plex+Mono&display=swap" rel="stylesheet">
<style>body{margin:0;font-family:'Bricolage Grotesque',system-ui,sans-serif;background:#fff;color:#14213D}header{background:#14213D;color:#fff;padding:16px 20px 20px;border-radius:0 0 28px 28px;font-weight:800;font-size:24px}header small{font-weight:500;font-size:12px;color:#D8DCE6}
main{max-width:560px;margin:0 auto;padding:18px;display:flex;flex-direction:column;gap:14px}img{width:100%;border-radius:22px;display:block}svg{width:100%;max-width:340px;align-self:center}
h1{margin:0;font-size:26px;line-height:1.05}.q{font-size:22px;font-weight:800;margin:0}.m{font-family:'IBM Plex Mono',monospace;font-size:14px}.p{font-family:'IBM Plex Mono',monospace;font-size:26px}
a.b{display:block;text-align:center;background:#FF5A36;color:#14213D;font-weight:800;text-decoration:none;padding:16px;border-radius:28px;font-size:17px}small.s{color:#4A5570}</style></head>
<body><header>zemljica <small>by Landkin</small></header><main>
${img ? `<img src="${esc(img)}" alt="">` : ''}
<svg viewBox="0 0 1000 1000" aria-label="Oblik čestice"><path d="${shapePath(l.geometry)}" fill="#FFE1D6" stroke="#14213D" stroke-width="8" stroke-linejoin="round"/></svg>
${l.owner_quote ? `<p class="q">„${esc(l.owner_quote)}”</p>` : ''}
<h1>${esc(l.title)}</h1>
<div class="m">k.č. ${esc(l.brojevi)} · K.O. ${esc(l.ko)} · ${esc(new Intl.NumberFormat('hr-HR').format(Math.round(l.area)))} m²</div>
<div class="p">${esc(eur(l.price_eur))}</div>
<small class="s">${esc(publicName(l.display_name))} prodaje izravno, provjereno vlasništvo. Bez agencije i bez provizije.</small>
<a class="b" href="/?cestica=${esc(l.parcel_id)}">Otvori na karti i javi se vlasniku</a>
<small class="s">Sadrži podatke Državne geodetske uprave.</small>
</main></body></html>`);
  });
}

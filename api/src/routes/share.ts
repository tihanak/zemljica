import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one } from '../db.js';
import { publicName } from '../lib/auth.js';
import { isLand, isUnit, priceText } from '../lib/land.js';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Boja zemlje i teksta na njoj, kao u web/src/brand.ts. */
const LAND: Record<string, [string, string]> = {
  maslinik: ['#A9BF3A', '#12222E'], vocnjak: ['#A9BF3A', '#12222E'], vinograd: ['#8C1F56', '#FFFFFF'], oranica: ['#FFC91F', '#12222E'],
  livada: ['#3DBB74', '#12222E'], suma: ['#0F6A50', '#FFFFFF'],
  ...Object.fromEntries(['kuca', 'stan', 'vikendica', 'stara', 'imanje'].map((k) => [k, ['#D4342C', '#FFFFFF']])),
  ...Object.fromEntries(['poslovni', 'hala', 'turizam', 'zgrada', 'garaza'].map((k) => [k, ['#2B5FA8', '#FFFFFF']])),
};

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

/** Tekstovi stranice. Engleska verzija (?lang=en) ima svoje ime i natpis, kao i aplikacija. */
const TEXT = {
  hr: {
    name: 'zemljica', slogan: 'Stavi šapu na svoju zemljicu', art: '', gone: 'Ovaj oglas više nije aktivan.', parcel: 'k.č.', shape: 'Oblik čestice', own: '',
    prodaja: 'prodaje', najam: 'iznajmljuje', zakup: 'daje u zakup', exchange: 'Moguća je i zamjena.', direct: 'izravno, bez agencije i bez provizije.', verified: 'Provjereni vlasnik.', unverified: 'Vlasništvo još nije provjereno.',
    open: 'Otvori na karti i javi se vlasniku', source: 'Sadrži podatke Državne geodetske uprave.', other: 'EN', otherLabel: 'Switch to English',
  },
  en: {
    name: 'Kinland', slogan: 'Get your paws on your land', art: '-en', gone: 'This listing is no longer active.', parcel: 'parcel', shape: 'Parcel outline', own: 'The title and quote are the owner’s own words and are not translated.',
    prodaja: 'is selling', najam: 'is renting it out', zakup: 'is leasing it out', exchange: 'An exchange is also possible.', direct: 'directly, with no agency and no commission.', verified: 'Verified owner.', unverified: 'Ownership not verified yet.',
    open: 'Open on the map and message the owner', source: 'Contains data of the State Geodetic Administration.', other: 'HR', otherLabel: 'Prebaci na hrvatski',
  },
};

/**
 * 8. Dijeljenje oglasa: /o/:id je samostalna stranica (bez aplikacije i prijave) s oblikom čestice,
 * naslovnom fotografijom i oznakama za lijep pregled u WhatsAppu i na Facebooku.
 */
export async function shareRoutes(app: FastifyInstance) {
  app.get('/o/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).safeParse(req.params).data ?? { id: '' };
    const en = (req.query as { lang?: string }).lang === 'en', t = TEXT[en ? 'en' : 'hr'];
    const l = id ? await one(
      `SELECT l.id, l.title, l.deal, l.exchange, l.price_eur, l.owner_quote, l.land_type, l.property, l.verified_at, u.display_name,
              (SELECT ST_AsGeoJSON(ST_Union(p.geom), 6)::json FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS geometry,
              (SELECT string_agg(p.broj, ', ' ORDER BY p.broj) FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS brojevi,
              (SELECT min(p.id) FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS parcel_id,
              (SELECT sum(p.area_m2) FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id WHERE lp.listing_id = l.id) AS area,
              (SELECT k.name FROM listing_parcel lp JOIN parcel p ON p.id = lp.parcel_id JOIN cadastral_municipality k ON k.id = p.ko_id WHERE lp.listing_id = l.id LIMIT 1) AS ko,
              (SELECT ph.id FROM listing_photo ph WHERE ph.listing_id = l.id ORDER BY ph.pos, ph.created_at LIMIT 1) AS photo
       FROM live_listing l JOIN app_user u ON u.id = l.owner_id WHERE l.id = $1`, [id]) : null;
    reply.type('text/html; charset=utf-8');
    if (!l) return reply.status(404).send(`<!DOCTYPE html><html lang="${en ? 'en' : 'hr'}"><meta charset="utf-8"><title>${t.name}</title><p style="font-family:sans-serif;padding:24px">${t.gone}</p></html>`);
    const price = priceText(l.price_eur, l.deal, l.land_type, en), offers = l.deal !== 'najam' ? t.prodaja : isLand(l.land_type) ? t.zakup : t.najam;
    const land = LAND[l.land_type] ?? LAND.livada;
    // kod stana ili prostora kupca zanima njegova površina, a ne površina čestice
    const m2 = isUnit(l.land_type) ? Number(l.property?.living_m2 ?? 0) : Number(l.area);
    const area = m2 ? `${new Intl.NumberFormat(en ? 'en-GB' : 'hr-HR').format(Math.round(m2))} m²` : '';
    const origin = `${req.protocol}://${req.headers.host}`;
    const img = l.photo ? `${origin}/api/listings/${l.id}/photos/${l.photo}` : '';
    const desc = `${l.owner_quote ? `${en ? '“' : '„'}${l.owner_quote}” ` : ''}${t.parcel} ${l.brojevi}, ${l.ko}${area && ` · ${area}`} · ${price}${l.exchange ? `. ${t.exchange}` : ''}`;
    return reply.send(`<!DOCTYPE html><html lang="${en ? 'en' : 'hr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(l.title)} · ${t.name}</title>
<meta property="og:title" content="${esc(l.title)} · ${esc(price)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:url" content="${esc(origin + '/o/' + l.id + (en ? '?lang=en' : ''))}">${img ? `<meta property="og:image" content="${esc(img)}">` : ''}
<style>@font-face{font-family:"Sofia Sans";font-weight:1 1000;src:url(/fonts/sofia-sans-latin-ext.woff2);unicode-range:U+0100-02BA,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C4}
@font-face{font-family:"Sofia Sans";font-weight:1 1000;src:url(/fonts/sofia-sans-latin.woff2);unicode-range:U+0000-00FF,U+2000-206F,U+20AC,U+2212}
@font-face{font-family:"Sofia Sans Extra Condensed";font-weight:1 1000;src:url(/fonts/sofia-sans-extra-condensed-latin-ext.woff2);unicode-range:U+0100-02BA,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C4}
@font-face{font-family:"Sofia Sans Extra Condensed";font-weight:1 1000;src:url(/fonts/sofia-sans-extra-condensed-latin.woff2);unicode-range:U+0000-00FF,U+2000-206F,U+20AC,U+2212}
*{box-sizing:border-box}body{margin:0;font:400 16px/1.4 "Sofia Sans",system-ui,sans-serif;background:${land[0]};color:${land[1]}}
header{background:#17384F;padding:14px 20px;display:flex;align-items:center;gap:10px}header span{display:grid;gap:6px;flex:1;min-width:0}header a{flex:none;border:1.5px solid #CDD5D9;border-radius:4px;color:#F1E9D8;font-weight:700;text-decoration:none;padding:12px}header img{flex:none;display:block;width:auto;max-width:100%}.q,.p,h1{font-family:"Sofia Sans Extra Condensed","Arial Narrow",sans-serif;font-weight:800}
main{max-width:560px;margin:0 auto;padding:20px;display:flex;flex-direction:column;gap:16px}img{width:100%;display:block}svg{width:100%;max-width:300px;align-self:center}
.q{font-size:44px;line-height:.94;margin:0;text-wrap:balance}.p{font-size:64px;line-height:.86}h1{font-size:26px;line-height:1;margin:0}
a.b{display:block;text-align:center;background:#12222E;color:#fff;font-weight:700;text-decoration:none;padding:17px;border-radius:4px;font-size:18px}small.s{font-size:14px}</style></head>
<body><header><img src="/logo/znak.svg" alt="" width="46" height="50"><span><img src="/logo/natpis${t.art}.svg" alt="${t.name}" height="30"><img src="/logo/slogan${t.art}.svg" alt="${t.slogan}" height="25"></span><a href="/o/${esc(l.id)}?lang=${en ? 'hr' : 'en'}" lang="${en ? 'hr' : 'en'}" aria-label="${t.otherLabel}">${t.other}</a></header><main>
${img ? `<img src="${esc(img)}" alt="">` : ''}
${l.owner_quote ? `<p class="q">${en ? '“' : '„'}${esc(l.owner_quote)}”</p>` : ''}
<div class="p">${esc(price)}</div>
${l.exchange ? `<div><b>${t.exchange}</b></div>` : ''}
<h1>${esc(l.title)}</h1>
<div>${t.parcel} ${esc(l.brojevi)}, K.O. ${esc(l.ko)}${area && `, ${esc(area)}`}</div>
<svg viewBox="0 0 1000 1000" role="img" aria-label="${t.shape}"><path d="${shapePath(l.geometry)}" fill="#fff" stroke="#12222E" stroke-width="14" stroke-linejoin="round"/></svg>
<small class="s">${esc(publicName(l.display_name))} ${offers} ${t.direct} <b>${l.verified_at ? t.verified : t.unverified}</b>${t.own && ` ${t.own}`}</small>
<a class="b" href="/?cestica=${esc(l.parcel_id)}&amp;oglas=${esc(l.id)}${en ? '&amp;lang=en' : ''}">${t.open}</a>
<small class="s">${t.source}</small>
</main></body></html>`);
  });
}

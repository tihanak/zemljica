/**
 * Minimalni parser za GML 2 datoteke iz DGU ATOM paketa (ko-XXXXXX.zip).
 * Datoteke su ravne WFS 1.0 FeatureCollection strukture (oss:CESTICE, oss:NACINI_UPORABE, ...),
 * s geometrijom u HTRS96/TM (EPSG:3765). Ne treba GDAL.
 */

export interface GmlFeature {
  props: Record<string, string>;
  /** WKT u izvornom koordinatnom sustavu (EPSG:3765) ili null ako nema poligona */
  wkt: string | null;
}

const FEATURE_RE = /<gml:featureMember>([\s\S]*?)<\/gml:featureMember>/g;
const PROP_RE = /<oss:([A-Z_]+)>([^<]*)<\/oss:\1>/g;
const POLYGON_RE = /<gml:Polygon[^>]*>([\s\S]*?)<\/gml:Polygon>/g;
const OUTER_RE = /<gml:outerBoundaryIs>[\s\S]*?<gml:coordinates[^>]*>([^<]*)<\/gml:coordinates>/;
const INNER_RE = /<gml:innerBoundaryIs>[\s\S]*?<gml:coordinates[^>]*>([^<]*)<\/gml:coordinates>/g;

function ring(coords: string): string {
  // GML 2: "x,y x,y ..." -> WKT "x y, x y"
  return '(' + coords.trim().split(/\s+/).map((p) => p.replace(',', ' ')).join(', ') + ')';
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

export function parseFeatures(xml: string): GmlFeature[] {
  const out: GmlFeature[] = [];
  for (const m of xml.matchAll(FEATURE_RE)) {
    const body = m[1];
    const props: Record<string, string> = {};
    for (const p of body.matchAll(PROP_RE)) props[p[1]] = decodeXml(p[2]).trim();
    const polys: string[] = [];
    for (const pm of body.matchAll(POLYGON_RE)) {
      const outer = OUTER_RE.exec(pm[1]);
      if (!outer) continue;
      const rings = [ring(outer[1])];
      for (const inner of pm[1].matchAll(INNER_RE)) rings.push(ring(inner[1]));
      polys.push('(' + rings.join(', ') + ')');
    }
    out.push({ props, wkt: polys.length ? `MULTIPOLYGON(${polys.join(', ')})` : null });
  }
  return out;
}

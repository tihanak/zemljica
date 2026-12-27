/**
 * Slovenija, samo pregled (Ivanov maps.slovenia): čestice iz javnog GURS WFS-a
 * (Kataster nepremičnin, CC BY 4.0) u krugu ±420 m oko točke, u D96/TM (EPSG:3794).
 * Ne sprema se u bazu i ne može se prodavati ni pratiti.
 */
export const GURS_WFS = 'https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs';
export const SI_HALF_M = 420;
export const SI_MAX = 1200;

/** Okvir Slovenije u EPSG:3794 (kao u Ivanovom kodu). */
export const inSlovenia = (x: number, y: number) => x > 365000 && x < 630000 && y > 27000 && y < 200000;

export const gursUrl = (x: number, y: number) => {
  const box = [x - SI_HALF_M, y - SI_HALF_M, x + SI_HALF_M, y + SI_HALF_M].map((v) => v.toFixed(1)).join(',');
  return `${GURS_WFS}?service=WFS&version=2.0.0&request=GetFeature&typeNames=SI.GURS.KN:PARCELE&count=${SI_MAX}&bbox=${box},urn:ogc:def:crs:EPSG::3794`;
};

export interface SiParcel {
  ko_id: string;
  broj: string;
  area_m2: number | null;
  ko_name: string;
  /** WKT u EPSG:3794 */
  wkt: string;
}

const text = (xml: string, tag: string) => {
  const m = new RegExp(`<(?:[\\w.-]+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:[\\w.-]+:)?${tag}>`).exec(xml);
  return m ? m[1].trim() : '';
};
const ringWkt = (posList: string) => {
  const n = posList.trim().split(/\s+/).map(Number);
  const pts: string[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) pts.push(`${n[i]} ${n[i + 1]}`);
  return pts.length >= 4 ? `(${pts.join(', ')})` : null;
};

/** GML 3.2 odgovor GURS-a -> čestice. Vanjski prsten i rupe po poligonu, više poligona u MultiPolygon. */
export function parseGursParcels(xml: string): SiParcel[] {
  const out: SiParcel[] = [];
  const feat = /<(?:[\w.-]+:)?PARCELE[\s>][\s\S]*?<\/(?:[\w.-]+:)?PARCELE>/g;
  let m: RegExpExecArray | null;
  while ((m = feat.exec(xml))) {
    const f = m[0];
    const polys: string[] = [];
    for (const p of f.match(/<gml:Polygon[\s\S]*?<\/gml:Polygon>/g) ?? []) {
      const ext = /<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]*)<\/gml:posList>/.exec(p);
      const outer = ext && ringWkt(ext[1]);
      if (!outer) continue;
      const holes = [...p.matchAll(/<gml:interior>[\s\S]*?<gml:posList[^>]*>([^<]*)<\/gml:posList>/g)].map((h) => ringWkt(h[1])).filter(Boolean);
      polys.push(`(${[outer, ...holes].join(', ')})`);
    }
    if (!polys.length) continue;
    const area = parseFloat(text(f, 'POVRSINA'));
    out.push({
      ko_id: text(f, 'KO_ID'),
      broj: text(f, 'ST_PARCELE'),
      area_m2: Number.isFinite(area) ? area : null,
      ko_name: text(f, 'NAZIV'),
      wkt: `MULTIPOLYGON(${polys.join(', ')})`,
    });
  }
  return out;
}

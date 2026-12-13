import { describe, expect, it } from 'vitest';
import { parseFeatures } from '../src/import/gml.js';

const GML = `<?xml version="1.0" encoding="UTF-8"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs" xmlns:gml="http://www.opengis.net/gml" xmlns:oss="http://oss">
<gml:featureMember><oss:CESTICE fid="CESTICE.1"><oss:CESTICA_ID>1</oss:CESTICA_ID><oss:BROJ_CESTICE>769/1</oss:BROJ_CESTICE><oss:POVRSINA_GRAFICKA>100.5</oss:POVRSINA_GRAFICKA>
<oss:GEOM><gml:Polygon srsName="EPSG:3765"><gml:outerBoundaryIs><gml:LinearRing><gml:coordinates decimal="." cs="," ts=" ">0,0 10,0 10,10 0,10 0,0</gml:coordinates></gml:LinearRing></gml:outerBoundaryIs>
<gml:innerBoundaryIs><gml:LinearRing><gml:coordinates decimal="." cs="," ts=" ">2,2 4,2 4,4 2,2</gml:coordinates></gml:LinearRing></gml:innerBoundaryIs></gml:Polygon></oss:GEOM></oss:CESTICE></gml:featureMember>
<gml:featureMember><oss:NACINI_UPORABE fid="N.2"><oss:NACINA_UPORABE_ZEMLJISTA>VOĆNJAK &amp; VRT</oss:NACINA_UPORABE_ZEMLJISTA><oss:GEOM><gml:Polygon><gml:outerBoundaryIs><gml:LinearRing><gml:coordinates>0,0 1,0 1,1 0,0</gml:coordinates></gml:LinearRing></gml:outerBoundaryIs></gml:Polygon></oss:GEOM></oss:NACINI_UPORABE></gml:featureMember>
</wfs:FeatureCollection>`;

describe('DGU GML parser', () => {
  it('čita atribute i poligone s rupama', () => {
    const [p, u] = parseFeatures(GML);
    expect(p.props).toMatchObject({ CESTICA_ID: '1', BROJ_CESTICE: '769/1', POVRSINA_GRAFICKA: '100.5' });
    expect(p.wkt).toBe('MULTIPOLYGON(((0 0, 10 0, 10 10, 0 10, 0 0), (2 2, 4 2, 4 4, 2 2)))');
    expect(u.props.NACINA_UPORABE_ZEMLJISTA).toBe('VOĆNJAK & VRT');
  });
});

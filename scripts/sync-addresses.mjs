// Every street address in Miami Beach with the facts that don't change day to day:
// neighborhood, FEMA flood zone, hurricane evacuation zone, zoning, historic district and street height.
// Feeds /my-block/. Owner names and unit numbers are never requested. Refreshes every 90 days; heights already measured are kept unless --force.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, cleanText, fetchJson, isoNow } from './lib.mjs';

const CITY = 'https://gis.miamibeachfl.gov/public/rest/services/gc';
const COUNTY = 'https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/ArcGIS/rest/services';
const OUT = path.join(ROOT, 'data/addresses.json');
const USGS = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer';
const PAGE = 2000, METHOD = 3;

async function layer(url, outFields, extra = {}) {
  const all = [];
  for (;;) {
    const u = new URL(`${url}/query`);
    u.search = new URLSearchParams({ where: '1=1', outFields, returnGeometry: 'true', outSR: '4326', geometryPrecision: '6', resultOffset: all.length, resultRecordCount: PAGE, f: 'geojson', ...extra });
    const data = await fetchJson(u);
    if (!Array.isArray(data.features)) throw new Error(`${url} returned no features`);
    all.push(...data.features);
    // Some layers cap a page below the size asked for, so stop only on an empty page.
    if (!data.features.length) return all.filter(f => f.geometry);
  }
}
const rings = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat();
// Even-odd rule, so holes and multi-part shapes both work. Boxes make 10,000 × 10,000 checks fast.
export function indexShapes(features) {
  return features.map(f => {
    const rs = rings(f.geometry), xs = rs.flat().map(p => p[0]), ys = rs.flat().map(p => p[1]);
    return { p: f.properties, rs, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
}
export function at(shapes, [x, y]) {
  for (const s of shapes) {
    if (x < s.box[0] || x > s.box[2] || y < s.box[1] || y > s.box[3]) continue;
    let c = false;
    for (const r of s.rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    if (c) return s.p;
  }
  return null;
}
const table = () => { const list = [], seen = new Map(); return { list, id(v) { if (v == null || v === '') return -1; const k = JSON.stringify(v); if (!seen.has(k)) { seen.set(k, list.length); list.push(v); } return seen.get(k); } }; };
// "W 41ST ST" and "W 41 ST" are the same street in different City layers.
export const streetKey = name => cleanText(name || '').toUpperCase().replace(/(\d+)(?:ST|ND|RD|TH)\b/g, '$1')
  .replace(/\bDILIDO\b/, 'DI LIDO').replace(/\bDRCR$/, 'DRIVE CIR').replace(/^W 41 W$|^ARTHUR GODFREY RD$/, 'W 41 ST').replace(/^NORTH (?=\S+ \S)/, 'N ');
// Street height comes from the USGS 2024 airborne survey, not the City's elevation calculator:
// the calculator still lists heights from before Sunset Harbour and other streets were raised.
// Points follow the street's center line for about 16 m either side of the address, across joined segments.
const M_LAT = 110574, M_LNG = 111320 * Math.cos(25.81 * Math.PI / 180), REACH = 16, MAX_AWAY = 90;
export const streetNames = street => [...new Set([street, street.replace('HARBOUR', 'HARBOR')].flatMap(s =>
  /^[NSEW] \S+ \S/.test(s) ? [s, s.slice(2)] : [s, ...[...'NSEW'].map(d => `${d} ${s}`)]))];
export function onStreet(segments, [x, y], number = null) {
  const steps = segments.map(({ line, ranges = [] }) => {
    const pts = [];
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = [(line[i - 1][0] - x) * M_LNG, (line[i - 1][1] - y) * M_LAT], [bx, by] = [(line[i][0] - x) * M_LNG, (line[i][1] - y) * M_LAT];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n]);
    }
    return { pts, d: Math.min(...pts.map(p => Math.hypot(...p))), holds: number != null && ranges.some(([lo, hi]) => hi > 0 && number >= Math.min(lo, hi) && number <= Math.max(lo, hi)) };
  }).filter(s => s.pts.length && s.d < MAX_AWAY);
  if (!steps.length) return null;
  // A segment whose address range holds the number beats one that merely passes closer.
  const holds = steps.filter(s => s.holds), best = (holds.length ? holds : steps).sort((a, b) => a.d - b.d)[0];
  const c = best.pts.reduce((m, p) => (Math.hypot(...p) < Math.hypot(...m) ? p : m));
  const near = new Map();
  for (const s of steps) for (const p of s.pts) if (Math.hypot(p[0] - c[0], p[1] - c[1]) <= REACH) near.set(p.map(v => v.toFixed(1)).join(), p);
  const far = [...near.values()].reduce((m, p) => (Math.hypot(p[0] - c[0], p[1] - c[1]) > Math.hypot(m[0] - c[0], m[1] - c[1]) ? p : m), c);
  const ux = far[0] - c[0], uy = far[1] - c[1], order = [...near.values()].sort((p, q) => (p[0] - q[0]) * ux + (p[1] - q[1]) * uy);
  if (order.length < 5) return null;
  return { d: best.d, pts: [0, .25, .5, .75, 1].map(t => order[Math.round(t * (order.length - 1))]).map(([px, py]) => [+(x + px / M_LNG).toFixed(6), +(y + py / M_LAT).toFixed(6)]) };
}
async function elevations(points) {
  const out = [];
  for (let i = 0; i < points.length; i += 400) {
    const chunk = points.slice(i, i + 400);
    const body = new URLSearchParams({ f: 'json', geometryType: 'esriGeometryMultipoint', geometry: JSON.stringify({ points: chunk, spatialReference: { wkid: 4326 } }), returnFirstValueOnly: 'true', interpolation: 'RSP_BilinearInterpolation' });
    let samples;
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(`${USGS}/getSamples`, { method: 'POST', body, signal: AbortSignal.timeout(60_000) });
        samples = (await response.json()).samples;
        if (!Array.isArray(samples)) throw new Error('USGS returned no samples');
        // On a bad day the service answers with blanks. Every street here was surveyed, so ask again.
        if (samples.filter(s => s.value != null && String(s.value).trim() !== '').length < chunk.length * 0.8) throw new Error('USGS returned mostly blank samples');
        break;
      } catch (error) { if (attempt === 8) throw error; await new Promise(r => setTimeout(r, attempt * 5000)); }
    }
    // A blank sample must not turn into zero.
    const values = new Map(samples.filter(s => s.value != null && String(s.value).trim() !== '').map(s => [s.locationId, Number(s.value)]));
    chunk.forEach((_, n) => out.push(values.has(n) && Number.isFinite(values.get(n)) ? values.get(n) * 3.28084 : null));
  }
  return out;
}
// Bare-earth data reads the water under a bridge, so a block with any sample under half a foot, or with
// samples more than 4 ft apart (a ramp or a bridge approach), gets no height.
export const median = list => {
  const v = list.filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  return v.length < 4 || v[0] < 0.5 || v.at(-1) > 25 || v.at(-1) - v[0] > 4 ? null : Math.round(v[v.length >> 1] * 10) / 10;
};

async function main() {
  const force = process.argv.includes('--force'), known = new Map();
  try {
    const last = JSON.parse(await readFile(OUT, 'utf8'));
    if (Date.now() - new Date(last.generatedAt) < 90 * 864e5 && !process.argv.includes('--refresh') && !force) { console.log('Addresses: snapshot is under 90 days old.'); return; }
    // METHOD changes whenever heights are measured differently, which throws out the old ones.
    if (!force && last.method === METHOD) for (const [street, list] of Object.entries(last.streets)) for (const r of list) if (r[8] != null) known.set(`${r[0]} ${street}`, r[8]);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }

  const [points, centerlines, zoning, historic, evac] = [
    await layer(`${CITY}/gc_Cadastral/MapServer/3`, 'TRUE_SITE_ADDR_NO_UNIT,TRUE_SITE_ZIP_CODE', {where: 'TRUE_SITE_ADDR_NO_UNIT IS NOT NULL', orderByFields: 'OBJECTID'}),
    await layer(`${CITY}/gc_Cadastral/MapServer/2`, 'FULL_NAME,L_ADD_FROM,L_ADD_TO,R_ADD_FROM,R_ADD_TO', {orderByFields: 'OBJECTID'}),
    await layer(`${CITY}/gc_Zoning/MapServer/0`, 'ZONING_CODE'),
    await layer(`${CITY}/gc_Cadastral/MapServer/8`, 'Name'),
    await layer(`${COUNTY}/HurricaneEvacZone_gdb/FeatureServer/0`, 'ZONEID', { geometry: '-80.20,25.75,-80.11,25.88', geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects' })
  ];
  const local = async name => JSON.parse(await readFile(path.join(ROOT, `data/${name}.json`), 'utf8'));
  const hoods = (await local('neighborhoods')).features, flood = (await local('flood')).zones.features;
  const areas = indexShapes(hoods.filter(f => +f.properties.layer === 12)), subs = indexShapes(hoods.filter(f => +f.properties.layer === 11));
  const floodShapes = indexShapes(flood), zoningShapes = indexShapes(zoning), historicShapes = indexShapes(historic), evacShapes = indexShapes(evac);
  const lines = {};
  for (const f of centerlines) {
    const p = f.properties, ranges = [[+p.L_ADD_FROM, +p.L_ADD_TO], [+p.R_ADD_FROM, +p.R_ADD_TO]];
    for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) (lines[streetKey(p.FULL_NAME)] ||= []).push({ line, ranges });
  }

  // One street, one key: "41 ST", "W 41 ST" and "ARTHUR GODFREY RD" are the same road, as are "NORTH VIEW DR" and "N VIEW DR".
  const listed = new Set(points.map(f => streetKey((f.properties.TRUE_SITE_ADDR_NO_UNIT || '').replace(/^\s*\d+\s+/, ''))));
  const oneName = street => { const k = streetKey(street); return /^\d+ (ST|CT|TER|PL)$/.test(k) && listed.has('W ' + k) ? 'W ' + k : k; };
  // The street file sometimes adds or drops a direction partway along (Meridian Ave becomes N Meridian Ave), so look under each.
  const hood = table(), zone = table(), code = table(), district = table(), evacuation = table(), zips = table();
  const streets = {}, seen = new Set(), rows = [], samples = [];
  let withHeight = 0;
  for (const f of points) {
    const m = cleanText(f.properties.TRUE_SITE_ADDR_NO_UNIT || '').toUpperCase().match(/^(\d{1,5})\s+(\S+ .*)$/);
    const street = m && oneName(m[2]), id = m && `${+m[1]} ${street}`;
    if (!m || seen.has(id)) continue;
    seen.add(id);
    const pt = f.geometry.coordinates, fl = at(floodShapes, pt);
    const near = onStreet(streetNames(street).flatMap(k => lines[k] || []), pt, +m[1]);
    const row = [+m[1], Math.round((pt[0] + 80.2) * 1e5), Math.round((pt[1] - 25.7) * 1e5),
      hood.id([at(areas, pt)?.name || '', at(subs, pt)?.name || ''].filter(Boolean)), zone.id(fl && { zone: fl.zone, bfe: fl.bfe, sub: fl.sub }),
      evacuation.id(at(evacShapes, pt)?.ZONEID), code.id(at(zoningShapes, pt)?.ZONING_CODE), district.id(at(historicShapes, pt)?.Name), null,
      zips.id((f.properties.TRUE_SITE_ZIP_CODE || '').slice(0, 5))];
    (streets[street] ||= []).push(row); rows.push(row);
    // Skip addresses whose street line is far away; a wrong height is worse than none.
    if (known.has(id)) { row[8] = known.get(id); withHeight++; }
    else if (near) samples.push({ row, pts: near.pts });
  }
  const heights = await elevations(samples.flatMap(s => s.pts));
  samples.forEach((s, i) => { s.row[8] = median(heights.slice(i * 5, i * 5 + 5)); if (s.row[8] != null) withHeight++; });
  const count = rows.length;
  if (count < 9000 || withHeight / count < 0.85) throw new Error(`Addresses failed validation: ${count} addresses, ${withHeight} with a street height.`);
  for (const list of Object.values(streets)) list.sort((a, b) => a[0] - b[0]);
  // One row per number; City names kept as published except two misspellings.
  const fixed = { 'Orchad Park': 'Orchard Park', 'FLAMINGO DRIVE': 'Flamingo Drive', 'Biscayne Beach Neighborhood Association': 'Biscayne Beach' };
  const areaNames = { LAGorce: 'La Gorce', BayShore: 'Bayshore', FlamingoLummus: 'Flamingo / Lummus', StarPalmHibiscus: 'Palm, Hibiscus & Star Islands', WestAvenueBayRoad: 'West Avenue / Bay Road', OceanFront: 'Oceanfront' };
  hood.list = hood.list.map(h => h.map(n => fixed[n] || areaNames[n] || n.replace(/([a-z])([A-Z])/g, '$1 $2')));
  await writeFile(OUT, JSON.stringify({
    generatedAt: isoNow(), method: METHOD, count, withHeight,
    source: { label: 'City of Miami Beach map server (addresses, zoning, historic districts), Miami-Dade County (evacuation zones) and USGS 3D Elevation Program (street height, surveyed 2024)', urls: [`${CITY}/gc_Cadastral/MapServer`, `${CITY}/gc_Zoning/MapServer`, `${COUNTY}/HurricaneEvacZone_gdb/FeatureServer/0`, USGS] },
    columns: ['number', 'lng', 'lat', 'hood', 'flood', 'evac', 'zoning', 'historic', 'streetFt', 'zip'], origin: [-80.2, 25.7],
    hood: hood.list, flood: zone.list, evac: evacuation.list, zoning: code.list, historic: district.list, zip: zips.list,
    streets: Object.fromEntries(Object.entries(streets).sort(([a], [b]) => a.localeCompare(b)))
  }) + '\n');
  console.log(`Addresses: ${count} on ${Object.keys(streets).length} streets, ${withHeight} with a street height.`);
}
if (process.env.ADDRESSES_TEST !== '1') await main();

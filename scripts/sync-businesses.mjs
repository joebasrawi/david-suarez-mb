// Local businesses layer for /map/, built from public City and County business tax records:
//  - Miami-Dade County Business Tracker (LocalBusinessTax MapServer, MUNICCODE='02'): active, non-home-business
//    storefronts with geocoded coordinates, categories, and official start dates.
//  - City of Miami Beach Business Directory API: cross-referenced by street address + name to add City BTR numbers,
//    cleaner DBA names, and specific City business types when available.
//  - data/featured-businesses.json: optional curated independent-business spotlights from David's office.
// Privacy: home businesses, short-term rentals, apartments/condos, holding companies, and all personal owner names,
// phone numbers, emails and mailing addresses are excluded.
import { readFile } from 'node:fs/promises';
import { cleanText, fetchJson, isoNow, writeSnapshot } from './lib.mjs';

const COUNTY_URL = 'https://gis.miamidade.gov/arcgis/rest/services/BusinessTracker/MapServer/0/query';
const CITY_DIR_BASE = 'https://api.miamibeachfl.gov/businessdirectoryapi/api/licenses/page';
const CITY_LIMITS_URL = 'https://gis.miamibeachfl.gov/public/rest/services/gc/gc_Cadastral/MapServer/0/query?where=1%3D1&outFields=OBJECTID&returnGeometry=true&outSR=4326&geometryPrecision=6&maxAllowableOffset=0.00015&f=geojson';

// Public-facing storefront categories only (no apartments, STRs, holding firms, contractors, ATMs, vending, offices).
const CATEGORY_MAP = {
  'EATING ESTABLISHMENT': 'food',
  'FOOD PRODUCTS MFG / PROCESS': 'food',
  'LUNCH WAGON / TRUCK': 'food',
  'RETAIL SALES': 'retail',
  'PHARMACY': 'retail',
  'BARBER / BEAUTY SHOP /SERVICE': 'care',
  'FITNESS CENTER (NON MEMBER)': 'care',
  'FITNESS CENTER (MEMBERSHIP)': 'care',
  'TATTOO STUDIO': 'care',
  'MASSAGE ESTABLISHMENT': 'care',
  'DANCING OR ENTERTAINMENT': 'culture',
  'AMUSMNT FACILITY/DEV (NONCOIN)': 'culture',
  'MOVIE / MULTI THEATRE': 'culture',
  'AUDITORIUM/PLAYHOUSE/STADIUM': 'culture',
  'CLEANER/LAUNDRY/ALTERATIONS': 'service',
  'CHILD DAY CARE FACILITY': 'service',
  'VETERINARY CLINIC': 'service',
  'AUTO / TRUCK / VAN SERVICE': 'service',
  'LOCKSMITH SERVICE': 'service',
  'PHYSICAL/OCCUP THERAPY CTR': 'service'
};

const CITY_SUBTYPE_SKIP = /\b(SHORT[- ]TERM RENTAL|APARTMENT|ROOMING|HOTEL ROOMS|VENDING|LAUNDRY \(EACH MACHINE\))\b/i;

const ACRONYMS = new Set([
  'CVS', 'BBQ', 'VIP', 'NYC', 'SOBE', 'MB', 'FL', 'US', 'USA', 'TV', 'DJ', 'MD', 'DDS', 'CPA', 'IV', 'II', 'III',
  'ATM', 'YMCA', 'JCC', 'SPA', 'GNC', 'UPS', 'FEDEX', 'AT&T', 'T-MOBILE', 'WAG', 'KFC', 'IHOP', 'B&B', 'A&W', 'C&C'
]);
const SMALL_WORDS = new Set(['and', 'of', 'the', 'at', 'by', 'for', 'in', 'on', 'to', 'de', 'del', 'la', 'las', 'el', 'los', 'y', 'en']);

function smartTitle(raw) {
  let cleaned = cleanText(raw || '')
    .replace(/\s+C\/O\b.*$/i, '')
    .replace(/^.*?(?:\bD\/?B\/?A\.?|\/DBA)\s+/i, '')
    .replace(/\s+\bD\/?B\/?A\.?\s*$/i, '')
    .replace(/[\s,]+(?:LLC|L\.L\.C\.|INC\.?|CORP\.?|CORPORATION|LTD\.?|LP|L\.P\.|PA|P\.A\.|CO\.?)\s*$/i, '')
    .replace(/[\s,]+(?:LLC|L\.L\.C\.|INC\.?|CORP\.?|CORPORATION|LTD\.?|CO\.?)\s*$/i, '')
    .replace(/\s+#?\d{4,}\s*$/, '')
    .trim();
  // Clean duplicated "Name - Name ..." DBA prefixes (e.g., "CUBATON - CUBATÓN SANDWICH SHOP")
  const dashParts = cleaned.split(/\s+[-–—]\s+/);
  if (dashParts.length === 2) {
    const a = dashParts[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const b = dashParts[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (a.length >= 4 && b.startsWith(a)) cleaned = dashParts[1];
  }
  if (!cleaned) return '';
  return cleaned.split(/\s+/).map((word, idx) => {
    const bare = word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    const upper = bare.toUpperCase();
    if (ACRONYMS.has(upper)) return word.replace(bare, upper);
    const lower = word.toLowerCase();
    if (idx > 0 && SMALL_WORDS.has(lower)) return lower;
    return lower
      .replace(/(^|[-\/(])([a-z\u00e0-\u00ff])/g, (_, sep, ch) => sep + ch.toUpperCase())
      .replace(/^(o'|d'|mc)([a-z])/i, (_, pre, ch) => pre[0].toUpperCase() + pre.slice(1).toLowerCase() + ch.toUpperCase());
  }).join(' ');
}

function formatAddress(addr, addr2) {
  const raw = cleanText([addr, addr2].filter(Boolean).join(' '));
  if (!raw) return '';
  return raw.toLowerCase()
    .replace(/\b([a-z])/g, m => m.toUpperCase())
    .replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, n, suf) => n + suf.toLowerCase())
    .replace(/\b(Nw|Ne|Sw|Se|Ph|Ste|Apt|Fl)\b/g, m => ({ Nw: 'NW', Ne: 'NE', Sw: 'SW', Se: 'SE', Ph: 'PH', Ste: 'Ste', Apt: 'Apt', Fl: 'FL' }[m] || m));
}

function formatSubtype(occ, cat, cityType) {
  const pick = cleanText(cityType || occ || '');
  if (
    pick
    && !/^expires\b/i.test(pick)
    && !/^eating establishment$/i.test(pick)
    && !/^retail sales$/i.test(pick)
    && !/^service station$/i.test(pick)
    && !/,/.test(pick)
    && pick.length <= 36
  ) {
    return pick.toLowerCase()
      .replace(/\s*\/\s*/g, ' / ')
      .replace(/(^|[ /(-])([a-z])/g, (_, s, c) => s + c.toUpperCase())
      .replace(/\b(No Later Than \d+[ap]m)\b/gi, '')
      .replace(/\s*\(\s*\)\s*/g, '')
      .trim();
  }
  const fallback = {
    'EATING ESTABLISHMENT': 'Restaurant & dining',
    'FOOD PRODUCTS MFG / PROCESS': 'Bakery & food maker',
    'LUNCH WAGON / TRUCK': 'Food truck & cart',
    'RETAIL SALES': 'Retail shop',
    'PHARMACY': 'Pharmacy',
    'BARBER / BEAUTY SHOP /SERVICE': 'Barber & beauty salon',
    'FITNESS CENTER (NON MEMBER)': 'Fitness studio',
    'FITNESS CENTER (MEMBERSHIP)': 'Fitness center',
    'TATTOO STUDIO': 'Tattoo studio',
    'MASSAGE ESTABLISHMENT': 'Spa & massage',
    'DANCING OR ENTERTAINMENT': 'Music & nightlife',
    'AMUSMNT FACILITY/DEV (NONCOIN)': 'Entertainment',
    'MOVIE / MULTI THEATRE': 'Movie theater',
    'AUDITORIUM/PLAYHOUSE/STADIUM': 'Theater & venue',
    'CLEANER/LAUNDRY/ALTERATIONS': 'Cleaners & tailoring',
    'CHILD DAY CARE FACILITY': 'Child care',
    'VETERINARY CLINIC': 'Veterinary clinic',
    'AUTO / TRUCK / VAN SERVICE': 'Auto service',
    'LOCKSMITH SERVICE': 'Locksmith',
    'PHYSICAL/OCCUP THERAPY CTR': 'Physical therapy'
  };
  return fallback[cat] || 'Local business';
}

const normAddr = s => cleanText(s || '').toUpperCase()
  .replace(/\b(STE|SUITE|UNIT|APT|PH|FL|FLOOR|RM|ROOM)\b.*$/i, '')
  .replace(/\bAVENUE\b/g, 'AVE').replace(/\bSTREET\b/g, 'ST').replace(/\bROAD\b/g, 'RD')
  .replace(/\bDRIVE\b/g, 'DR').replace(/\bBOULEVARD\b/g, 'BLVD').replace(/\bCOURT\b/g, 'CT')
  .replace(/\bTERRACE\b/g, 'TER').replace(/\bPLACE\b/g, 'PL').replace(/\bLANE\b/g, 'LN')
  .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const normName = s => cleanText(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');

const inPoly = (pt, geom) => {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  let c = false;
  for (const rings of polys) for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > pt[1]) !== (r[j][1] > pt[1]) && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
};

const NICE_DISTRICT = {
  SouthPointe: 'South of Fifth',
  FlamingoLummus: 'Flamingo / Lummus',
  CityCenter: 'City Center',
  WestAvenueBayRoad: 'West Avenue',
  OceanFront: 'Mid-Beach',
  BayShore: 'Bayshore',
  LAGorce: 'La Gorce',
  Nautilus: 'Nautilus',
  NorthShore: 'North Beach',
  NormandyIsles: 'Normandy Isle',
  NormandyShores: 'Normandy Shores',
  BiscaynePoint: 'Biscayne Point',
  StarPalmHibiscus: 'Palm & Hibiscus Islands',
  SouthVenetianIslands: 'Venetian Islands',
  'Sunset Harbor': 'Sunset Harbour',
  'Mid Beach': 'Mid-Beach',
  'Orchad Park': 'Orchard Park',
  'FLAMINGO DRIVE': 'Flamingo Drive',
  'West Ave Neighborhood': 'West Avenue',
  'Biscayne Beach Neighborhood Association': 'Biscayne Beach'
};

function areaForLat(lat) {
  if (lat >= 25.844) return 'North Beach';
  if (lat >= 25.798) return 'Mid-Beach';
  return 'South Beach';
}

// 1. Load Miami Beach city limits (so mis-geocoded mainland/Fisher Island points never appear) and neighborhoods.
let cityLimitsGeom = null;
try {
  const limitsFc = await fetchJson(CITY_LIMITS_URL);
  cityLimitsGeom = limitsFc.features?.[0]?.geometry || null;
} catch { /* fall back to neighborhood polygons */ }

const neighborhoodsData = JSON.parse(await readFile(new URL('../data/neighborhoods.json', import.meta.url), 'utf8'));
const nbPolys = (neighborhoodsData.features || [])
  .filter(f => f.geometry && f.properties?.name)
  .sort((a, b) => (a.properties.layer || 99) - (b.properties.layer || 99));

const inMiamiBeach = (lng, lat) => {
  if (cityLimitsGeom) return inPoly([lng, lat], cityLimitsGeom);
  return nbPolys.some(f => inPoly([lng, lat], f.geometry));
};

function neighborhoodFor(lng, lat) {
  for (const f of nbPolys) {
    if (inPoly([lng, lat], f.geometry)) {
      const raw = f.properties.name;
      return NICE_DISTRICT[raw] || raw;
    }
  }
  return areaForLat(lat);
}

// 2. Fetch active, non-home Miami Beach storefronts from Miami-Dade Business Tracker.
const catsSql = Object.keys(CATEGORY_MAP).map(c => `'${c}'`).join(',');
const where = `MUNICCODE='02' AND ACCSTATUS='Active' AND RCPTSTATUS='Active' AND (BUSFLAG IS NULL OR BUSFLAG NOT LIKE '%Home Business%') AND CATGRYNAME IN (${catsSql})`;

const rawCounty = [];
for (let offset = 0; offset < 10000; offset += 1000) {
  const u = new URL(COUNTY_URL);
  u.search = new URLSearchParams({
    where,
    outFields: 'OBJECTID,FOLIO,RECEIPTNO,ACCOUNTNO,BUSNAME,BUSADDR,BUSADDR2,ZIPCODE,CATGRYNAME,OCCDESC,BUSSDATE,NEWBUS,PAIDSTATUS,LAT,LON,YEAR',
    resultOffset: String(offset),
    resultRecordCount: '1000',
    orderByFields: 'OBJECTID ASC',
    f: 'json'
  });
  const d = await fetchJson(u);
  const feats = d.features || [];
  rawCounty.push(...feats.map(f => f.attributes));
  if (feats.length < 1000) break;
}

if (rawCounty.length < 500) {
  throw new Error(`Expected 1,000+ Miami Beach storefronts from Business Tracker, got ${rawCounty.length}.`);
}

// 3. Cross-check against City of Miami Beach Business Directory API (non-fatal enrichment for DBA & City BTR number).
const cityByAddr = new Map();
let cityMatchedPool = 0;
try {
  const firstRes = await fetch(`${CITY_DIR_BASE}/0/1000?`, { signal: AbortSignal.timeout(25000) });
  if (firstRes.ok) {
    const total = Number(firstRes.headers.get('X-InlineCount')) || 0;
    const rows = await firstRes.json();
    const pages = Math.min(12, Math.ceil(total / 1000));
    for (let p = 1; p < pages; p++) {
      const r = await fetch(`${CITY_DIR_BASE}/${p * 1000}/1000?`, { signal: AbortSignal.timeout(25000) });
      if (!r.ok) break;
      rows.push(...(await r.json()));
    }
    for (const row of rows) {
      if (!['Active', 'Pending'].includes(row.licenseStatus)) continue;
      if (CITY_SUBTYPE_SKIP.test(row.primaryBusinessType || '')) continue;
      const key = normAddr(`${row.addressLine1 || ''} ${row.addressLine2 || ''}`);
      if (!key) continue;
      if (!cityByAddr.has(key)) cityByAddr.set(key, []);
      cityByAddr.get(key).push({
        company: cleanText(row.companyName || ''),
        dba: cleanText(row.dba || ''),
        btr: cleanText(row.licenseNumber || ''),
        status: row.licenseStatus,
        type: cleanText(row.primaryBusinessType || '')
      });
      cityMatchedPool++;
    }
  }
} catch (err) {
  console.warn(`City Business Directory enrichment skipped (${err.message}); continuing with County Business Tracker.`);
}

function matchCity(addrKey, busName) {
  const list = cityByAddr.get(addrKey);
  if (!list || !list.length) return null;
  const target = normName(busName);
  if (!target) return null;
  const targetPrefix = target.slice(0, 8);
  let best = null;
  for (const row of list) {
    const c = normName(row.company);
    const d = normName(row.dba);
    if (d && (d === target || d.includes(target) || target.includes(d))) return row;
    if (c && (c === target || c.includes(target) || target.includes(c))) best = row;
    else if (targetPrefix.length >= 5 && ((d && d.startsWith(targetPrefix)) || (c && c.startsWith(targetPrefix)))) best ||= row;
  }
  return best;
}

// 4. Clean, enrich, deduplicate, and tag neighborhoods.
const nowMs = Date.now();
const todayIso = new Date(nowMs).toISOString().slice(0, 10);
const yearMs = 365.25 * 86400 * 1000;
const minValidDate = Date.UTC(1950, 0, 1);

const dedup = new Map();
let cityEnriched = 0;
for (const a of rawCounty) {
  const lat = Number(a.LAT), lon = Number(a.LON);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  if (!inMiamiBeach(lon, lat)) continue;
  const cat = CATEGORY_MAP[a.CATGRYNAME];
  if (!cat) continue;
  const rawName = cleanText(a.BUSNAME || '');
  const address = formatAddress(a.BUSADDR, a.BUSADDR2);
  if (!rawName || !address) continue;

  const addrKey = normAddr(a.BUSADDR);
  const cityHit = matchCity(addrKey, rawName);
  if (cityHit) cityEnriched++;

  const displayName = smartTitle((cityHit?.dba && cityHit.dba.length >= 2) ? cityHit.dba : rawName) || smartTitle(rawName);
  if (!displayName) continue;

  const dedupKey = `${normName(displayName)}|${addrKey}`;
  const startMs = Number(a.BUSSDATE);
  const validStart = Number.isFinite(startMs) && startMs >= minValidDate && startMs <= nowMs + 86400 * 1000 * 60;
  const since = validStart ? new Date(startMs).toISOString().slice(0, 10) : null;

  const prev = dedup.get(dedupKey);
  if (prev) {
    if (since && (!prev.since || since < prev.since)) prev.since = since;
    if (!prev.btr && cityHit?.btr) prev.btr = cityHit.btr;
    continue;
  }

  const years = since ? Math.max(0, Math.floor((nowMs - Date.parse(since + 'T12:00:00Z')) / yearMs)) : null;
  const isNew = Boolean(since && (nowMs - Date.parse(since + 'T12:00:00Z')) <= yearMs);
  const isStaple = Boolean(years !== null && years >= 10);

  dedup.set(dedupKey, {
    id: `BIZ-${a.ACCOUNTNO || a.OBJECTID}`,
    name: displayName,
    address,
    zip: cleanText(a.ZIPCODE || '').slice(0, 5) || null,
    category: cat,
    subtype: formatSubtype(a.OCCDESC, a.CATGRYNAME, cityHit?.type),
    neighborhood: neighborhoodFor(lon, lat),
    area: areaForLat(lat),
    since,
    years,
    isNew,
    isStaple,
    btr: cityHit?.btr || null,
    receipt: cleanText(a.RECEIPTNO || '') || null,
    center: [+lon.toFixed(6), +lat.toFixed(6)],
    featured: false
  });
}

// 5. Merge optional curated spotlights from data/featured-businesses.json.
let featuredConfig = { items: [] };
try {
  featuredConfig = JSON.parse(await readFile(new URL('../data/featured-businesses.json', import.meta.url), 'utf8'));
} catch { /* optional */ }

let featuredCount = 0;
for (const item of featuredConfig.items || []) {
  if (!item.name || !item.address) continue;
  const key = `${normName(item.name)}|${normAddr(item.address)}`;
  const existing = dedup.get(key) || [...dedup.values()].find(b => normAddr(b.address) === normAddr(item.address) && normName(b.name).includes(normName(item.name).slice(0, 6)));
  if (existing) {
    existing.featured = true;
    if (item.name) existing.name = item.name;
    if (item.category) existing.category = item.category;
    if (item.subtype) existing.subtype = item.subtype;
    if (item.neighborhood) existing.neighborhood = item.neighborhood;
    if (item.note) existing.note = item.note;
    if (item.noteEs) existing.noteEs = item.noteEs;
    if (item.website) existing.website = item.website;
    if (item.instagram) existing.instagram = item.instagram;
    if (item.badge) existing.badge = item.badge;
    featuredCount++;
  } else if (Number.isFinite(item.lng) && Number.isFinite(item.lat)) {
    const since = item.since || null;
    const years = since ? Math.max(0, Math.floor((nowMs - Date.parse(since + 'T12:00:00Z')) / yearMs)) : null;
    dedup.set(key, {
      id: item.id || `BIZ-F-${featuredCount + 1}`,
      name: item.name,
      address: item.address,
      zip: item.zip || null,
      category: item.category || 'food',
      subtype: item.subtype || 'Local business',
      neighborhood: item.neighborhood || neighborhoodFor(item.lng, item.lat),
      area: item.area || areaForLat(item.lat),
      since,
      years,
      isNew: Boolean(since && (nowMs - Date.parse(since + 'T12:00:00Z')) <= yearMs),
      isStaple: Boolean(years !== null && years >= 10),
      btr: item.btr || null,
      receipt: null,
      center: [+item.lng.toFixed(6), +item.lat.toFixed(6)],
      featured: true,
      note: item.note || null,
      noteEs: item.noteEs || null,
      website: item.website || null,
      instagram: item.instagram || null,
      badge: item.badge || null
    });
    featuredCount++;
  }
}

const businesses = [...dedup.values()].sort((a, b) =>
  Number(b.featured) - Number(a.featured)
  || Number(b.isNew) - Number(a.isNew)
  || (b.since || '').localeCompare(a.since || '')
  || a.name.localeCompare(b.name)
);

const byCategory = Object.fromEntries(['food', 'retail', 'care', 'culture', 'service'].map(c => [c, businesses.filter(b => b.category === c).length]));
const counts = {
  total: businesses.length,
  newOpenings: businesses.filter(b => b.isNew).length,
  staples: businesses.filter(b => b.isStaple).length,
  featured: featuredCount,
  cityEnriched,
  byCategory
};

// Keep JSON compact: omit null/false optional properties.
const compact = businesses.map(b => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== null && v !== false && v !== '')));

await writeSnapshot('data/businesses.json', {
  generatedAt: isoNow(),
  asOf: todayIso,
  source: {
    label: 'Miami-Dade County Business Tracker (active Miami Beach storefronts, home businesses excluded) and City of Miami Beach Business Directory',
    urls: [
      'https://gisweb.miamidade.gov/businesstracker/',
      'https://apps.miamibeachfl.gov/businessdirectory/'
    ]
  },
  counts,
  businesses: compact
});

console.log(`Businesses: ${counts.total} storefronts (${counts.newOpenings} opened in past year, ${counts.staples} open 10+ yrs, ${counts.cityEnriched} matched to City BTRs from ${cityMatchedPool} City records, ${counts.featured} featured).`);
console.log('By category:', byCategory);

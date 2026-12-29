// Local businesses layer for /map/, built from public City and County business tax records:
//  - Miami-Dade County Business Tracker (LocalBusinessTax MapServer, MUNICCODE='02'): active, non-home-business
//    storefronts clipped strictly to the official City of Miami Beach boundary.
//  - City of Miami Beach address & zoning index (data/addresses.json): verifies commercial/mixed-use storefront
//    eligibility (excluding single-family residential zones & residential apartment units) and corrects ZIP codes.
//  - City of Miami Beach Business Directory API: matched by exact address, suite compatibility, and validated name
//    to enrich listings with unique City BTR numbers and cleaner DBAs.
//  - data/featured-businesses.json: optional curated independent-business spotlights from David's office.
// Privacy: home businesses, residential apartments, single-family zones, condo associations, short-term rentals,
// holding firms, and all personal owner names, phone numbers, emails and mailing addresses are excluded.
import { readFile } from 'node:fs/promises';
import { cleanText, fetchJson, isoNow, writeSnapshot } from './lib.mjs';

const COUNTY_URL = process.env.MB_COUNTY_URL || 'https://gis.miamidade.gov/arcgis/rest/services/BusinessTracker/MapServer/0/query';
const CITY_DIR_BASE = process.env.MB_CITY_DIR_BASE || 'https://api.miamibeachfl.gov/businessdirectoryapi/api/licenses/page';
const CITY_LIMITS_URL = 'https://gis.miamibeachfl.gov/public/rest/services/gc/gc_Cadastral/MapServer/0/query?where=1%3D1&outFields=OBJECTID&returnGeometry=true&outSR=4326&geometryPrecision=6&maxAllowableOffset=0.00015&f=geojson';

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

const VALID_MB_ZIPS = new Set(['33139', '33140', '33141', '33154']);
const SINGLE_FAMILY_ZONING = new Set(['RS-1', 'RS-2', 'RS-3', 'RS-4', 'TH']);
const RESIDENTIAL_ZONING = new Set(['RS-1', 'RS-2', 'RS-3', 'RS-4', 'TH', 'RM-1', 'RM-2', 'RM-3', 'RM-PRD', 'RM-PRD-2', 'RPS-1', 'RPS-2', 'RPS-3', 'RPS-4', 'RMPS-1', 'RO']);

const NON_STOREFRONT_NAME = /\b(CONDOMINIUM|CONDO\s+ASSOC|MASTER\s+ASSOC(?:IATION)?|HOMEOWNERS|H\.?O\.?A\.?|PROPERTY\s+MANAGEMENT|SHELL\s+BTR|HOLDINGS\s+GRP|HOLDING\s+CO|INVESTMENT\s+GROUP|MANAGEMENT\s+CORP|RESIDENTIAL\s+ASSOC|EMPLOYEE\s+CAFETERIA|MAIN\s+KITCHEN|SPA\s+LICENSE|ROOM\s+SERVICE|BANQUET\s+KITCHEN)\b|\bASSOC\.?\s*$/i;
const FINAL_CORPORATE_ONLY = /\bINVESTMENTS\b/i;
const JUNK_NAME = /^(N\/?A|NONE|TEST|CAFE|FRAGRANCE|HOTEL|RESTAURANT|RETAIL|SHOP|STORE|BAR|SALON|SPA)$/i;
const ADDRESS_AS_NAME = /^\d+\s+[A-Z0-9 .#-]+\b(?:AVE|AVENUE|ST|STREET|RD|ROAD|DR|DRIVE|BLVD|BOULEVARD|MIAMI BEACH|FLORIDA)\b/i;
const CITY_TYPE_EXCLUDE_ENRICH = /\b(?:SHORT[- ]TERM RENTAL|APARTMENT|ROOMING|HOTEL ROOMS|GENERAL BUSINESS OFFICE|SERVICE STATION|PROPERTY MANAGEMENT|VENDING|OFFICE|MASSAGE THERAPIST|TATTOO ARTIST|BEAUTICIAN|MANICURIST)\b|^BARBER$|HOTELS \(SMOKE DETECTOR\)|CONDO \(NO STATE LICENSE|LAUNDRY \(EACH MACHINE\)/i;
const HOTEL_ONLY_NAME = /\b(HAMPTON INN|MARRIOTT|HILTON|HYATT|SHERATON|HOLIDAY INN|RESIDENCE INN|COURTYARD BY|FAIRFIELD INN|HOMEWOOD SUITES|KIMPTON|LOEWS MIAMI BEACH HOTEL|EDEN ROC|FONTAINEBLEAU MIAMI BEACH|FAENA HOTEL|SETAI HOTEL|DELANO MIAMI BEACH|MONDRIAN SOUTH BEACH|HOTEL FAIRWIND|CL MERIDIAN HOTEL|MIAMI BEACH RESORT)\b/i;
// Verified ground-floor commercial restaurants whose County record uses "APT" in a mixed-use building
const APT_COMMERCIAL_ALLOW = /\b(KOSUSHI|LA PISCINE)\b/i;
// Individual therapist/stylist licenses inside hotel spas or "Person Name / Studio" practitioner entries
const PRACTITIONER_SUFFIX = /\b(LMT|L\.M\.T\.|R\.?N\.?|M\.?D\.?|D\.?O\.?|PA-C|ESTHETICIAN|COSMETOLOGIST|MASSAGE THERAPIST)\b/i;
const PRACTITIONER_SLASH = /^[A-Z][a-zA-Z.'-]+\s+(?:[A-Z]\.?\s+)?[A-Z][a-zA-Z.'-]+\s*\/\s*[A-Z]/i;
const HOTEL_SPA_ADDRS = new Set(['40 ISLAND AVE', '4441 COLLINS AVE', '6801 COLLINS AVE']);
const STOREFRONT_BIZ_WORD = /\b(SPA|SALON|BARBER|HAIR|NAIL|NAILS|STUDIO|BEAUTY|MASSAGE|WELLNESS|CLINIC|FITNESS|GYM|PILATES|YOGA|STANDARD|CARILLON|FONTAINEBLEAU|LAPIS|TIERRA|SHOP|BAR|CAFE|RESTAURANT|LOUNGE|CLUB|BOUTIQUE|STORE|MARKET|THE|LLC|INC|CORP|GROUP|CO|MIAMI|BEACH|LASH|BROW|SKIN|MED|AESTHETIC)\b/i;

function cityTypeMatchesCategory(cityType, cat) {
  const t = String(cityType || '').toUpperCase();
  if (!t) return true;
  if (cat === 'food') return /RESTAURANT|\bBARS?\b|BAKERY|CAFE|COFFEE|FOOD|GROCERY|ICE CREAM|YOGURT|SODA|DELI|CATER|LIQUOR|DINING|NIGHTCLUB|ENTERTAIN/.test(t);
  if (cat === 'retail') {
    if (/AUTOMOBILE|BODY SHOP|GARAGE|BARBER|BEAUTY|MASSAGE|TATTOO|RESTAURANT|TAKEOUT|NIGHTCLUB/.test(t) && !/MERCHANT|RETAIL/.test(t)) return false;
    return /RETAIL|MERCHANT|CLOTHING|APPAREL|PHARMACY|DRUG|JEWEL|FLORIST|FLOWER|LIQUOR|WINE|GROCERY|FOOD SALES|MARKET|STORE|(?<!BODY\s)\bSHOP\b|GIFT|OPTICAL|SMOKE|CIGAR|DISPENSARY|CANNABIS/.test(t);
  }
  if (cat === 'care') return /BARBER|BEAUTY|HAIR|NAIL|SALON|SPA|MASSAGE|FITNESS|GYM|HEALTH CLUB|TATTOO|PIERCING|WELLNESS|COSMET|ESTHETIC|SKIN/.test(t);
  if (cat === 'culture') return /ENTERTAIN|NIGHTCLUB|DANC|THEAT|CINEMA|MUSIC|GALLERY|\bART\b|MUSEUM|AMUSE|LOUNGE|\bBARS?\b|RESTAURANT/.test(t);
  if (cat === 'service') return /CLEAN|LAUNDR|TAILOR|ALTERATION|CHILD|DAY CARE|PRESCHOOL|VETERINAR|ANIMAL|PET|GROOM|AUTO|GARAGE|BODY SHOP|REPAIR|LOCKSMITH|THERAPY|CHIROPRACT/.test(t);
  return false;
}

const ACRONYMS = new Set([
  'CVS', 'BBQ', 'VIP', 'NYC', 'SOBE', 'MB', 'FL', 'US', 'USA', 'TV', 'DJ', 'MD', 'DDS', 'CPA', 'IV', 'II', 'III',
  'ATM', 'YMCA', 'JCC', 'SPA', 'GNC', 'UPS', 'FEDEX', 'AT&T', 'T-MOBILE', 'KFC', 'IHOP', 'B&B', 'A&W', 'C&C', 'RCI'
]);
const SMALL_WORDS = new Set(['and', 'of', 'the', 'at', 'by', 'for', 'in', 'on', 'to', 'de', 'del', 'la', 'las', 'el', 'los', 'y', 'en']);

function smartTitle(raw) {
  let cleaned = cleanText(raw || '')
    .replace(/\bCAF\?(?=\s|$|[^A-Za-z])/gi, 'CAFÉ')
    .replace(/\bM\?KAH\b/gi, 'MEKAH')
    .replace(/\s+(?:C\/O|ATTN)\b.*$/i, '')
    .replace(/^.*?(?:\bD\/?B\/?A\.?|\/DBA)\s+/i, '')
    .replace(/\s+\bD\/?B\/?A\.?\s*$/i, '')
    .replace(/\s+#\d+\s+[A-Z][A-Za-z]+\s+[A-Z][A-Za-z]+\s+(?:PRESIDENT|VP|MGR|MANAGER|OWNER)\b.*$/i, '')
    .replace(/\s*\(STORE\s*#?\d+[A-Z]?\)\s*$/i, '')
    .replace(/\s*#\d{3,}[A-Z]?\s*$/i, '')
    .replace(/\b(PUBLIX SUPERMARKETS?|CVS PHARMACY|WALGREENS|SUBWAY|BURGER KING|DOMINOS PIZZA|ADVANCE[D]? AUTO PARTS|7[- ]ELEVEN)\s*#?\d{3,}[A-Z]?\b/gi, '$1')
    .replace(/[\s,]+(?:LLC|L\.L\.C\.|INC\.?|CORP\.?|CORPORATION|LTD\.?|LP|L\.P\.|L\s+P|PA|P\.A\.|CO\.?)\s+THE\s*$/i, '')
    .replace(/[\s,]+(?:LLC|L\.L\.C\.|INC\.?|CORP\.?|CORPORATION|LTD\.?|LP|L\.P\.|L\s+P|PA|P\.A\.|CO\.?)\s*$/i, '')
    .replace(/[\s,]+(?:LLC|L\.L\.C\.|INC\.?|CORP\.?|CORPORATION|LTD\.?|CO\.?)\s*$/i, '')
    .replace(/\s+(?:&|AND)\s*$/i, '')
    .replace(/^(.+?)(?:,\s*|\s+)THE$/i, 'THE $1')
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
    .replace(/\b(Nw|Ne|Sw|Se|Ph|Ste|Apt|Fl|Cu)\b/g, m => ({ Nw: 'NW', Ne: 'NE', Sw: 'SW', Se: 'SE', Ph: 'PH', Ste: 'Ste', Apt: 'Apt', Fl: 'FL', Cu: 'CU' }[m] || m));
}

// Controlled subtype keys — rendered cleanly in both EN and ES on the client.
function classifySubtype(occ, cat, cityType, name, countyCat = '') {
  // Never feed composite catch-all County labels ("BARBER / BEAUTY SHOP /SERVICE", "DANCING OR ENTERTAINMENT")
  // into keyword matching, or every salon becomes a barber and every venue becomes nightlife.
  const safeCountyCat = /^(BARBER\s*\/\s*BEAUTY|DANCING OR ENTERTAINMENT)/i.test(countyCat || '') ? '' : (countyCat || '');
  const blob = `${safeCountyCat} ${cityType || ''} ${occ || ''} ${name || ''}`.toUpperCase().replace(/BARBER\s*\/\s*BEAUTY/g, 'BEAUTY');
  if (cat === 'food') {
    if (cat === 'food' && /LUNCH WAGON|MOBILE FOOD|FOOD TRUCK|CART/.test(`${cat} ${blob}`)) return 'food_truck';
    if (/ICE CREAM|GELATO|FROZEN YOGURT|SORBET|PALETA/.test(blob)) return 'ice_cream';
    if (/BAKERY|BAKING|PATISSERIE|PASTRY|DONUT|DOUGHNUT|BAGEL|CROISSANT/.test(blob)) return 'bakery';
    if (/COFFEE|CAFE|CAFETERIA|ESPRESSO|TEA HOUSE|MATCHA|JUICE/.test(blob)) return 'cafe';
    if (/PIZZA|PIZZERIA/.test(blob)) return 'pizza';
    if (/BAR \(NO RESTAURANT\)|COCKTAIL|TAVERN|PUB\b|LOUNGE|NIGHTCLUB|BREWER/.test(blob)) return 'bar';
    if (/SUPERMARKET|GROCERY|MARKET|DELI|DELIMARKET|FOOD SALES|CONVENIENCE/.test(blob)) return 'grocery';
    return 'restaurant';
  }
  if (cat === 'retail') {
    if (/PHARMACY|DRUG\s*STORE|CVS|WALGREENS/.test(blob)) return 'pharmacy';
    if (/LIQUOR|WINE|SPIRITS/.test(blob)) return 'liquor';
    if (/GROCERY|SUPERMARKET|MARKET|FOOD SALES|CONVENIENCE/.test(blob)) return 'grocery';
    if (/CLOTHING|APPAREL|BOUTIQUE|FASHION|SHOE|SWIMWEAR|DRESS/.test(blob)) return 'clothing';
    if (/JEWEL|WATCH/.test(blob)) return 'jewelry';
    if (/FLOWER|FLORIST/.test(blob)) return 'florist';
    if (/CANNABIS|DISPENSARY|MARIJUANA|SMOKE|VAPE|CIGAR/.test(blob)) return 'specialty_retail';
    return 'retail';
  }
  if (cat === 'care') {
    if (/TATTOO|PIERCING/.test(blob)) return 'tattoo';
    if (/\bBARBER/.test(blob)) return 'barber';
    if (/FITNESS|GYM|PILATES|YOGA|CROSSFIT|BOXING|CYCLE|SPIN|JIU|MARTIAL|HEALTH CLUB/.test(blob)) return 'fitness';
    if (/\b(NAIL|NAILS|MANICUR|PEDICUR)\b/.test(blob) && !/\bMED\s*SPA\b/.test(blob)) return 'salon';
    if (/MASSAGE|SPA\b|FACIAL|ESTHETIC|WELLNESS/.test(blob)) return 'spa';
    if (/LASH|BROW|HAIR|BEAUTY|COSMETOLOG|SALON/.test(blob)) return 'salon';
    return 'salon';
  }
  if (cat === 'culture') {
    if (/THEATRE|THEATER|CINEMA|MOVIE|AUDITORIUM|PLAYHOUSE/.test(blob)) return 'theater';
    if (/GALLERY|MUSEUM|\bART\b/.test(blob)) return 'arts';
    if (/AMUSMNT|AMUSEMENT|ESCAPE|GOLF|BOWL|ARCADE|W\/O DANCING/.test(blob)) return 'entertainment';
    if (/DANCING|NIGHTCLUB|\bLOUNGE\b|\bMUSIC\b|\bCLUB\b/.test(blob) && !/\bGOLF CLUB\b/.test(blob)) return 'nightlife';
    if (String(countyCat || '').toUpperCase() === 'DANCING OR ENTERTAINMENT' && /\bBARS?\b/i.test(cityType || '') && !HOTEL_ONLY_NAME.test(name || '')) return 'nightlife';
    return 'entertainment';
  }
  if (cat === 'service') {
    if (/CLEANER|LAUNDRY|ALTERATION|TAILOR|DRY CLEAN/.test(blob)) return 'cleaners';
    if (/CHILD|DAY CARE|DAYCARE|PRESCHOOL/.test(blob)) return 'childcare';
    if (/VETERINAR|VET\b|ANIMAL|PET\b/.test(blob)) return 'vet';
    if (/AUTO|CAR WASH|TIRE|MECHANIC|REPAIR/.test(blob)) return 'auto';
    if (/LOCKSMITH/.test(blob)) return 'locksmith';
    if (/THERAPY|REHAB|CHIROPRACT/.test(blob)) return 'therapy';
    return 'service';
  }
  return 'retail';
}

const normStreetBase = s => cleanText(s || '').toUpperCase()
  .replace(/#.*$/, '')
  .replace(/\b(STE|SUITE|UNIT|APT|APARTMENT|PH|FL|FLOOR|RM|ROOM|CU|LBBY|LOBBY|BLDG|PMB)\b.*$/i, '')
  .replace(/\b(\d+)(?:ST|ND|RD|TH)\b/g, '$1')
  .replace(/\bAVENUE\b/g, 'AVE').replace(/\bSTREET\b/g, 'ST').replace(/\bROAD\b/g, 'RD')
  .replace(/\bDRIVE\b/g, 'DR').replace(/\bBOULEVARD\b/g, 'BLVD').replace(/\bCOURT\b/g, 'CT')
  .replace(/\bTERRACE\b/g, 'TER').replace(/\bPLACE\b/g, 'PL').replace(/\bLANE\b/g, 'LN')
  .replace(/\bNORTH\b/g, 'N').replace(/\bSOUTH\b/g, 'S').replace(/\bEAST\b/g, 'E').replace(/\bWEST\b/g, 'W')
  .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const extractSuite = s => {
  const m = cleanText(s || '').toUpperCase().match(/(?:\b(?:STE|SUITE|UNIT|APT|APARTMENT|CU|PH|RM|ROOM)\s*[-]?\s*|#\s*)([A-Z0-9-]+)\b/);
  return m ? m[1].replace(/^CU-?/i, 'CU').replace(/-/g, '').replace(/^0+(?=\d)/, '') : '';
};

const normName = s => cleanText(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
const nameTokens = s => cleanText(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  .replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/)
  .filter(w => w.length >= 2 && !/^(THE|AND|OF|AT|IN|ON|MIAMI|BEACH|SOUTH|NORTH|LLC|INC|CORP|GROUP|CO|STANDARD|SPA|HOTEL|RESORT|SALON|RESTAURANT|CAFE|BAR|SHOP|STORE|MARKET|BEAUTY|STUDIO|LOUNGE|GRILL|KITCHEN|CLUB|RITZ|CARLTON|LOEWS|FAENA|FONTAINEBLEAU|EDITION|SETAI|CARILLON|EDEN|ROC|SHELBORNE|DELANO|MONDRIAN)$/.test(w));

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
  'La Gorce/Pinetree HOA': 'La Gorce',
  'Biscayne Beach Neighborhood Association': 'Biscayne Beach'
};

function areaForLat(lat) {
  if (lat >= 25.844) return 'North Beach';
  if (lat >= 25.798) return 'Mid-Beach';
  return 'South Beach';
}

// 1. Load Miami Beach city limits, neighborhoods, and official parcel zoning/ZIP index.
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

// Build fast street+number -> { zoning, zip } lookup from data/addresses.json
const addrIndex = new Map();
try {
  const addrData = JSON.parse(await readFile(new URL('../data/addresses.json', import.meta.url), 'utf8'));
  const zList = addrData.zoning || [];
  const zipList = addrData.zip || [];
  for (const [street, rows] of Object.entries(addrData.streets || {})) {
    const sNorm = normStreetBase(street);
    for (const row of rows) {
      const num = row[0];
      const zoning = zList[row[6]] || '';
      const zip = zipList[row[9]] || '';
      addrIndex.set(`${num} ${sNorm}`, { zoning, zip });
    }
  }
} catch { /* optional */ }

// 1b. Fetch the full City of Miami Beach Business Directory in ONE deterministic un-paged request
// before writing any snapshot. Never fall back to lossy offset pagination or overwrite data/businesses.json
// with degraded BTR coverage when the City API returns an error or incomplete payload.
const cityByAddr = new Map();
let cityMatchedPool = 0;
{
  const attempts = process.env.MB_SYNC_FAST_FAIL === '1' ? 1 : 3;
  let rows = null;
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const fullRes = await fetch(`${CITY_DIR_BASE}/0/20000?`, { signal: AbortSignal.timeout(45000) });
      if (!fullRes.ok) throw new Error(`HTTP ${fullRes.status}`);
      const expectedTotal = Number(fullRes.headers.get('X-InlineCount')) || 0;
      const body = await fullRes.json();
      if (!Array.isArray(body) || body.length < 1000) {
        throw new Error(`Incomplete City Business Directory payload (${Array.isArray(body) ? body.length : typeof body} rows)`);
      }
      if (expectedTotal && body.length < expectedTotal) {
        throw new Error(`Truncated City Business Directory payload (${body.length} of ${expectedTotal} rows)`);
      }
      rows = body;
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) await new Promise(r => setTimeout(r, attempt * 1500));
    }
  }
  if (!rows) {
    throw new Error(`City Business Directory full fetch failed (${lastErr?.message || 'unknown error'}); preserving previous data/businesses.json snapshot.`);
  }
  const seenCityBtr = new Set();
  for (const row of rows) {
    if (!['Active', 'Pending'].includes(row.licenseStatus)) continue;
    const btrClean = cleanText(row.licenseNumber || '');
    if (btrClean) {
      if (seenCityBtr.has(btrClean)) continue;
      seenCityBtr.add(btrClean);
    }
    const bType = cleanText(row.primaryBusinessType || '');
    const dbaClean = cleanText(row.dba || '');
    if (NON_STOREFRONT_NAME.test(dbaClean)) continue;
    const key = normStreetBase(`${row.addressLine1 || ''} ${row.addressLine2 || ''}`);
    if (!key) continue;
    if (!cityByAddr.has(key)) cityByAddr.set(key, []);
    const unitRaw = cleanText(row.unitOrSuite || '');
    const citySuite = extractSuite(unitRaw ? (/^(?:STE|SUITE|UNIT|APT|CU|PH|RM|#)/i.test(unitRaw) ? unitRaw : `STE ${unitRaw}`) : (row.fullAddress || ''));
    cityByAddr.get(key).push({
      company: cleanText(row.companyName || ''),
      dba: dbaClean,
      btr: btrClean,
      suite: citySuite,
      status: row.licenseStatus,
      type: bType,
      nonStorefront: CITY_TYPE_EXCLUDE_ENRICH.test(bType)
    });
    cityMatchedPool++;
  }
  for (const list of cityByAddr.values()) {
    list.sort((a, b) => (a.status === b.status ? 0 : a.status === 'Active' ? -1 : 1) || a.btr.localeCompare(b.btr));
  }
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

const usedBtrs = new Set();
function matchCity(addrKey, suite, busName, cat, explicitDba = '') {
  const list = cityByAddr.get(addrKey);
  if (!list || !list.length) return null;
  const matchName = explicitDba || busName;
  const target = normName(matchName);
  const targetToks = nameTokens(matchName);
  if (!target) return null;

  let best = null, bestScore = 0;
  for (const row of list) {
    if (row.btr && usedBtrs.has(row.btr)) continue;
    if (row.nonStorefront) continue;
    if (!cityTypeMatchesCategory(row.type, cat)) continue;
    const c = normName(row.company);
    const d = normName(row.dba);
    // When both County and City specify explicit trade DBAs, never cross-match different DBAs under one LLC.
    if (explicitDba && d && d !== target && !d.includes(target.slice(0, 6)) && !target.includes(d.slice(0, 6))) continue;
    const exactName = (d && d === target) || (!explicitDba && c && c === target);
    // Require compatible suite whenever either source specifies one (prevents CU4 matching CU5 or #A matching STE 1)
    if (suite && row.suite && suite !== row.suite) continue;
    if (!exactName && (suite || row.suite) && suite !== row.suite) continue;
    let score = 0;
    if (d && d === target) score = 100;
    else if (c && c === target) score = 95;
    else if (d && d.length >= 6 && (d.includes(target) || target.includes(d))) score = 85;
    else if (c && c.length >= 6 && (c.includes(target) || target.includes(c))) score = 75;
    else if (targetToks.length) {
      const rowToks = new Set([...nameTokens(row.dba), ...nameTokens(row.company)]);
      const hits = targetToks.filter(t => rowToks.has(t)).length;
      if (hits >= 2 || (targetToks.length === 1 && hits === 1 && targetToks[0].length >= 5)) {
        score = 50 + hits * 10;
      }
    }
    if (score > 0 && suite && row.suite && suite === row.suite) score += 10;
    if (score > 0 && row.status === 'Active') score += 8;
    if (score > bestScore || (score === bestScore && best && row.btr && (!best.btr || row.btr.localeCompare(best.btr) < 0))) { bestScore = score; best = row; }
  }
  return bestScore >= 60 ? best : null;
}

// 4. Clean, filter non-storefronts/residential records, enrich, and deduplicate.
const nowMs = Date.now();
const todayIso = new Date(nowMs).toISOString().slice(0, 10);
const yearMs = 365.25 * 86400 * 1000;
const minValidDate = Date.UTC(1950, 0, 1);

const dedup = new Map();
const byAccount = new Map();
let excludedResidential = 0, excludedNonStorefront = 0, cityEnriched = 0;

for (const a of rawCounty) {
  const lat = Number(a.LAT), lon = Number(a.LON);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  if (!inMiamiBeach(lon, lat)) continue;

  const cat = CATEGORY_MAP[a.CATGRYNAME];
  if (!cat) continue;

  const rawName = cleanText(a.BUSNAME || '');
  const rawAddr = cleanText([a.BUSADDR, a.BUSADDR2].filter(Boolean).join(' '));
  const address = formatAddress(a.BUSADDR, a.BUSADDR2);
  if (!rawName || !address) continue;

  // Exclude unincorporated Fisher Island (33109) even if its shoreline polygon touches Miami Beach
  const rawZip = cleanText(a.ZIPCODE || '').slice(0, 5);
  if (rawZip === '33109' || /FISHER ISLAND/i.test(rawAddr)) { excludedNonStorefront++; continue; }

  // Exclude condo associations, HOAs, shell BTRs, and generic junk names
  if (NON_STOREFRONT_NAME.test(rawName) || JUNK_NAME.test(rawName)) { excludedNonStorefront++; continue; }
  if (/^HOTEL$/i.test(cleanText(a.OCCDESC || '')) || (cat === 'food' && HOTEL_ONLY_NAME.test(rawName) && !/RESTAURANT|CAFE|BAR|GRILL|BISTRO|SUSHI|STEAK|BAKERY|DELI|MARKET|COFFEE|GELATO|PIZZA/i.test(rawName))) {
    excludedNonStorefront++;
    continue;
  }

  // Parcel zoning & residential unit eligibility check using official City data/addresses.json
  const addrKey = normStreetBase(a.BUSADDR);
  const parcel = addrIndex.get(addrKey);
  const zoning = parcel?.zoning || '';
  if (SINGLE_FAMILY_ZONING.has(zoning)) { excludedResidential++; continue; }

  // Exclude explicit residential apartment units (including TH/townhouse units in mixed-use buildings), keeping verified allowlisted restaurants
  const hasApt = /\b(APT|APARTMENT)\b/i.test(rawAddr);
  if (hasApt && !APT_COMMERCIAL_ALLOW.test(rawName)) {
    excludedResidential++;
    continue;
  }

  // Exclude individual practitioner/therapist licenses (personal names at hotel spas, LMT/esthetician licenses, or "Person / Studio" rows)
  if (cat === 'care' && (PRACTITIONER_SUFFIX.test(rawName) || PRACTITIONER_SLASH.test(rawName) || /@\s*THE STANDARD/i.test(rawName) || (HOTEL_SPA_ADDRS.has(addrKey) && !STOREFRONT_BIZ_WORD.test(rawName)))) {
    excludedNonStorefront++;
    continue;
  }

  // Exclude hotel-guest-only venues, staff-only cafeterias/kitchens, and vending machines flagged in County OCCDESC
  if (/HOTEL GUESTS ONLY|\bVENDING MACHINE|\bEMPLOYEE CAFETERIA\b|\bMAIN KITCHEN\b|\bROOM SERVICE\b|\bBANQUET KITCHEN\b/i.test(cleanText(a.OCCDESC || ''))) {
    excludedNonStorefront++;
    continue;
  }

  const startMs = Number(a.BUSSDATE);
  const validPastStart = Number.isFinite(startMs) && startMs >= minValidDate && startMs <= nowMs;
  const since = validPastStart ? new Date(startMs).toISOString().slice(0, 10) : null;
  const zip = (parcel?.zip && VALID_MB_ZIPS.has(parcel.zip)) ? parcel.zip : (VALID_MB_ZIPS.has(rawZip) ? rawZip : null);

  // If this County business account already has an entry, merge earliest start date and continue without minting a duplicate.
  const acctId = a.ACCOUNTNO ? `BIZ-${a.ACCOUNTNO}` : `BIZ-${a.OBJECTID}`;
  const existingAcct = byAccount.get(acctId);
  if (existingAcct) {
    if (since && (!existingAcct.since || since < existingAcct.since)) existingAcct.since = since;
    if (!existingAcct.zip && zip) existingAcct.zip = zip;
    continue;
  }

  const suite = extractSuite(rawAddr);
  const countyHasExplicitDba = /\bD\/?B\/?A\.?\s+\S/i.test(rawName);
  const countyTradePart = countyHasExplicitDba ? rawName.replace(/^.*?\bD\/?B\/?A\.?\s+/i, '') : rawName;
  const validCity = matchCity(addrKey, suite, rawName, cat, countyHasExplicitDba ? countyTradePart : '');
  // Use Pending City renewals for DBA display name when verified, but only publish Active City BTR numbers.
  const activeCityBtr = validCity?.status === 'Active' ? validCity.btr : null;
  const countyIsLegalOrAddr = ADDRESS_AS_NAME.test(rawName) || (!countyHasExplicitDba && /\b(?:LLC|L\.L\.C\.|INC\.?|CORP\.?|HOLDINGS?|VENTURES|OPERATING|OPCO|ENTERPRISES|INVESTMENTS|PARTNERS|MANAGEMENT|PROPERTIES|STORES)\b/i.test(rawName));
  const companyMatchesCounty = !countyHasExplicitDba && validCity?.company && (
    normName(validCity.company) === normName(rawName)
    || (normName(rawName).length >= 6 && normName(validCity.company).includes(normName(rawName)))
    || (normName(validCity.company).length >= 6 && normName(rawName).includes(normName(validCity.company)))
    || nameTokens(rawName).filter(t => nameTokens(validCity.company).includes(t)).length >= 2
  );
  const useCityDba = validCity?.dba && validCity.dba.length >= 2 && !JUNK_NAME.test(validCity.dba) && !NON_STOREFRONT_NAME.test(validCity.dba)
    && (countyIsLegalOrAddr || companyMatchesCounty || normName(validCity.dba).includes(normName(countyTradePart).slice(0, 6)) || normName(countyTradePart).includes(normName(validCity.dba).slice(0, 6)));
  const preferredName = useCityDba ? validCity.dba : rawName;
  const displayName = smartTitle(preferredName) || smartTitle(rawName);
  if (!displayName || JUNK_NAME.test(displayName) || NON_STOREFRONT_NAME.test(displayName) || FINAL_CORPORATE_ONLY.test(displayName) || ADDRESS_AS_NAME.test(displayName)) { excludedNonStorefront++; continue; }

  const dedupKey = `${normName(displayName)}|${addrKey}`;
  const prev = dedup.get(dedupKey);
  if (prev) {
    if (since && (!prev.since || since < prev.since)) prev.since = since;
    if (!prev.zip && zip) prev.zip = zip;
    // If an earlier County row for the same storefront was generic retail without a BTR, and this row carries
    // a more specific primary activity (e.g., Spa/Massage, Cafe/Food, Auto Service), promote this row atomically
    // so ID, County receipt, category, subtype, and City BTR all remain 100% consistent.
    if (prev.category === 'retail' && cat !== 'retail' && !prev.btr) {
      prev.id = acctId;
      prev.category = cat;
      prev.subtype = classifySubtype(a.OCCDESC, cat, validCity?.type || '', displayName, a.CATGRYNAME);
      prev.receipt = cleanText(a.RECEIPTNO || '') || null;
      if (activeCityBtr && cityTypeMatchesCategory(validCity?.type, cat)) {
        prev.btr = activeCityBtr;
        usedBtrs.add(activeCityBtr);
        cityEnriched++;
      }
    } else if (!prev.btr && activeCityBtr && cityTypeMatchesCategory(validCity?.type, prev.category)) {
      prev.btr = activeCityBtr;
      usedBtrs.add(activeCityBtr);
      cityEnriched++;
    }
    byAccount.set(acctId, prev);
    continue;
  }

  if (activeCityBtr) {
    usedBtrs.add(activeCityBtr);
    cityEnriched++;
  }

  const rec = {
    id: acctId,
    name: displayName,
    address,
    zip,
    category: cat,
    subtype: classifySubtype(a.OCCDESC, cat, validCity?.type || '', displayName, a.CATGRYNAME),
    neighborhood: neighborhoodFor(lon, lat),
    area: areaForLat(lat),
    since,
    btr: activeCityBtr,
    receipt: cleanText(a.RECEIPTNO || '') || null,
    center: [+lon.toFixed(6), +lat.toFixed(6)],
    featured: false
  };
  dedup.set(dedupKey, rec);
  byAccount.set(acctId, rec);
}

// 5. Recompute longevity fields ONCE after deduplication so years / isNew / isStaple are 100% consistent with `since`.
for (const b of dedup.values()) {
  if (b.since && b.since <= todayIso) {
    const ageMs = nowMs - Date.parse(b.since + 'T12:00:00Z');
    b.years = Math.max(0, Math.floor(ageMs / yearMs));
    b.isNew = ageMs >= 0 && ageMs <= yearMs;
    b.isStaple = b.years >= 10;
  } else {
    // Future effective dates are never listed as "Opened in past year"
    b.years = null;
    b.isNew = false;
    b.isStaple = false;
  }
}

// 6. Merge optional curated spotlights from data/featured-businesses.json.
let featuredConfig = { items: [] };
try {
  featuredConfig = JSON.parse(await readFile(new URL('../data/featured-businesses.json', import.meta.url), 'utf8'));
} catch { /* optional */ }

let featuredCount = 0;
for (const item of featuredConfig.items || []) {
  if (!item.name || !item.address) continue;
  const key = `${normName(item.name)}|${normStreetBase(item.address)}`;
  const existing = dedup.get(key) || [...dedup.values()].find(b => normStreetBase(b.address) === normStreetBase(item.address) && normName(b.name).includes(normName(item.name).slice(0, 6)));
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
    const validPast = since && since <= todayIso;
    const ageMs = validPast ? nowMs - Date.parse(since + 'T12:00:00Z') : null;
    const years = validPast ? Math.max(0, Math.floor(ageMs / yearMs)) : null;
    dedup.set(key, {
      id: item.id || `BIZ-F-${featuredCount + 1}`,
      name: item.name,
      address: item.address,
      zip: item.zip || null,
      category: item.category || 'food',
      subtype: item.subtype || 'restaurant',
      neighborhood: item.neighborhood || neighborhoodFor(item.lng, item.lat),
      area: item.area || areaForLat(item.lat),
      since,
      years,
      isNew: Boolean(validPast && ageMs <= yearMs),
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
  || (b.since && b.since <= todayIso ? b.since : '').localeCompare(a.since && a.since <= todayIso ? a.since : '')
  || a.name.localeCompare(b.name)
);

const byCategory = Object.fromEntries(['food', 'retail', 'care', 'culture', 'service'].map(c => [c, businesses.filter(b => b.category === c).length]));
const counts = {
  total: businesses.length,
  newOpenings: businesses.filter(b => b.isNew).length,
  staples: businesses.filter(b => b.isStaple).length,
  featured: featuredCount,
  cityEnriched: businesses.filter(b => b.btr).length,
  byCategory
};

const compact = businesses.map(b => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== null && v !== false && v !== '')));

await writeSnapshot('data/businesses.json', {
  generatedAt: isoNow(),
  asOf: todayIso,
  source: {
    label: 'Miami-Dade County Business Tracker (active Miami Beach storefronts, home businesses and residential units excluded) and City of Miami Beach Business Directory',
    urls: [
      'https://gisweb.miamidade.gov/businesstracker/',
      'https://apps.miamibeachfl.gov/businessdirectory/'
    ]
  },
  counts,
  businesses: compact
});

console.log(`Businesses: ${counts.total} storefronts (${counts.newOpenings} licensed in past 12 mo, ${counts.staples} open 10+ yrs, ${counts.cityEnriched} matched to unique City BTRs from ${cityMatchedPool} City records, ${excludedResidential} residential excluded, ${excludedNonStorefront} non-storefront excluded, ${counts.featured} featured).`);
console.log('By category:', byCategory);

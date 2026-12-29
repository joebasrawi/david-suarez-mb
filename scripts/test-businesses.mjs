import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');

const data = JSON.parse(await read('data/businesses.json'));
const items = data.businesses;
assert.ok(Array.isArray(items) && items.length >= 500, `Expected 500+ storefronts, got ${items?.length}`);
assert.equal(new Set(items.map(b => b.id)).size, items.length, 'Business IDs must be unique');
assert.equal(data.counts.total, items.length, 'counts.total must match businesses length');
assert.equal(data.counts.newOpenings, items.filter(b => b.isNew).length, 'counts.newOpenings must match');
assert.equal(data.counts.staples, items.filter(b => b.isStaple).length, 'counts.staples must match');
assert.equal(data.counts.cityEnriched, items.filter(b => b.btr).length, 'counts.cityEnriched must match unique published BTR count');

const VALID_CATS = new Set(['food', 'retail', 'care', 'culture', 'service']);
const VALID_SUBTYPES = new Set([
  'restaurant', 'cafe', 'bakery', 'bar', 'pizza', 'ice_cream', 'food_truck', 'grocery',
  'pharmacy', 'liquor', 'clothing', 'jewelry', 'florist', 'specialty_retail', 'retail',
  'barber', 'salon', 'spa', 'fitness', 'tattoo',
  'theater', 'arts', 'nightlife', 'entertainment',
  'cleaners', 'childcare', 'vet', 'auto', 'locksmith', 'therapy', 'service'
]);
const VALID_ZIPS = new Set(['33139', '33140', '33141', '33154']);
const FORBIDDEN_FIELDS = ['email', 'phone', 'owner', 'mailAddr', 'contactEmail', 'contactPhone', 'contactFirstName', 'contactLastName'];

const btrSeen = new Set();
const asOfMs = Date.parse(`${data.asOf}T23:59:59Z`);
const yearMs = 365.25 * 86400 * 1000;

for (const b of items) {
  assert.ok(b.id && b.name && b.address, `Missing core fields on ${b.id}`);
  assert.ok(VALID_CATS.has(b.category), `Invalid category "${b.category}" on ${b.id}`);
  assert.ok(VALID_SUBTYPES.has(b.subtype), `Invalid controlled subtype "${b.subtype}" on ${b.id}`);
  assert.ok(Array.isArray(b.center) && b.center.length === 2, `Missing coords on ${b.id}`);
  const [lng, lat] = b.center;
  assert.ok(lat >= 25.755 && lat <= 25.875 && lng >= -80.195 && lng <= -80.115, `Coords outside Miami Beach on ${b.id}: ${lng},${lat}`);
  if (b.zip) assert.ok(VALID_ZIPS.has(b.zip), `Out-of-city ZIP "${b.zip}" on ${b.id}`);
  assert.ok(!/FISHER ISLAND/i.test(b.address), `Fisher Island address must be excluded on ${b.id}`);
  assert.ok(!/\b(APT|APARTMENT)\b/i.test(b.address) || /\b(KOSUSHI|LA PISCINE)\b/i.test(b.name), `Residential Apt unit must be excluded on ${b.id}: ${b.address}`);
  assert.ok(!/CONDOMINIUM|CONDO ASSOC|MASTER ASSOC|HOMEOWNERS|EMPLOYEE CAFETERIA|MAIN KITCHEN|SPA LICENSE/i.test(b.name), `Non-storefront record must be excluded on ${b.id}: ${b.name}`);
  assert.ok(!/^(N\/?A|NONE)$/i.test(b.name), `Junk name on ${b.id}`);
  assert.ok(!/^\d+\s+[A-Z0-9 .#-]+\b(?:AVE|AVENUE|ST|STREET|RD|ROAD|DR|DRIVE|BLVD|MIAMI BEACH|FLORIDA)\b/i.test(b.name), `Street address used as business name on ${b.id}: ${b.name}`);
  assert.ok(!/\b(?:CAF\?|M\?KAH)\b/i.test(b.name), `Mojibake in name on ${b.id}: ${b.name}`);
  if (b.since) assert.ok(b.since <= data.asOf, `Future license date "${b.since}" must not be published on ${b.id}`);
  if (b.btr) {
    assert.ok(!btrSeen.has(b.btr), `Duplicate City BTR "${b.btr}" on ${b.id}`);
    btrSeen.add(b.btr);
  }
  if (b.isNew) {
    assert.ok(b.since && b.since <= data.asOf, `New business "${b.id}" has future/missing date ${b.since} > ${data.asOf}`);
    const ageMs = asOfMs - Date.parse(`${b.since}T12:00:00Z`);
    assert.ok(ageMs <= yearMs + 86400 * 1000 * 2, `New business "${b.id}" is older than 12 months (${b.since})`);
  }
  if (b.isStaple) {
    assert.ok(b.years >= 10, `Staple "${b.id}" has years=${b.years} < 10`);
  }
  if (b.since && b.since <= data.asOf && b.years !== undefined) {
    const expected = Math.max(0, Math.floor((asOfMs - Date.parse(`${b.since}T12:00:00Z`)) / yearMs));
    assert.ok(Math.abs(b.years - expected) <= 1, `Age mismatch on ${b.id}: since=${b.since}, years=${b.years}, expected~${expected}`);
  }
  for (const field of FORBIDDEN_FIELDS) {
    assert.equal(b[field], undefined, `Privacy field "${field}" must not be present on ${b.id}`);
  }
  assert.ok(!/\S+@\S+\.\S+/.test(JSON.stringify(b)), `Possible email leaked on ${b.id}`);
}

// Regression guards: real hotel restaurants, vets, tattoo studios, care subtypes, retail DBAs, and allowlisted mixed-use restaurants
assert.ok(items.some(b => /Zaytinya/i.test(b.name)), 'Hotel restaurant Zaytinya must remain present');
assert.ok(items.some(b => /Vca Alton Road/i.test(b.name)), 'Vet clinic VCA Alton Road must remain present');
assert.ok(items.some(b => /Kosushi/i.test(b.name)), 'Allowlisted restaurant Kosushi must remain present');
assert.ok(items.some(b => /Smash Bros/i.test(b.name)), 'Pending-renewal DBA Smash Bros must be preserved');
assert.ok(items.some(b => /^Victoria's Secret$/i.test(b.name)), 'Retail DBA Victoria\'s Secret must be preserved');
assert.ok(items.some(b => /^Jungle Boys$/i.test(b.name)), 'Retail cannabis DBA Jungle Boys must be preserved');
assert.ok(!items.some(b => /Green Ops|Victorias Secret Stores|Macy's Retail Holdings/i.test(b.name)), 'Legal corporate retail names with active City DBAs must not leak');
assert.ok(items.filter(b => /1627 Euclid/i.test(b.address) && /Dog Bar|Heavy Duty/i.test(b.name)).length === 1, 'The Dog Bar / Heavy Duty Goods must deduplicate into one listing');
assert.equal(items.find(b => b.id === 'BIZ-7240478')?.subtype, 'tattoo', 'Empire Ink must be classified as tattoo');
assert.equal(items.find(b => /Mai Nails and Waxing/i.test(b.name))?.subtype, 'salon', 'Nail salon Mai Nails must be classified as salon, not barber');
assert.equal(items.find(b => /Venetian Nail/i.test(b.name))?.subtype, 'salon', 'Venetian Nail SPA must be classified as salon, not barber');
assert.equal(items.find(b => /Atma Med/i.test(b.name))?.subtype, 'spa', 'Atma Med SPA must be classified as spa, not barber');
assert.equal(items.find(b => /^Lapis SPA$/i.test(b.name))?.id, 'BIZ-7192948', 'Lapis SPA must promote to massage account BIZ-7192948');
assert.equal(items.find(b => b.id === 'BIZ-7192948')?.category, 'care', 'Lapis SPA must publish under care');
assert.equal(items.find(b => b.id === 'BIZ-7192948')?.subtype, 'spa', 'Lapis SPA must publish as spa');
assert.equal(items.find(b => b.id === 'BIZ-7192948')?.receipt, '7474872', 'Lapis SPA must publish massage receipt 7474872');
assert.equal(items.find(b => b.id === 'BIZ-7192948')?.btr, 'RL-10002665', 'Lapis SPA must carry massage clinic BTR RL-10002665');
assert.equal(items.find(b => /^M Panata Caffe$/i.test(b.name))?.id, 'BIZ-7379411', 'M Panata Caffe must promote to food account BIZ-7379411');
assert.equal(items.find(b => b.id === 'BIZ-7379411')?.category, 'food', 'M Panata Caffe must publish under food');
assert.equal(items.find(b => b.id === 'BIZ-7379411')?.subtype, 'restaurant', 'M Panata Caffe must publish as restaurant');
assert.equal(items.find(b => b.id === 'BIZ-7379411')?.receipt, '7675030', 'M Panata Caffe must publish eating establishment receipt 7675030');
assert.equal(items.find(b => b.id === 'BIZ-7379411')?.btr, 'BTR015236-03-2024', 'M Panata Caffe must carry takeout restaurant BTR');
assert.equal(items.find(b => /^Vespa Miami$/i.test(b.name))?.id, 'BIZ-6653696', 'Vespa Miami must promote to auto service account BIZ-6653696');
assert.equal(items.find(b => b.id === 'BIZ-6653696')?.category, 'service', 'Vespa Miami must publish under service');
assert.equal(items.find(b => b.id === 'BIZ-6653696')?.subtype, 'auto', 'Vespa Miami must publish as auto');
assert.equal(items.find(b => b.id === 'BIZ-6653696')?.receipt, '6924741', 'Vespa Miami must publish auto receipt 6924741');
assert.equal(items.find(b => b.id === 'BIZ-6653696')?.btr, 'BTR004039-04-2018', 'Vespa Miami must carry auto BTR');
assert.equal(items.find(b => b.id === 'BIZ-7350454')?.btr, 'BTR013015-11-2022', 'Victoria Nail SPA must carry its own City BTR BTR013015-11-2022');
assert.equal(items.find(b => b.id === 'BIZ-7299652')?.btr, undefined, 'Venetian Nail SPA must not steal Victoria Nail SPA\'s City BTR');
assert.equal(items.find(b => b.id === 'BIZ-7239999')?.btr, 'BTR013036-11-2022', 'Kings of Clippers Barbershop must carry its establishment BARBER SHOP BTR, not an individual BARBER registration');
assert.equal(items.find(b => /Mai Nails and Waxing/i.test(b.name))?.btr, 'BTR013147-11-2022', 'Mai Nails and Waxing must retain its Active City BTR');
assert.equal(items.find(b => /The Wanted Barber/i.test(b.name))?.btr, 'BTR012528-08-2022', 'The Wanted Barber must retain its Active City BTR');
assert.equal(items.find(b => /Macchialina/i.test(b.name))?.btr, 'BTR015668-06-2024', 'Macchialina must retain its Active City BTR');
assert.equal(items.find(b => /Lola Zahab Jewelry/i.test(b.name))?.btr, 'BTR016077-10-2024', 'Lola Zahab Jewelry must retain its Active City BTR');
assert.equal(items.find(b => /The Wrapper Miami/i.test(b.name))?.btr, 'BTR014319-08-2023', 'The Wrapper Miami must retain its Active City BTR');
assert.equal(items.find(b => /Aurora Boutique/i.test(b.name))?.btr, 'BTR017140-08-2025', 'Aurora Boutique must retain its Active City BTR');
assert.equal(items.find(b => /Sunnsand of Miami/i.test(b.name))?.btr, 'BTR010134-05-2021', 'Sunnsand of Miami must retain its Active City BTR');
assert.equal(items.find(b => /Touch of Miami/i.test(b.name))?.btr, 'BTR011620-02-2022', 'Touch of Miami must retain its Active City BTR');
// 161 Ocean Dr shared corporate owner: keep Azabu and Lolo's, suppress un-named holding entity Komar Investments
assert.equal(items.find(b => b.id === 'BIZ-7417374')?.btr, 'BTR017813-02-2026', 'Azabu Miami Beach at 161 Ocean Dr must remain present with its BTR');
assert.equal(items.find(b => b.id === 'BIZ-7239515')?.name, "Lolo's Surf Cantina", "Lolo's Surf Cantina at 161 Ocean Dr must keep its trade name");
assert.equal(items.find(b => b.id === 'BIZ-7239515')?.btr, 'BTR017809-02-2026', "Lolo's Surf Cantina must keep its BTR");
assert.ok(!items.some(b => b.id === 'BIZ-7216186' || /\bKomar Investments\b/i.test(b.name)), 'Un-named corporate holding license Komar Investments must not publish as a standalone restaurant');
assert.equal(items.find(b => /PanIQ Room/i.test(b.name))?.subtype, 'entertainment', 'PanIQ Room escape room must classify as entertainment, not nightlife');
assert.equal(items.find(b => /South Beach Room Escape/i.test(b.name))?.subtype, 'entertainment', 'South Beach Room Escape must classify as entertainment, not nightlife');
assert.equal(items.find(b => /Normandy Shore.*Golf/i.test(b.name))?.subtype, 'entertainment', 'Normandy Shore Golf Club must classify as entertainment, not nightlife');
assert.equal(items.find(b => b.id === 'BIZ-2956788')?.subtype, 'nightlife', 'Twist nightclub must classify as nightlife');
assert.equal(items.find(b => /Mynt Lounge/i.test(b.name))?.subtype, 'nightlife', 'Mynt Lounge must classify as nightlife');
assert.ok(items.filter(b => b.subtype === 'barber').length <= 35, 'Barber count must not absorb salons');
assert.ok(items.filter(b => b.subtype === 'salon').length >= 40, 'Salon subtype must remain populated');
assert.ok(items.filter(b => b.subtype === 'spa').length >= 40, 'Spa subtype must remain populated');
assert.ok(items.filter(b => b.subtype === 'nightlife').length <= 15, 'Nightlife count must not absorb escape rooms or golf clubs');
assert.ok(data.counts.cityEnriched >= 515, `Expected 515+ deterministic active City BTR matches, got ${data.counts.cityEnriched}`);
assert.ok(!items.some(b => ['BIZ-7378517', 'BIZ-7341561', 'BIZ-7341575', 'BIZ-2755115'].includes(b.id)), 'Vending, practitioner slash, and Alexander employee cafeteria records must be excluded');
assert.ok(!items.some(b => b.receipt === '1413202'), 'Employee cafeteria receipt 1413202 must be excluded');
assert.ok(!items.some(b => b.btr === 'RL-10002515' || b.btr === 'RL-10002516'), 'Back-of-house Main Kitchen / Employee Cafeteria BTRs must not be attached');

// Verify hyphenated case/permit search preservation (e.g. PB24-07 on Development tab) alongside 7 eleven / tj maxx
const mapJs = await read('map/live-local.js');
assert.ok(mapJs.includes("h.includes('-') ? `${h} ${h.replace(/-/g, ' ')}` : h"), 'searchText must preserve hyphenated case/permit tokens alongside space-split tokens');
assert.ok(mapJs.includes("if (t.includes('-')) return hay.includes(t)"), 'found must match hyphenated permit prefixes like PB24-07');

const mapHtml = await read('map/index.html');
assert.ok(mapHtml.includes('data-view="businesses"'), 'map/index.html has Local businesses tab');
assert.ok(mapHtml.includes('data-biz-filters'), 'map/index.html has business filter container');

for (const file of ['map/live-local.js', 'map/engine-photo.js', 'scripts/sync-businesses.mjs']) {
  const run = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: await read(file), encoding: 'utf8' });
  assert.equal(run.status, 0, `${file} parses: ${run.stderr}`);
}

// Failure-path tests (async spawn so the local HTTP server stays responsive):
// 1. HTTP 503 on the full City directory fetch must fail cleanly and preserve data/businesses.json untouched.
// 2. Partial HTTP 200 missing X-InlineCount must fail cleanly and preserve data/businesses.json untouched.
const beforeHash = createHash('sha256').update(await read('data/businesses.json')).digest('hex');
const runAsync = (env) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['scripts/sync-businesses.mjs'], { cwd: root, env });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.on('error', reject);
  child.on('close', status => resolve({ status, stderr }));
});

let mode = '503', hits = 0;
const failServer = http.createServer((_req, res) => {
  hits++;
  if (mode === '503') {
    res.writeHead(503, { 'Content-Type': 'text/plain' });
    res.end('Service Unavailable');
  } else {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(Array.from({ length: 1200 }, (_, i) => ({ licenseNumber: `BTR-${i}`, licenseStatus: 'Active', dba: `Biz ${i}`, addressLine1: '100 Lincoln Rd' }))));
  }
});
await new Promise(resolve => failServer.listen(0, '127.0.0.1', resolve));
const { port } = failServer.address();
try {
  const failEnv = { ...process.env, MB_CITY_DIR_BASE: `http://127.0.0.1:${port}/licenses/page`, MB_SYNC_FAST_FAIL: '1' };
  const r503 = await runAsync(failEnv);
  assert.ok(hits >= 1, 'HTTP 503 server must actually receive the sync request');
  assert.notEqual(r503.status, 0, 'sync-businesses.mjs must exit non-zero when full City directory returns HTTP 503');
  assert.match(r503.stderr, /HTTP 503.*preserving previous data\/businesses\.json/i, 'sync-businesses.mjs must report HTTP 503 and snapshot preservation');
  assert.equal(createHash('sha256').update(await read('data/businesses.json')).digest('hex'), beforeHash, 'data/businesses.json must remain byte-identical after HTTP 503');

  mode = 'partial200';
  const prevHits = hits;
  const rPartial = await runAsync(failEnv);
  assert.ok(hits > prevHits, 'Partial 200 server must actually receive the sync request');
  assert.notEqual(rPartial.status, 0, 'sync-businesses.mjs must reject partial HTTP 200 without X-InlineCount');
  assert.match(rPartial.stderr, /Incomplete City Business Directory payload.*X-InlineCount=0/i, 'sync-businesses.mjs must report missing X-InlineCount');
  assert.equal(createHash('sha256').update(await read('data/businesses.json')).digest('hex'), beforeHash, 'data/businesses.json must remain byte-identical after partial HTTP 200');
} finally {
  failServer.close();
}

console.log(`Passed local businesses privacy, date, BTR, geo, fail-safe and syntax checks (${items.length} storefronts).`);

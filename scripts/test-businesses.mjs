import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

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
  assert.ok(!/CONDOMINIUM|CONDO ASSOC|MASTER ASSOC|HOMEOWNERS/i.test(b.name), `Condo/HOA record must be excluded on ${b.id}`);
  assert.ok(!/^(N\/?A|NONE)$/i.test(b.name), `Junk name on ${b.id}`);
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

// Regression guards: real hotel restaurants, vets, and allowlisted mixed-use restaurants must remain present
assert.ok(items.some(b => /Zaytinya/i.test(b.name)), 'Hotel restaurant Zaytinya must remain present');
assert.ok(items.some(b => /Vca Alton Road/i.test(b.name)), 'Vet clinic VCA Alton Road must remain present');
assert.ok(items.some(b => /Kosushi/i.test(b.name)), 'Allowlisted restaurant Kosushi must remain present');
assert.ok(!items.some(b => b.id === 'BIZ-7378517'), 'Vending-machine record Vape4me must be excluded');

const mapHtml = await read('map/index.html');
assert.ok(mapHtml.includes('data-view="businesses"'), 'map/index.html has Local businesses tab');
assert.ok(mapHtml.includes('data-biz-filters'), 'map/index.html has business filter container');

for (const file of ['map/live-local.js', 'map/engine-photo.js', 'scripts/sync-businesses.mjs']) {
  const run = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: await read(file), encoding: 'utf8' });
  assert.equal(run.status, 0, `${file} parses: ${run.stderr}`);
}

console.log(`Passed local businesses privacy, date, BTR, geo and syntax checks (${items.length} storefronts).`);

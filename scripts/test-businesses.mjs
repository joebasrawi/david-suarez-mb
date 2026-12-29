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

const VALID_CATS = new Set(['food', 'retail', 'care', 'culture', 'service']);
const FORBIDDEN_FIELDS = ['email', 'phone', 'owner', 'mailAddr', 'contactEmail', 'contactPhone', 'contactFirstName', 'contactLastName'];

for (const b of items) {
  assert.ok(b.id && b.name && b.address, `Missing core fields on ${b.id}`);
  assert.ok(VALID_CATS.has(b.category), `Invalid category "${b.category}" on ${b.id}`);
  assert.ok(Array.isArray(b.center) && b.center.length === 2, `Missing coords on ${b.id}`);
  const [lng, lat] = b.center;
  assert.ok(lat >= 25.755 && lat <= 25.875 && lng >= -80.195 && lng <= -80.115, `Coords outside Miami Beach on ${b.id}: ${lng},${lat}`);
  for (const field of FORBIDDEN_FIELDS) {
    assert.equal(b[field], undefined, `Privacy field "${field}" must not be present on ${b.id}`);
  }
  assert.ok(!/\S+@\S+\.\S+/.test(JSON.stringify(b)), `Possible email leaked on ${b.id}`);
}

const mapHtml = await read('map/index.html');
assert.ok(mapHtml.includes('data-view="businesses"'), 'map/index.html has Local businesses tab');
assert.ok(mapHtml.includes('data-biz-filters'), 'map/index.html has business filter container');

for (const file of ['map/live-local.js', 'map/engine-photo.js', 'scripts/sync-businesses.mjs']) {
  const run = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: await read(file), encoding: 'utf8' });
  assert.equal(run.status, 0, `${file} parses: ${run.stderr}`);
}

console.log(`Passed local businesses privacy, geo and syntax checks (${items.length} storefronts).`);

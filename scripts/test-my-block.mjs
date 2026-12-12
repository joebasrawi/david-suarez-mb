// /my-block/ address lookup and the voting record on /commission/.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
process.env.VOTING_TEST = '1'; process.env.ADDRESSES_TEST = '1';
const {parseAddress, findAddresses, readRow, streetName, floodMeaning, tideRead, feetAway, metersToLine} = await import('../block-lookup.js');
const {votingRecord, personFor} = await import('./build-voting-record.mjs');
const {median, onStreet, streetKey, streetNames} = await import('./sync-addresses.mjs');
const read = async f => readFile(new URL('../' + f, import.meta.url), 'utf8');
const book = JSON.parse(await read('data/addresses.json'));

// Snapshot shape, and nothing personal in it.
assert.ok(book.count > 9000 && book.withHeight / book.count > .9);
assert.ok(!/owner|mailing/i.test(JSON.stringify(Object.keys(book)) + book.columns), 'no owner data');
for (const rows of Object.values(book.streets)) for (const r of rows) assert.equal(r.length, book.columns.length);

// Every address we hold opens itself, in the City's spelling and in ours.
for (const [street, rows] of Object.entries(book.streets)) for (const [n] of rows) for (const text of [`${n} ${street}`, `${n} ${streetName(street)}, Miami Beach, FL 33139`]) {
  const {sure} = findAddresses(book, text);
  assert.ok(sure && sure.street === street && sure.row[0] === n, `${text} opens ${sure ? sure.row[0] + ' ' + sure.street : 'nothing'}`);
}
// What people actually type.
const sure = text => { const f = findAddresses(book, text).sure; return f ? `${f.row[0]} ${f.street}` : ''; };
const offers = text => findAddresses(book, text).map(f => `${f.row[0]} ${f.street}`);
assert.deepEqual(parseAddress('1000 west avenue, apt 4, Miami Beach'), {number: 1000, words: ['WEST', 'AVE'], elsewhere: false});
for (const text of ['1000 West Ave', '1000 W Ave', '1000 west avenue apt 4', '1000 WEST AVE #12, Miami Beach FL', '1000A West Ave', '1000-1002 West Ave', '1000 West Ave Miami Beach FL 33139', '1000 West Ave, FL 33139', '1000 West Ave 33139-1234']) assert.equal(sure(text), '1000 WEST AVE', text);
assert.equal(sure('1800 purdy'), '1800 PURDY AVE');
assert.equal(sure('300 41st Street'), '300 W 41 ST'); assert.equal(sure('300 Arthur Godfrey Road'), '300 W 41 ST');
assert.equal(sure('5011 pinetree drive'), '5011 PINE TREE DR'); assert.equal(sure('201 E Dilido Dr'), '201 E DI LIDO DR');
assert.equal(sure('1360 North View Drive'), '1360 N VIEW DR');
// Not sure means ask, never guess.
assert.equal(sure('100 dilido dr'), '', 'east or west?'); assert.deepEqual(offers('100 dilido dr').slice(0, 2), ['100 E DI LIDO DR', '100 W DI LIDO DR']);
assert.equal(sure('1205 Meridan Ave'), ''); assert.equal(offers('1205 Meridan Ave')[0], '1205 MERIDIAN AVE');
assert.equal(sure('1801 Purdy Ave x'), '');
for (const text of ['1600 Pennsylvania Ave NW, Washington, DC', '1205 Meridian Ave, Miami', '1205 Meridian Ave, Boulder, CO 80302', '1205 Meridian Ave, FL 33131', '1205 Meridian Ave, Miami Beach, FL 33131', '1205 Meridian Ave 33131']) { const f = findAddresses(book, text); assert.ok(f.elsewhere && !f.sure && !f.length, text); }
assert.equal(sure('1600 Pennsylvania Ave Washington DC'), '');
assert.deepEqual(offers('99999 Collins Ave'), [], 'no far-away guess'); assert.deepEqual(offers('Lincoln Road'), [], 'needs a number'); assert.deepEqual(offers(''), []);
assert.equal(streetName('W 41 ST'), 'W 41st St'); assert.equal(streetName('2 DI LIDO TER'), '2 Di Lido Ter'); assert.equal(streetName('N BAY RD'), 'N Bay Rd');

// Facts.
const row = (street, n) => readRow(book, street, book.streets[street].find(r => r[0] === n));
const purdy = row('PURDY AVE', 1800);
assert.match(floodMeaning({zone: 'AE', bfe: 8}).text, /about 6\.4 ft/); // NGVD29 to NAVD88
assert.ok(purdy.streetFt > 3, 'Sunset Harbour reads as raised, not the City’s old height');
assert.equal(purdy.evac, 'B');
assert.equal(floodMeaning({zone: 'AE', bfe: 8}).level, 'High risk'); assert.equal(floodMeaning({zone: 'X', sub: '0.2 PCT ANNUAL CHANCE FLOOD HAZARD'}).level, 'Moderate risk'); assert.equal(floodMeaning({zone: 'X', sub: 'AREA OF MINIMAL FLOOD HAZARD'}).level, 'Lower risk');
assert.equal(tideRead(1.2, 1.5).level, 'high'); assert.equal(tideRead(2, 1.5).level, 'watch'); assert.equal(tideRead(4, 1).level, 'ok'); assert.equal(tideRead(null, 1), null);
assert.equal(feetAway(10), 'On your block'); assert.equal(feetAway(305), '1,000 ft away');
assert.ok(metersToLine({lng: -80.14, lat: 25.79}, [[-80.141, 25.79], [-80.139, 25.79]]) < 1);
assert.equal(median([1, 2, 2, 3]), 2); assert.equal(median([1, null, 2, 3]), null, 'a blank is not a zero'); assert.equal(median([0, 2, 2, 2]), null, 'water'); assert.equal(median([2, 2, 2, 9]), null, 'a ramp');
assert.equal(streetKey('W 41ST W'), streetKey('Arthur Godfrey Rd'));
assert.deepEqual(streetNames('MERIDIAN AVE').slice(0, 2), ['MERIDIAN AVE', 'N MERIDIAN AVE']); assert.deepEqual(streetNames('E DI LIDO DR'), ['E DI LIDO DR', 'DI LIDO DR']);
const road = onStreet([{line: [[-80.141, 25.79], [-80.14, 25.79]]}, {line: [[-80.14, 25.79], [-80.139, 25.79]]}], [-80.14, 25.7901]);
assert.ok(road.d < 12); assert.equal(new Set(road.pts.map(String)).size, 5, 'five different points across joined segments');

// Voting record: hand-checkable example, then the real snapshot.
const people = [{slug: 'a', name: 'Ann Lee', aliases: ['Commissioner Ann Lee']}, {slug: 'b', name: 'Bo Diaz-Ruiz', aliases: []}, {slug: 'c', name: 'Cy Fox', aliases: []}];
const vote = (a, b, c) => [['Mayor Ann Lee', a], ['Commissioner Diaz-Ruiz', b], ['Vice-Mayor Cy Fox', c]].map(([member, v]) => ({member, vote: v}));
const item = (id, voteType, voteSummary, rollCall, sponsors = []) => ({id, itemNumber: 'R5 A', title: 'Test', meetingDate: '2026-02-01', outcome: 'Passed', voteType, voteSummary, rollCall, sponsors});
const rec = votingRecord({coverage: {}, items: [item(1, 'Separate vote', '2-1', vote('Yes', 'Yes', 'No'), ['a', 'a']), item(2, 'Separate vote', '2-0', vote('Yes', 'Yes', 'Absent')), item(3, 'Consent agenda', '3-0', vote('Yes', 'Yes', 'Yes')), item(4, 'Separate vote', '3-0', vote('Yes', 'Yes', 'No')), item(5, 'Not recorded', '', [])]}, people);
assert.deepEqual([rec.separate, rec.consent, rec.skipped, rec.unlisted, rec.splits.length], [2, 1, 1, 0, 1]);
assert.deepEqual(rec.members.c, {yes: 0, no: 1, absent: 1, recused: 0, sponsored: 0, with: {a: [0, 1], b: [0, 1]}});
assert.equal(rec.members.a.sponsored, 1); assert.deepEqual(rec.members.a.with.b, [1, 1]);
assert.equal(personFor('Commissioner Nobody', people), null);
assert.ok(book.streets['MERIDIAN AVE'].find(r => r[0] === 2105)?.[8] != null, 'a street whose name changes partway still has a height');
const real = JSON.parse(await read('data/voting-record.json'));
assert.equal(Object.keys(real.members).length, 7);
assert.equal(real.splits.find(s => s.id === '2026-05-20-c7-ai')?.tally, '4-3', 'a roll call headed "C7 AI VOTES:"');
for (const s of real.splits) { const v = Object.values(s.votes); assert.equal(s.tally, `${v.filter(x => x === 'Yes').length}-${v.filter(x => x === 'No').length}`, s.id); }

// The opening picture: low streets read warm, high streets cool, in both themes.
const {heightColor} = await import('../block-city.js');
for (const theme of ['dark', 'light']) { const [r, , b] = heightColor(1, theme).match(/\d+/g).map(Number), [r2, , b2] = heightColor(6, theme).match(/\d+/g).map(Number); assert.ok(r > b && b2 > r2); assert.equal(heightColor(0, theme), heightColor(1, theme)); assert.equal(heightColor(12, theme), heightColor(6, theme)); }

// The address must never reach the page URL, where visit counters would record it.
const code = await read('my-block.js'), home = await read('home.js');
assert.ok(!/(pushState|replaceState|location\.(search|hash)\s*=)/.test(code), 'my-block.js leaves the URL alone');
assert.ok(home.includes("sessionStorage.setItem('mb-block-query'"));
console.log(`My block: ${book.count} addresses on ${Object.keys(book.streets).length} streets. Voting record: ${real.separate} votes, ${real.splits.length} split.`);

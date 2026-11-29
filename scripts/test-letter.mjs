// Save the church: the page, the letter it shows, and the Worker's /letter route against a fake Resend.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {handle} from '../worker/src/index.js';
import {validateLetter, buildEmail, sameAddress, LETTER, SUBJECT} from '../worker/src/letter.js';
import {spanish} from '../locales/es.js';
const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');

// Page: every line of the letter is shown, the form has its fields, and the endpoint is wired.
const html = await read('save-the-church/index.html');
for (const line of LETTER) assert.ok(html.includes(line.replace(/&/g, '&amp;').replace(/'/g, '&#039;')), `page shows "${line.slice(0, 30)}"`);
assert.ok(/<input name="updates" type="checkbox" value="yes">/.test(html), 'updates is an unchecked box');
for (const name of ['firstName', 'lastName', 'email', 'note', 'updates', 'website']) assert.ok(html.includes(`name="${name}"`), `field ${name}`);
assert.ok(html.includes('data-letter-endpoint="'), 'form carries the Worker endpoint');
assert.ok(html.includes('<a href="../privacy/">Privacy</a>'), 'form links the privacy page');
assert.ok((await read('sitemap.xml')).includes('https://davidsuarezmb.com/save-the-church/'));
assert.ok((await read('privacy/index.html')).includes('<h2>Letters about the chapel</h2>'), 'privacy page covers letters');
const pages = await read('pages.js');
const copy = [...html.slice(html.indexOf('<form class="letter-form"'), html.indexOf('</form>')).matchAll(/>([^<>]+)</g), ...pages.slice(pages.indexOf('function letterPage')).matchAll(/'([A-Z][^']+[.…!])'/g)]
  .map(m => m[1].trim()).filter(text => text && text !== 'Website');
for (const text of copy) assert.ok(spanish[text], `Spanish for "${text}"`);

// Validation.
assert.deepEqual(validateLetter({firstName: ' Ana ', lastName: 'Diaz', email: 'ANA@Example.com', note: '  Hi\r\n\r\n\r\n\r\nthere  '}).letter, {firstName: 'Ana', lastName: 'Diaz', email: 'ana@example.com', updates: false, note: 'Hi\n\nthere'});
assert.equal(validateLetter({firstName: '', lastName: 'D', email: 'a@b.co'}).error, 'first_name');
assert.equal(validateLetter({firstName: 'A', lastName: '', email: 'a@b.co'}).error, 'last_name');
assert.equal(validateLetter({firstName: 'A', lastName: 'B', email: 'nope'}).error, 'email');
assert.equal(validateLetter({firstName: '<>', lastName: 'B', email: 'a@b.co'}).error, 'first_name', 'a name with nothing left for the From header');
for (const bad of ['a,b@c.co', 'a@b.co?cc=x@y.co', '"a"@b.co', 'a<b>@c.co']) assert.equal(validateLetter({firstName: 'A', lastName: 'B', email: bad}).error, 'email', bad);
assert.equal(validateLetter({firstName: 'A\u0000na', lastName: 'B', email: 'a@b.co', note: 'x\u0007y'}).letter.firstName, 'Ana', 'control characters removed');
assert.equal(sameAddress('A.N.A+x@Gmail.com'), 'ana@gmail.com');
assert.equal(sameAddress('a.n+1@example.com'), 'a.n@example.com');
assert.equal(validateLetter({firstName: 'A', lastName: 'B', email: 'a@b.co', note: 'x'.repeat(5000)}).letter.note.length, 1500);

// The email: their name on our address, replies to them, the note and their signature in the body, nothing injected.
const email = buildEmail({firstName: 'Ana "<x>"', lastName: 'Diaz', email: 'ana@example.com', note: '<b>Married here</b>'}, {from: 'letters@davidsuarezmb.com', to: ['e1@church.test', 'e2@church.test'], bcc: ['copy@test']});
assert.equal(email.from, '"Ana x Diaz via davidsuarezmb.com" <letters@davidsuarezmb.com>');
assert.equal(email.reply_to, 'ana@example.com');
assert.deepEqual(email.to, ['e1@church.test', 'e2@church.test']);
assert.deepEqual(email.bcc, ['copy@test']);
assert.equal(email.subject, SUBJECT);
assert.ok(email.text.includes('<b>Married here</b>') && email.text.includes('ana@example.com'));
assert.ok(email.html.includes('&lt;b&gt;Married here&lt;/b&gt;') && !email.html.includes('<b>Married'), 'the note is escaped in HTML');
assert.ok(email.text.indexOf('Married here') < email.text.indexOf(LETTER.at(-1)), 'the note sits before the closing line');
assert.equal(buildEmail({firstName: 'A', lastName: 'B', email: 'a@b.co', note: ''}, {from: 'f@x', to: ['t@x'], bcc: []}).bcc, undefined, 'no empty bcc');

// Worker /letter against a fake Resend and an in-memory KV.
function fakeKV() {
  const map = new Map();
  return {map, get: async k => map.get(k) ?? null, put: async (k, v) => { map.set(k, v); },
    list: async ({prefix}) => ({keys: [...map.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({name})), list_complete: true})};
}
const baseEnv = {ALLOWED_ORIGINS: 'https://davidsuarezmb.com', RESEND_API_KEY: 're_test', LETTER_FROM: 'letters@davidsuarezmb.com', LETTER_TO: 'e1@church.test, e2@church.test', LETTER_BCC: 'copy@test', LETTER_DAILY_CAP: '2', TURNSTILE_SECRET: 'ts_secret'};
const post = (body, {origin = 'https://davidsuarezmb.com', ip = '1.1.1.1'} = {}) => new Request('https://worker.test/letter', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': ip}, body: JSON.stringify(body)});
// Resend plus Turnstile's siteverify. `calls` holds only the Resend calls; `checks` the human checks.
function fakeResend(status = 200, human = {success: true, action: 'letter'}) {
  const calls = [], checks = [], icontact = [];
  return {calls, checks, icontact, impl: async (url, init) => {
    const body = JSON.parse(init.body);
    if (url.includes('turnstile')) { checks.push(body); return Response.json(human); }
    if (url.includes('icontact')) { icontact.push({url, body}); return Response.json(url.endsWith('/contacts') ? {contacts: [{contactId: '777'}]} : {subscriptions: [{}]}); }
    calls.push({url, init, body});
    return Response.json(status === 200 ? {id: 'x'} : {message: 'nope'}, {status});
  }};
}
const ana = {firstName: 'Ana', lastName: 'Diaz', email: 'ana@example.com', note: 'Please.', 'cf-turnstile-response': 'token-ok'};

let env = {...baseEnv, LETTERS: fakeKV()}, api = fakeResend();
let res = await handle(post(ana), env, api.impl);
assert.equal(res.status, 200);
assert.deepEqual(await res.json(), {ok: true});
assert.equal(api.calls.length, 1);
assert.equal(api.calls[0].url, 'https://api.resend.com/emails');
assert.equal(api.calls[0].init.headers.Authorization, 'Bearer re_test');
assert.ok(api.calls[0].init.headers['Idempotency-Key'].startsWith('sent:'));
assert.deepEqual(api.calls[0].body.to, ['e1@church.test', 'e2@church.test']);
assert.deepEqual(api.calls[0].body.bcc, ['copy@test']);
assert.equal(api.calls[0].body.reply_to, 'ana@example.com');
assert.deepEqual(api.checks[0], {secret: 'ts_secret', response: 'token-ok', remoteip: '1.1.1.1'}, 'the Turnstile token is checked with our secret');
assert.ok(!JSON.stringify(api.calls[0].body).includes('token-ok'), 'the token is not in the email');
assert.ok(![...env.LETTERS.map.keys()].some(k => k.includes('ana@')), 'KV keeps only a hash of the address');

res = await handle(post({...ana, email: 'ANA@example.com'}), env, api.impl);
assert.equal(res.status, 409, 'one letter per address');
assert.equal((await res.json()).error, 'already_sent');
assert.equal(api.calls.length, 1);

res = await handle(post({...ana, email: 'ana+again@example.com'}), env, api.impl);
assert.equal(res.status, 409, 'a +tag is the same person');
await handle(post({...ana, email: 'b@example.com'}), env, api.impl);
res = await handle(post({...ana, email: 'c@example.com'}), env, api.impl);
assert.equal(res.status, 429, 'daily cap');
assert.equal((await res.json()).error, 'daily_cap');

res = await handle(post({...ana, firstName: ''}), {...baseEnv, LETTERS: fakeKV()}, fakeResend().impl);
assert.equal(res.status, 400);
assert.equal((await res.json()).error, 'first_name');

res = await handle(post(ana), {...baseEnv, LETTER_TO: '', LETTERS: fakeKV()}, fakeResend().impl);
assert.equal(res.status, 503, 'no recipients configured: refuse rather than send nowhere');
res = await handle(post(ana), baseEnv, fakeResend().impl);
assert.equal(res.status, 503, 'no KV: no limits, so refuse');

res = await handle(post(ana, {origin: 'https://evil.test'}), {...baseEnv, LETTERS: fakeKV()}, fakeResend().impl);
assert.equal(res.status, 403);

api = fakeResend();
res = await handle(post({...ana, website: 'bot'}), {...baseEnv, LETTERS: fakeKV()}, api.impl);
assert.equal(res.status, 200);
assert.equal(api.calls.length, 0, 'the hidden field drops bots silently');

env = {...baseEnv, LETTERS: fakeKV()};
res = await handle(post(ana), env, fakeResend(500).impl);
assert.equal(res.status, 502);
assert.equal(env.LETTERS.map.size, 0, 'a failed send can be retried');

res = await handle(post(ana), {...baseEnv, LETTERS: fakeKV(), LETTER_LIMIT: {limit: async () => ({success: false})}}, fakeResend().impl);
assert.equal(res.status, 429, 'per-IP rate limit');
assert.equal((await res.json()).error, 'slow_down');

// Human check: no token, a failed check, the wrong action, or no secret configured all refuse to send.
for (const [label, body, human, envExtra, status] of [
  ['no token', {...ana, 'cf-turnstile-response': ''}, undefined, {}, 403],
  ['failed check', ana, {success: false}, {}, 403],
  ['token from another form', ana, {success: true, action: 'other'}, {}, 403],
  ['no secret configured', ana, undefined, {TURNSTILE_SECRET: ''}, 503],
]) {
  api = fakeResend(200, human);
  res = await handle(post(body), {...baseEnv, ...envExtra, LETTERS: fakeKV()}, api.impl);
  assert.equal(res.status, status, label);
  assert.equal(api.calls.length, 0, `${label}: nothing sent`);
}
assert.ok(html.includes('class="cf-turnstile') && html.includes('data-action="letter"') && html.includes('challenges.cloudflare.com/turnstile/v0/api.js'), 'page has the Turnstile widget');
assert.ok(pages.includes('turnstile?.reset('), 'a used token is replaced before the next try');

res = await handle(post(ana), {...baseEnv, LETTERS: fakeKV()}, fakeResend(409).impl);
assert.equal(res.status, 409, 'Resend idempotency conflict reads as already sent');
assert.equal((await res.json()).error, 'already_sent');

env = {...baseEnv, LETTERS: {...fakeKV(), put: async () => { throw new Error('kv down'); }}};
res = await handle(post(ana), env, fakeResend().impl);
assert.equal(res.status, 200, 'a KV write failure after sending still reports success');

// Routing: a trailing slash still sends a letter; any other path never becomes a signup.
api = fakeResend();
res = await handle(new Request('https://worker.test/letter/', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: 'https://davidsuarezmb.com'}, body: JSON.stringify(ana)}), {...baseEnv, LETTERS: fakeKV()}, api.impl);
assert.equal(res.status, 200);
assert.equal(api.calls[0]?.url, 'https://api.resend.com/emails');
api = fakeResend();
res = await handle(new Request('https://worker.test/leter', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: 'https://davidsuarezmb.com'}, body: JSON.stringify(ana)}), {...baseEnv, LETTERS: fakeKV()}, api.impl);
assert.equal(res.status, 404);
assert.equal(api.calls.length, 0);

// The record of every letter, the CSV download, and the opt-in chapel list.
const csvEnv = {...baseEnv, LETTERS: fakeKV(), LETTERS_EXPORT_PASSWORD: 'pw', ICONTACT_CHAPEL_LIST_ID: '99', ICONTACT_ACCOUNT_ID: '11', ICONTACT_FOLDER_ID: '22'};
api = fakeResend();
await handle(post({...ana, email: 'quiet@example.com', note: '=HYPERLINK("x")'}), csvEnv, api.impl);
assert.equal(api.icontact.length, 0, 'no box ticked: not added to any list');
await handle(post({...ana, email: 'keen@example.com', updates: 'yes', note: 'Line one,\n"two"'}), csvEnv, api.impl);
assert.equal(api.icontact.length, 2, 'ticked: added to iContact');
assert.deepEqual(api.icontact[0].body, [{email: 'keen@example.com', firstName: 'Ana', lastName: 'Diaz'}]);
assert.deepEqual(api.icontact[1].body, [{contactId: '777', listId: '99', status: 'normal'}], 'on the chapel list only');
assert.equal([...csvEnv.LETTERS.map.keys()].filter(k => k.startsWith('letter:')).length, 2, 'both letters recorded');
const get = auth => new Request('https://worker.test/letters.csv', {headers: auth ? {Authorization: 'Basic ' + btoa(auth)} : {}});
res = await handle(get(), csvEnv);
assert.equal(res.status, 401);
assert.ok(res.headers.get('WWW-Authenticate').startsWith('Basic'), 'the browser asks for the password');
assert.equal((await handle(get('joe:wrong'), csvEnv)).status, 401);
assert.equal((await handle(get('joe:pw'), {...csvEnv, LETTERS_EXPORT_PASSWORD: ''})).status, 401, 'no password set: locked');
res = await handle(get('joe:pw'), csvEnv);
assert.equal(res.status, 200);
assert.match(res.headers.get('Content-Disposition'), /chapel-letters-\d{4}-\d{2}-\d{2}\.csv/);
const csv = await res.text();
assert.equal(csv.replace(/^﻿/, '').split('\r\n')[0], 'Sent (UTC),First name,Last name,Email,Keep me updated,Note');
assert.ok(csv.includes(',quiet@example.com,no,"\'=HYPERLINK(""x"")"'), 'formulas are defused and quotes escaped');
assert.ok(csv.includes(',keen@example.com,yes,"Line one,\n""two"""'), 'commas, quotes and line breaks stay inside one cell');

console.log('Save the church: page, letter, email and Worker /letter route all check out.');

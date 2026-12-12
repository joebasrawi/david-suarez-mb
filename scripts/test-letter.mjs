// Save the church: the page, the letter it shows, and the Worker's /letter route against a fake Resend.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {handle, drainQueue} from '../worker/src/index.js';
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

// After sending: count the letter in Google and ask the sender to pass the page on.
const letterJs = pages.slice(pages.indexOf('function letterPage'), pages.indexOf("if(page==='save-the-church')"));
assert.ok(letterJs.includes("suarezTrack?.('letter_sent'"), 'a sent letter is reported to analytics');
assert.ok(letterJs.includes('navigator.share'), 'senders can share the page from their phone');
assert.ok(html.includes('class="letter-share"') && html.includes('data-letter-copy'), 'share box with a copy-link button');
assert.ok(/<div class="letter-share"[^>]*hidden/.test(html), 'share box stays hidden until a letter is sent');
for (const text of [...html.slice(html.indexOf('<div class="letter-share"')).split('</div>')[0].matchAll(/>([^<>]+)</g)].map(m => m[1].trim()).filter(Boolean)) assert.ok(spanish[text], `Spanish for share text "${text}"`);
// The chapel photo is the page's largest paint, so the browser fetches it first.
assert.ok(/<img src="..\/assets\/miami-beach-chapel.jpg"[^>]*fetchpriority="high"/.test(html), 'chapel photo loads first');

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
  return {map, get: async k => map.get(k) ?? null, put: async (k, v) => { map.set(k, v); }, delete: async k => { map.delete(k); },
    list: async ({prefix, limit = 1000}) => ({keys: [...map.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({name})), list_complete: true})};
}
const baseEnv = {ALLOWED_ORIGINS: 'https://davidsuarezmb.com', RESEND_API_KEY: 're_test', LETTER_FROM: 'letters@davidsuarezmb.com', LETTER_TO: 'e1@church.test, e2@church.test', LETTER_BCC: 'copy@test', LETTER_DAILY_CAP: '6', TURNSTILE_SECRET: 'ts_secret'};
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
assert.equal(res.status, 200, 'over the daily send limit: saved, not refused');
assert.deepEqual(await res.json(), {ok: true, queued: true});
assert.equal(api.calls.length, 2, 'nothing sent past the limit');
assert.equal(env.LETTERS.map.get('day:' + new Date().toISOString().slice(0, 10)), '6', 'each To and BCC address counts against the quota (2 leaders + 1 BCC = 3 a letter)');
res = await handle(post({...ana, email: 'C@example.com'}), env, api.impl);
assert.equal(res.status, 409, 'a saved letter still counts as this address\'s one letter');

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
assert.equal(csv.replace(/^﻿/, '').split('\r\n')[0], 'Written (UTC),Status,Sent (UTC),First name,Last name,Email,Keep me updated,Note');
assert.ok(csv.includes(',quiet@example.com,no,"\'=HYPERLINK(""x"")"'), 'formulas are defused and quotes escaped');
assert.ok(csv.includes(',keen@example.com,yes,"Line one,\n""two"""'), 'commas, quotes and line breaks stay inside one cell');

// The queue: Resend saying no (its daily limit) saves the letter; the cron sends saved letters
// oldest first while today has room, stops at the limit, and marks each record sent.
const qEnv = {...baseEnv, LETTER_DAILY_CAP: '6', LETTERS: fakeKV()};
res = await handle(post({...ana, email: 'q1@example.com'}), qEnv, fakeResend(429).impl);
assert.deepEqual(await res.json(), {ok: true, queued: true}, 'a Resend 429 saves the letter');
const day1 = new Date();
for (const who of ['q2', 'q3']) await new Promise(done => setTimeout(done, 5)), await handle(post({...ana, email: `${who}@example.com`}), {...qEnv, LETTER_DAILY_CAP: '0'}, fakeResend().impl);
const queueKeys = () => [...qEnv.LETTERS.map.keys()].filter(k => k.startsWith('queue:'));
assert.equal(queueKeys().length, 3);
const rec = () => [...qEnv.LETTERS.map.entries()].filter(([k]) => k.startsWith('letter:')).map(([, v]) => JSON.parse(v));
assert.ok(rec().every(r => r.status === 'queued' && r.sentAt === ''), 'saved letters are recorded as queued');
api = fakeResend();
let drained = await drainQueue(qEnv, api.impl, {now: day1, pause: 0});
assert.equal(drained.sent, 2, 'sends up to the daily limit');
assert.deepEqual(api.calls.map(c => c.body.reply_to), ['q1@example.com', 'q2@example.com'], 'oldest first, the same email as written');
assert.ok(api.calls[0].init.headers['Idempotency-Key'].startsWith('sent:'), 'same idempotency key, so a retry never doubles up');
assert.equal(queueKeys().length, 1);
assert.equal(rec().filter(r => r.status === 'sent' && r.sentAt).length, 2, 'sent letters are marked sent');
api = fakeResend();
assert.equal((await drainQueue(qEnv, api.impl, {now: day1, pause: 0})).sent, 0, 'no room left today');
assert.equal(api.calls.length, 0);
const day2 = new Date(day1.getTime() + 86400000);
api = fakeResend(429);
assert.equal((await drainQueue(qEnv, api.impl, {now: day2, pause: 0})).sent, 0);
assert.equal(queueKeys().length, 1, 'Resend still saying no: the letter waits');
api = fakeResend(500);
await drainQueue(qEnv, api.impl, {now: day2, pause: 0});
assert.equal(JSON.parse(qEnv.LETTERS.map.get(queueKeys()[0])).attempts, 1, 'other failures are retried later');
api = fakeResend();
assert.equal((await drainQueue(qEnv, api.impl, {now: day2, pause: 0})).sent, 1, 'next day: the rest goes out');
assert.equal(queueKeys().length, 0);
assert.ok(rec().every(r => r.status === 'sent'));
res = await handle(post({...ana, email: 'q4@example.com'}), {...qEnv, LETTER_DAILY_CAP: '0', LETTER_QUEUE_CAP: '0'}, fakeResend().impl);
assert.equal(res.status, 429, 'the queue has its own daily cap');
assert.equal((await res.json()).error, 'daily_cap');
env = {...baseEnv, LETTER_DAILY_CAP: '0', LETTERS: {...fakeKV(), put: async () => { throw new Error('kv down'); }}};
res = await handle(post(ana), env, fakeResend().impl);
assert.equal(res.status, 502, 'a letter that could not be saved is not reported as saved');
assert.ok(pages.includes('result.queued?'), 'the page says when a letter was saved for later');

console.log('Save the church: page, letter, email, Worker /letter route and the queue all check out.');

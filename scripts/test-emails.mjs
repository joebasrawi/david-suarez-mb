// The email archive: one page per email, nothing from the mailing tool left over, and the private export stays private.
import {readFile, readdir, access} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {handle} from '../worker/src/index.js';
const root = new URL('../', import.meta.url), read = path => readFile(new URL(path, root), 'utf8');
const {items} = JSON.parse(await read('data/emails.json')), texts = JSON.parse(await read('data/emails-search.json'));
const listing = await read('emails/index.html'), sitemap = await read('sitemap.xml');
const folders = (await readdir(new URL('emails/', root), {withFileTypes: true})).filter(f => f.isDirectory()).map(f => f.name);
assert.ok(items.length >= 111, 'emails went missing');
assert.deepEqual(folders.sort(), items.map(i => i.slug).sort(), 'one folder per email');
assert.equal(new Set(items.map(i => i.slug)).size, items.length);
for (const [n, item] of items.entries()) {
  const page = await read(`emails/${item.slug}/index.html`);
  assert.ok(n === 0 || item.date <= items[n - 1].date, 'newest first');
  assert.ok(listing.includes(`href="${item.slug}/"`) && sitemap.includes(`/emails/${item.slug}/<`), item.slug);
  assert.ok(texts[item.slug]?.[0]?.length > 10, `${item.slug} has no text`);
  for (const source of [item.html, item.es?.html].filter(Boolean)) {
    assert.doesNotMatch(source, /\[[fl]name\]|webversionurl|manage_your_subscription|app\.icontact\.com|drop content blocks|&amp;#|<(?:script|style|input|button|iframe|table|span)\b|<[^>]* on\w+=|javascript:/i, item.slug);
    for (const tag of ['p', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'strong', 'em', 'figure']) assert.equal(source.split(new RegExp(`<${tag}[ >]`)).length, source.split(`</${tag}>`).length, `${item.slug}: <${tag}> not closed`);
  }
  for (const [, file] of page.matchAll(/src="\.\.\/\.\.\/(assets\/emails\/[^"]+)"/g)) await access(new URL(file, root));
  for (const [, slug] of page.matchAll(/href="\.\.\/\.\.\/emails\/([^/"]+)\//g)) assert.ok(folders.includes(slug), `${item.slug} links to a missing email`);
  assert.ok(!page.includes('{base}'));
}

// The Worker's export: no token, no answer; with it, only emails that were really sent.
const env = {ICONTACT_ACCOUNT_ID: '1', ICONTACT_FOLDER_ID: '2', EMAILS_TOKEN: 'right'}, asked = [];
const fake = async url => {
  asked.push(url);
  const rows = url.includes('/sends') ? [{messageId: '1', status: 'released', recipientCount: '900', contactSecret: 'x'}, {messageId: '2', status: 'pending', recipientCount: '900'}, {messageId: '3', status: 'unknown', recipientCount: '900', scheduledTime: '2999-01-01T00:00:00Z'}] : [{messageId: '1', subject: 'Sent', htmlBody: 'a'}, {messageId: '2', subject: 'Scheduled', htmlBody: 'b'}, {messageId: '3', subject: 'Draft', htmlBody: 'c'}];
  return new Response(JSON.stringify({[url.includes('/sends') ? 'sends' : 'messages']: rows, total: rows.length}));
};
const ask = (token, settings = env) => handle(new Request('https://w.example/emails', {headers: token ? {Authorization: `Bearer ${token}`} : {}}), settings, fake);
assert.equal((await ask()).status, 404); assert.equal((await ask('wrong')).status, 404);
assert.equal((await handle(new Request('https://w.example/emails', {headers: {Authorization: 'right'}}), env, fake)).status, 404);
assert.equal((await ask('undefined', {...env, EMAILS_TOKEN: undefined})).status, 404); assert.equal((await ask('', {...env, EMAILS_TOKEN: ''})).status, 404);
assert.equal(asked.length, 0, 'iContact is not contacted without the token');
const answer = await (await ask('right')).json();
assert.deepEqual(answer.messages.map(m => m.subject), ['Sent']); assert.equal(answer.sends.length, 1); assert.ok(!JSON.stringify(answer).includes('contactSecret'));
console.log(`Emails: ${items.length} pages, clean and linked; the export answers only with its token.`);

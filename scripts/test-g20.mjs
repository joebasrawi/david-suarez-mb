// G20 traffic guide: findable for "miami beach g20", dated, with a FAQ Google can read, and dates that match the City's notice.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spanish} from '../locales/es.js';
const html = await readFile(new URL('../g20/index.html', import.meta.url), 'utf8');

const h1 = html.match(/<h1>([^<]+)<\/h1>/)[1];
assert.ok(/Miami Beach G20/.test(h1), `heading names Miami Beach G20 (got "${h1}")`);
assert.ok(/<title>Miami Beach G20/.test(html), 'title leads with Miami Beach G20');
assert.ok(/<time datetime="\d{4}-\d{2}-\d{2}">/.test(html), 'page shows when it was last updated');

// City notice (miamibeachfl.gov/g20): restrictions Thu Dec 10 – Wed Dec 16; summit at Doral Dec 14–15; construction pause Dec 10–20.
assert.ok(html.includes('December 10–16, 2026'));
assert.ok(html.includes('Doral on December 14–15'));

const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const faq = ld.find(x => x['@type'] === 'FAQPage');
assert.ok(faq && faq.mainEntity.length >= 4, 'FAQPage structured data with at least 4 questions');
for (const q of faq.mainEntity) {
  assert.ok(html.includes(`>${q.name}<`), `FAQ question shown on the page: ${q.name}`);
  assert.ok(html.includes(q.acceptedAnswer.text), `FAQ answer shown on the page: ${q.name}`);
}

// Every new line of copy has Spanish.
const faqHtml = html.slice(html.indexOf('<section class="faq"'), html.indexOf('</section>', html.indexOf('<section class="faq"')));
for (const text of [...faqHtml.matchAll(/>([^<>]+)</g)].map(m => m[1].trim()).filter(Boolean)) assert.ok(spanish[text], `Spanish for "${text.slice(0, 50)}"`);
assert.ok(spanish[h1], `Spanish for "${h1}"`);
console.log('g20 ok');

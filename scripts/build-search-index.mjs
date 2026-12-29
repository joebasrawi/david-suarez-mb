// Builds data/search-index.json for the site-wide search box. One compact row per thing a
// resident might look for: pages, services, agenda items, decisions, projects, events, videos, news.
import {readFile, writeFile, access} from 'node:fs/promises';
import {plainItem, sentenceCase} from '../plain-title.js';
const root = new URL('../', import.meta.url);
const load = async name => { try { return JSON.parse(await readFile(new URL('data/' + name, root), 'utf8')); } catch { return {}; } };
const exists = async path => { try { await access(new URL(path, root)); return true; } catch { return false; } };
const short = (text = '', n = 140) => { const t = String(text).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; };
// Street names anywhere in an item's full title, so a title cut short for display is still found by street.
const streets = text => [...new Set((String(text || '').match(/\b(?:\d+(?:st|nd|rd|th)|[A-Z][A-Za-z.]+(?: [A-Z][A-Za-z.]+)?) (?:Street|Avenue|Road|Drive|Terrace|Boulevard|Lane|Court|Way|Place|St|Ave|Rd|Dr|Ter|Blvd)\b/gi) || []).map(s => s.toLowerCase()))].join(', ');
const rows = [];
const add = (k, t, u, s = '', d = '', w = '') => rows.push(Object.fromEntries(Object.entries({k, t: short(t, 120), u, s: short(s), d, w}).filter(([, v]) => v)));

const PAGES = [
  ['My block', 'my-block/', 'Type your address: flood zone, street height, street work and projects nearby'],
  ['How they voted', 'commission/#votes', 'Voting record of the mayor and each commissioner'],
  ['Commission agenda', 'commission-agenda/', 'What the City Commission will vote on next'],
  ['Decisions & votes', 'commission-actions/', 'Every recorded commission vote this year'],
  ['Mayor & commission', 'commission/', 'Your mayor and commissioners'],
  ['Meetings & participation', 'meetings/', 'Meeting dates, how to attend and speak'],
  ['Ordinances & resolutions', 'legislation/', 'City laws and resolutions'],
  ['City projects', 'active-projects/', 'Construction and planning projects by neighborhood'],
  ['3D Info Map', 'map/', 'Development, local businesses, flood zones, closures and rentals'],
  ['Local businesses map', 'map/?view=businesses', 'Licensed Miami Beach storefronts, new openings and 10+ year staples'],
  ['Events', 'events/', 'City meetings and community events'],
  ['Watch David', 'media/', 'Videos from Commissioner David Suarez'],
  ['Miami Beach Today', 'news/', 'Official city news'],
  ['Resident guide', 'resident-guide/', 'Parking, trash, permits, flooding and more'],
  ['About David', 'about/', 'Commissioner David Suarez, Group 5'],
  ['Emails from David', 'emails/', 'Every email David has sent to residents'],
  ['Get the city app', 'app/', 'Report issues with Miami Beach e-Gov'],
  ['Stay informed', '#stay-informed', 'Sign up for updates from David'],
];
PAGES.forEach(([t, u, s]) => add('Page', t, u, s));

for (const i of (await load('resident-guide.json')).items || []) add('Service', i.title, `resident-guide/#${i.id}`, i.description, '', i.keywords);
for (const c of (await load('commissioners.json')).items || []) add('Official', `${c.title} ${c.name}`, `commission/?member=${c.slug}`, c.group, '', (c.aliases || []).join(' '));
for (const i of (await load('city-agenda.json')).items || []) add('Agenda', i.title, `commission-agenda/?item=${encodeURIComponent(i.id)}`, `${i.itemNumber} · ${i.section || ''}`, i.meetingDate, `${i.neighborhood || ''} ${(i.sponsors || []).join(' ')} ${streets(i.officialTitle || i.title)}`.trim());
for (const i of (await load('commission-actions.json')).items || []) {
  const p = plainItem(i.title, 120);
  add('Vote', p.headline, `commission-actions/?item=${encodeURIComponent(i.id)}`, `${i.itemNumber} · ${p.kind} · ${i.outcome || ''}${i.voteSummary ? ' ' + i.voteSummary : ''}`, i.meetingDate, `${(i.sponsors || []).join(' ')} ${streets(i.title)}`.trim());
}
for (const p of (await load('city-projects.json')).items || []) add('Project', p.title, `active-projects/?project=${encodeURIComponent(p.id)}`, [p.phase, p.neighborhood, p.limits].filter(Boolean).join(' · '), '', `${p.corridor || ''} ${p.department || ''}`);
const events = [...((await load('community-events.json')).items || [])];
for (const ev of events) add('Event', ev.title, (await exists(`events/${ev.id}/index.html`)) ? `events/${ev.id}/` : (await exists(`${ev.id}/index.html`)) ? `${ev.id}/` : 'events/', ev.description, String(ev.start || '').slice(0, 10));
for (const v of (await load('youtube.json')).items || []) add('Video', sentenceCase(v.title), `media/?video=${v.id}`, v.series, String(v.publishedAt || '').slice(0, 10));
for (const m of (await load('emails.json')).items || []) add('Email', m.subject, `emails/${m.slug}/`, m.summary, m.date, [...m.html.matchAll(/<h[23]>(.*?)<\/h[23]>/g)].map(h => h[1].replace(/<[^>]+>/g, '')).join(' · ').slice(0, 400));
for (const n of (await load('city-news.json')).items || []) add('News', n.title, n.url, n.summary, String(n.publishedAt || '').slice(0, 10));

await writeFile(new URL('data/search-index.json', root), JSON.stringify({items: rows}));
console.log(`Search index: ${rows.length} entries.`);

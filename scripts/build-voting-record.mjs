// Counts for "How they voted" on /commission/, from the approved minutes in data/commission-actions.json.
// Only votes the minutes record item by item are counted. Consent-agenda votes pass as one motion, so they are kept apart.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, isoNow, writeSnapshot } from './lib.mjs';
import { plainItem } from '../plain-title.js';

const tail = name => name.replace(/^(?:Mayor|Vice[- ]Mayor|Commissioner)\s+/i, '').trim().toLowerCase();
export function personFor(member, people) {
  const name = tail(member);
  return people.find(p => [p.name, ...(p.aliases || [])].some(a => tail(a) === name)) || people.find(p => tail(p.name).endsWith(' ' + name)) || null;
}
export function votingRecord(actions, people) {
  const blank = () => ({ yes: 0, no: 0, absent: 0, recused: 0 });
  const members = Object.fromEntries(people.map(p => [p.slug, { ...blank(), sponsored: 0, with: {} }]));
  const splits = [], unknown = new Set();
  let separate = 0, consent = 0, skipped = 0, unlisted = 0;
  for (const item of actions.items) {
    for (const slug of new Set(item.sponsors || [])) if (members[slug]) members[slug].sponsored++;
    if (item.voteType === 'Consent agenda') consent++;
    if (item.voteType !== 'Separate vote' && !(item.voteType === 'Not recorded' && item.voteBlockCount > 0)) continue;
    // Several motions in one item, or no names printed: there is no single roll call to count.
    if (!item.rollCall?.length) { unlisted++; continue; }
    // If the printed tally and the roll call disagree, the minutes need a person to read them. Leave the item out.
    const count = value => item.rollCall.filter(v => v.vote === value).length;
    if (item.voteSummary && item.voteSummary !== `${count('Yes')}-${count('No')}`) { skipped++; continue; }
    separate++;
    const votes = {};
    for (const { member, vote } of item.rollCall) {
      const person = personFor(member, people);
      if (!person) { unknown.add(member); continue; }
      votes[person.slug] = vote;
      const key = /^abstain/i.test(vote) ? 'recused' : vote.toLowerCase(); if (key in blank()) members[person.slug][key]++;
    }
    const cast = Object.entries(votes).filter(([, v]) => v === 'Yes' || v === 'No');
    if (!cast.some(([, v]) => v === 'No') || !cast.some(([, v]) => v === 'Yes')) continue;
    splits.push({ id: item.id, date: item.meetingDate, number: item.itemNumber, title: plainItem(item.title, 180).headline, outcome: item.outcome, tally: item.voteSummary || `${count('Yes')}-${count('No')}`, votes });
    for (const [a, va] of cast) for (const [b, vb] of cast) if (a !== b) {
      const pair = (members[a].with[b] ||= [0, 0]); pair[1]++; if (va === vb) pair[0]++;
    }
  }
  if (unknown.size) throw new Error('Voting record: names not on the roster: ' + [...unknown].join(', '));
  const through = actions.items.reduce((d, i) => (i.voteType === 'Separate vote' && i.meetingDate > d ? i.meetingDate : d), '');
  splits.sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number, 'en', { numeric: true }));
  return { coverage: actions.coverage, through, separate, consent, skipped, unlisted, members, splits };
}
if (process.env.VOTING_TEST !== '1') {
  const read = async name => JSON.parse(await readFile(path.join(ROOT, `data/${name}.json`), 'utf8'));
  const actions = await read('commission-actions'), people = (await read('commissioners')).items;
  const record = votingRecord(actions, people);
  await writeSnapshot('data/voting-record.json', { generatedAt: isoNow(), source: actions.source, ...record });
  console.log(`Voting record: ${record.separate} item votes, ${record.splits.length} split, ${record.skipped} left out because the tally and roll call disagree.`);
}

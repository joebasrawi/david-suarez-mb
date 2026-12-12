// Plain headlines for City Commission items. Only rearranges the official title's own words:
// it drops legal boilerplate, names the kind of item and keeps the part that says what it does.
const ACRONYMS = /\b(rfp|rfq|rfli|itb|itn|fdot|ada|fy|lpr|far|ldrs?|rda|nbcra|gob|gmcvb|psnqlc|ferc|ltc|nie|drb|hpb|lusc|mbtv|mdpl|cip|hoa|str|fpl|ai|ii|iii|iv)\b/g;
const PLACES = /\b(miami beach|miami-dade|miami|north beach|south beach|middle beach|mid-beach|florida|collins avenue|ocean drive|alton road|lincoln road|west avenue|washington avenue|normandy|south pointe|flamingo park|indian creek|biscayne|city manager|city commission|faena|fifa|world cup|art week|art basel|haas alert|steven meiner|monica matteo-salinas|tanya k\. bhatt|tanya bhatt|laura dominguez|alex fernandez|joseph magazine|david suarez|kristen rosen gonzalez|mayor|commissioner|vice-mayor)\b/g;
const MONTHS = /\b(january|february|march|april|may(?= \d)|june|july|august|september|october|november|december)\b/g;
function caseBody(text = '') {
  let out = text.replace(/\s+/g, ' ').trim();
  if (out !== out.toUpperCase()) return out;
  return out.toLowerCase()
    .replace(PLACES, p => p.replace(/\b\w/g, c => c.toUpperCase()))
    .replace(MONTHS, w => w[0].toUpperCase() + w.slice(1))
    .replace(/\b([a-z]{1,4})-(\d[a-z]?)\b/g, (m, a, b) => a.toUpperCase() + '-' + b.toUpperCase())
    .replace(ACRONYMS, w => w.toUpperCase())
    .replace(/\bcity of miami beach\b/gi, 'City of Miami Beach')
    .replace(/\b([a-z0-9]+) (park|street|avenue|drive|boulevard|causeway|bridge|golf club|community center|beachwalk|baywalk)\b/g, (m, w, k) => /^(the|a|an|of|and|city|at|in|on|for|to|each|all|public|new|dog|pocket|this|that)$/.test(w) ? m : (w[0].toUpperCase() + w.slice(1) + ' ' + k.replace(/\b\w/g, c => c.toUpperCase())))
    .replace(/\b(llc|inc)\b\.?/g, w => w === 'llc' ? 'LLC' : 'Inc.')
    .replace(/((?<!\b(?:Inc|inc|No|no|St|st|Dr|dr|Ave|ave|vs|Co|co))[.!?]\s+|[“"(]\s*)([a-z])/g, (m, p, c) => p + c.toUpperCase());
}
const lead = (prefix, text) => prefix + ' ' + caseBody(text);
const conj = verb => { const v = verb.toLowerCase(); return (/(sh|ch|s|x|z)$/.test(v) ? v + 'es' : /[^aeiou]y$/.test(v) ? v.slice(0, -1) + 'ies' : v + 's').replace(/^./, c => c.toUpperCase()); };
export function sentenceCase(text = '') {
  let out = text.replace(/\s+/g, ' ').trim();
  if (out !== out.toUpperCase()) return out.replace(/^./, c => c.toUpperCase());
  return caseBody(out).replace(/^[^A-Za-z]*[a-z]/, c => c.toUpperCase());
}
const VERBS = {approving:'Approves',authorizing:'Authorizes',accepting:'Accepts',directing:'Directs',urging:'Urges',supporting:'Supports',adopting:'Adopts',amending:'Amends',establishing:'Establishes',ratifying:'Ratifies',setting:'Sets',calling:'Calls',waiving:'Waives',appointing:'Appoints',declaring:'Declares',requesting:'Asks',recognizing:'Recognizes',designating:'Designates',creating:'Creates',approving:'Approves',confirming:'Confirms',awarding:'Awards',executing:'Executes',extending:'Extends',renewing:'Renews',opposing:'Opposes',honoring:'Honors',expressing:'Expresses',naming:'Names',co:'Co',retroactively:'Retroactively',reappointing:'Reappoints',electing:'Elects',endorsing:'Endorses',accepting_:'Accepts',granting:'Grants',increasing:'Increases',reducing:'Reduces',dissolving:'Dissolves',scheduling:'Schedules',repealing:'Repeals',submitting:'Submits',memorializing:'Memorializes',implementing:'Implements',rejecting:'Rejects',allocating:'Allocates',appropriating:'Appropriates',prioritizing:'Prioritizes',referring:'Refers',reaffirming:'Reaffirms',affirming:'Affirms',condemning:'Condemns',commemorating:'Commemorates',encouraging:'Encourages',pledging:'Pledges',proclaiming:'Proclaims',consenting:'Consents',acknowledging:'Acknowledges',modifying:'Modifies',rescinding:'Rescinds',terminating:'Terminates',adopting:'Adopts',requiring:'Requires',committing:'Commits',instructing:'Instructs',thanking:'Thanks',congratulating:'Congratulates',welcoming:'Welcomes',celebrating:'Celebrates',funding:'Funds',providing:'Provides',formally:'Formally',making:'Makes',merging:'Merges',adding:'Adds',taking:'Takes',giving:'Gives',using:'Uses',placing:'Places',changing:'Changes',continuing:'Continues',issuing:'Issues',releasing:'Releases',reducing:'Reduces',introducing:'Introduces',reintroducing:'Reintroduces',purchasing:'Purchases',closing:'Closes',raising:'Raises',pursuing:'Pursues',dedicating:'Dedicates',updating:'Updates',relating:'Relates'};
// Present tense for an -ing verb we don't have in the table: updating → Updates, standing → Stands.
const ingVerb = word => {
  const w = word.toLowerCase(); if (VERBS[w]) return VERBS[w];
  let stem = w.slice(0, -3);
  if (/([b-df-hj-np-tv-z])\1$/.test(stem) && !/(ss|ll|dd|ff|zz)$/.test(stem)) stem = stem.slice(0, -1);
  else if (/(at|iz|ov|rv|dg|uc|ir|ag|ut|ud|in|um|ur|ib|ul|ed|id|ys|yz)$/.test(stem) && !/(ain|ein)$/.test(stem)) stem += 'e';
  return conj(stem);
};
const clip = (text, limit) => text.length > limit ? text.slice(0, limit).replace(/[\s,;:]+\S*$/, '') + '…' : text;
const tidy = text => text
  .replace(/\s*\([^()]{0,140}\)/g, '')
  .replace(/^[\s,;:]+(?:AND\s+)?/i, '')
  .replace(/\s*\((?:[A-Z ,&/'’-]+)\)\.?\s*$/, '')     // trailing (DEPARTMENT)
  .split(/;\s*(?:AND\s+)?(?:FURTHER|PROVIDING|AUTHORIZING THE CITY MANAGER AND CITY CLERK|AND\b)/i)[0]
  .replace(/[\s.,;:]+$/, '').trim();
export function plainItem(raw = '', limit = 110) {
  let t = String(raw).replace(/\s+/g, ' ').trim();
  const U = t.toUpperCase();
  const legal = U.search(/\b(?:AN ORDINANCE|A RESOLUTION) OF THE .{0,40}?CITY COMMISSION\b/);
  // 1. Short staff label before the legal text, e.g. "WASHINGTON AVENUE RESIDENTIAL PLAN - LDR AMENDMENT AN ORDINANCE …"
  if (legal > 6 && legal < 140) {
    const label = t.slice(0, legal).replace(/[\s–—-]+$/, '');
    const zoning = /\bLDR|LAND DEVELOPMENT|RESILIENCY CODE|ZONING|FLUM|COMPREHENSIVE PLAN|OVERLAY\b/i.test(U);
    return { kind: /ORDINANCE/.test(U.slice(legal, legal + 14)) ? (zoning ? 'Zoning change' : 'Law change') : 'Resolution', headline: clip(sentenceCase(label), limit) };
  }
  const body = tidy(t.replace(/^(?:A RESOLUTION|AN ORDINANCE) OF THE .{0,40}?CITY COMMISSION OF THE CITY,? (?:OF )?MIAMI BEACH,?(?: FLORIDA)?,?\s*/i, '')).replace(/^([A-Z]+ING)\s+AND\s+([A-Z]+ING)\b/i, '$2').replace(/^RETROACTIVELY\s+([A-Z]+ING)\b/i, '$1 RETROACTIVELY');
  if (/^AN ORDINANCE/i.test(t)) {
    const zoning = /LAND DEVELOPMENT|RESILIENCY CODE|ZONING|COMPREHENSIVE PLAN|FUTURE LAND USE/i.test(t);
    const purpose = body.match(/,?\s+TO\s+(?:ADDITIONALLY\s+|FURTHER\s+|ALSO\s+)?((?:GRANT|ENACT|ENHANCE|STRENGTHEN|CHANGE|RENAME|REPLACE|EXEMPT|WAIVE|PROTECT|PRESERVE|PROMOTE|IMPROVE|ENSURE|STREAMLINE|EXPEDITE|AMEND|PROVIDE|LIMIT|ESTABLISH|CREATE|REQUIRE|ALLOW|PERMIT|PROHIBIT|REGULATE|CLARIFY|INCREASE|REDUCE|ADD|MODIFY|UPDATE|REVISE|EXTEND|EXPAND|REMOVE|ELIMINATE|ADJUST|AUTHORIZE|SET|RESTRICT|INCORPORATE|DESIGNATE|IMPOSE|REPEAL|CORRECT|CODIFY)\b[^;]*)/i);
    const chapter = body.match(/ENTITLED,?\s*[“"]([^”"]+)[,.]?[”"]/i);
    if (purpose) { const [verb, ...rest] = tidy(purpose[1]).split(' '); return { kind: zoning ? 'Zoning change' : 'Law change', headline: clip(lead(conj(verb), rest.join(' ')), limit) }; }
    const headline = chapter ? lead('Changes the city code on', chapter[1].replace(/[,.]$/, '')) : sentenceCase(tidy(body));
    return { kind: zoning ? 'Zoning change' : 'Law change', headline: clip(headline, limit) };
  }
  if (/^A RESOLUTION/i.test(t)) {
    const contract = body.replace(/REQUEST FOR (?:PROPOSALS|QUALIFICATIONS|LETTERS OF INTEREST)|INVITATION TO (?:BID|NEGOTIATE)/gi, 'SOLICITATION').match(/^ACCEPTING THE RECOMMENDATION OF THE CITY MANAGER,? PURSUANT TO [^,]*?(?:\b(?:RFP|RFQ|ITB|ITN|RFLI)\b[^,]*?)?,?.*?\bFOR (?:THE )?([^;,]{8,}?)(?:[;,]| AND AUTHORIZING|$)/i);
    if (contract) return { kind: 'Contract', headline: clip(lead('Picks a vendor for', tidy(contract[1])), limit) };
    const committee = body.match(/^ACCEPTING THE (?:FAVORABLE )?RECOMMENDATION OF THE (.+?(?:COMMITTEE|BOARD|ADMINISTRATION|CITY MANAGER))(?:.*?\bMEETING\b,?)?\s*(?:\([^)]*\),?\s*)?(?:AND\s+)?(?:TO\s+)?(.+)/i);
    if (committee) { const rest = committee[2]; const v = rest.match(/^([A-Z]+ING)\b\s*(.*)/i); if (v && VERBS[v[1].toLowerCase()]) return { kind: 'Resolution', headline: clip(lead(VERBS[v[1].toLowerCase()], tidy(v[2])), limit) }; const inf = rest.match(/^(APPROVE|ESTABLISH|CREATE|DIRECT|ALLOCATE|PROVIDE|AUTHORIZE|IMPLEMENT|ADOPT|AMEND|INSTALL|FUND|EXPLORE|CONSIDER|STUDY|DEVELOP|REQUIRE|ALLOW|PROHIBIT|INCREASE|REDUCE|EXTEND|RENAME|NAME|WAIVE|PURSUE|CONDUCT|HOST|SUPPORT|ACCEPT|ENTER|NEGOTIATE|EXECUTE|ISSUE|AWARD|APPROPRIATE|DESIGNATE|PLACE|INCLUDE|IDENTIFY|EVALUATE|PRIORITIZE|ENGAGE|LAUNCH|EXPAND|REVIEW|CREATE|PURCHASE|ADD)\s+(.*)/i); return { kind: 'Resolution', headline: clip(inf ? lead(conj(inf[1]), tidy(inf[2])) : sentenceCase(tidy(rest)), limit) }; }
    const verb = body.match(/^([A-Z]+ING)\b\s*(.*)/i);
    if (verb && !/^(?:THING|KING|SPRING|NOTHING|BUILDING|HOUSING|PARKING|FUNDING|SIGNING|SPENDING)$/i.test(verb[1])) return { kind: 'Resolution', headline: clip(lead(ingVerb(verb[1]), tidy(verb[2]).replace(/^THE CITY ADMINISTRATION\b/i, 'THE CITY')), limit) };
    return { kind: 'Resolution', headline: clip(sentenceCase(tidy(body)), limit) };
  }
  let m;
  if ((m = t.match(/^REQUEST(?: FOR)? APPROVAL TO ISSUE (?:AN? )?(?:[A-Z ]*?(?:PROPOSALS?|QUALIFICATIONS|BID|NEGOTIATE|INTEREST))?\s*(?:\([A-Z]+\))?\s*(?:NO\.?\s*)?[\d-]+[A-Z-]*,?\s*(?:FOR\s+)?(.+)/i)))
    return { kind: 'Bid request', headline: clip(lead('Seeks bids for', tidy(m[1]).replace(/^(?:THE)\s+/i, '')), limit) };
  if ((m = t.match(/^REQUEST(?: FOR)? APPROVAL TO ISSUE .*?\d{4}-[\dA-Z-]+,?\s*(?:FOR\s+)?(.+)/i)))
    return { kind: 'Bid request', headline: clip(lead('Seeks bids for', tidy(m[1]).replace(/^(?:THE)\s+/i, '')), limit) };
  if ((m = t.match(/^REQUEST(?: FOR)? APPROVAL TO AWARD (?:AN? )?(?:CONTRACTS? )?(?:PURSUANT TO )?(?:.*?\d{4}-[\dA-Z-]+,?\s*)?(?:FOR\s+(?:THE\s+)?)?(.+)/i)))
    return { kind: 'Contract', headline: clip(lead('Awards a contract for', tidy(m[1])), limit) };
  if ((m = t.match(/^REQUEST(?: FOR)? APPROVAL OF (.+)/i)))
    return { kind: 'Contract', headline: clip(lead('Approves', tidy(m[1])), limit) };
  if ((m = t.match(/^(?:DUAL |JOINT )?REFERRAL TO (?:THE )?(.+?)(?:\s+TO\s+|\s*[–—:]\s*|\s+-\s+|\s+(?:FOR\s+)?A DISCUSSION (?:OF|ON|REGARDING|ABOUT)\s+)(.+)/i))) {
    const who = m[1].replace(/\s*\([A-Z]+\)/g, '');
    return { kind: 'Sent to committee', headline: clip(sentenceCase(tidy(m[2])), limit), detail: sentenceCase(who) };
  }
  if ((m = t.match(/^DISCUSS(?:ION)?(?:\s*(?:\/|AND)\s*TAKE ACTION)?(?:\s+(?:REGARDING|ON|ABOUT|TO CONSIDER))?[\s,:–—-]+(?:THE\s+)?(.+)/i)))
    return { kind: 'Discussion', headline: clip(sentenceCase(tidy(m[1])).replace(/^./, c => c.toUpperCase()), limit) };
  return { kind: 'Item', headline: clip(sentenceCase(tidy(t)), limit) };
}

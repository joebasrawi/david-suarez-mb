// Pure helpers for /my-block/: reading what someone typed, naming streets and measuring distance.
// No page or network access here, so scripts/test-my-block.mjs can run the same code.
const DIRECTIONS = {N:'NORTH', S:'SOUTH', E:'EAST', W:'WEST'};
const SUFFIX = {STREET:'ST', AVENUE:'AVE', AV:'AVE', ROAD:'RD', DRIVE:'DR', TERRACE:'TER', TERR:'TER', COURT:'CT', PLACE:'PL', LANE:'LN', BOULEVARD:'BLVD', CIRCLE:'CIR', CAUSEWAY:'CSWY', PARKWAY:'PKWY', ISLAND:'IS'};
const ENDS = new Set([...Object.values(SUFFIX), 'WAY', 'PATH', 'ESPLANADE', 'MIDWAY']);
// Both what people type and the City's street names go through this, so "W Ave", "West Ave" and "West Avenue" all read the same.
const word = w => { const n = w.replace(/^(\d+)(?:ST|ND|RD|TH)$/, '$1'); return DIRECTIONS[n] || SUFFIX[n] || n; };
const KNOWN_AS = {'ARTHUR GODFREY RD':'WEST 41 ST', 'ARTHUR GODFREY':'WEST 41 ST'};
const titleCase = s => s.toLowerCase().replace(/(^|[\s/-])\w/g, c => c.toUpperCase());
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th','st','nd','rd'][n % 10] || 'th');
export const streetName = key => key.split(' ').map((w, i, all) => /^\d+$/.test(w) && /^(ST|TER|PL|CT)$/.test(all[i + 1] || '') ? ordinal(+w) : /^[NSEW]$/.test(w) ? w : titleCase(w)).join(' ');
const HERE = /^(?:MIAMI BEACH|MB|SOUTH BEACH|NORTH BEACH|MID BEACH|FISHER ISLAND|FL|FLA|FLORIDA|USA|US|UNITED STATES|(?:33109|33119|33139|33140|33141|33154)(?: ?\d{4})?)$/;
const UNIT = /^(?:(?:#|APT|APARTMENT|UNIT|SUITE|STE|PH|PENTHOUSE|FLOOR|LOBBY)\b ?)?#? ?[A-Z]{0,2}\d{0,5}[A-Z]?$/;
// Returns the house number, the street words, and whether the text names a place outside Miami Beach.
export function parseAddress(text) {
  const raw = String(text || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.'’]/g, '');
  const tidy = t => t.replace(/[^A-Z0-9# ]/g, ' ').replace(/\s+/g, ' ').trim();
  const [first, ...rest] = raw.split(',').map(tidy);
  // After a comma: a unit, our city, state or ZIP. Anything else is another place.
  const local = part => { let p = part; for (let was = null; p && p !== was;) { was = p; p = p.replace(/(?:^| )(?:MIAMI BEACH|FLORIDA|FLA|FL|USA|UNITED STATES)$/, '').replace(/(?:^| )(?:33109|33119|33139|33140|33141|33154)(?: \d{4})?$/, '').trim(); } return !p || HERE.test(p) || (UNIT.test(p) && !/^\d{5}$/.test(p) && !/^[A-Z]{2}$/.test(p)); };
  const away = part => /(?:^| )(?!(?:33109|33119|33139|33140|33141|33154)\b)\d{5}(?: \d{4})?$/.test(part);
  const elsewhere = away(first.replace(/^\d+/, '')) || rest.some(part => part && (away(part) || !local(part)));
  let clean = first.replace(/(?:#|\b(?:APT|APARTMENT|UNIT|SUITE|STE|PH|PENTHOUSE)\b).*$/, '').trim();
  // "1200 Meridian Ave Miami Beach FL 33139", without commas.
  clean = clean.replace(/(\S) (?:33109|33119|33139|33140|33141|33154)(?: \d{4})?$/, '$1').replace(/ (?:FL|FLORIDA)$/, '').replace(/ MIAMI BEACH$/, '').trim();
  // "1000-1002", "1000A" and "1000 1/2" all mean building 1000.
  const m = /^\d+(?:ST|ND|RD|TH)\b/.test(clean) ? null : clean.match(/^(\d{1,5})(?:[A-Z]\b| \d{3,5}(?= [A-Z0-9]+ )| 1 2\b)?(?: (.*))?$/);
  const words = (m ? m[2] || '' : clean).split(' ').filter(Boolean).map(word);
  // "1200 Meridian Ave 4": a bare number after the street type is a unit.
  if (words.length > 2 && /^\d+[A-Z]?$/.test(words.at(-1)) && ENDS.has(words.at(-2))) words.pop();
  return {number: m ? +m[1] : null, words, elsewhere};
}
const tight = words => words.join('').replace(/ /g, '');
// Letters to change, add, drop or swap to turn one name into the other, stopping past 2.
function typos(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev2, prev = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
    }
    prev2 = prev; prev = row;
  }
  return prev[b.length];
}
// How well the typed words name this street. 0: the full name. 1: only the direction or the street type is missing.
// 2: the start of a name, still being typed. 3: looks like a misspelling. null: a different street.
export function streetMatch(street, words) {
  const full = street.split(' ').map(word), typed = KNOWN_AS[words.join(' ')]?.split(' ') || words, want = tight(typed);
  if (tight(full) === want) return 0;
  const bare = /^(?:NORTH|SOUTH|EAST|WEST)$/.test(full[0]) && full.length > 2 ? full.slice(1) : full;
  const noEnd = list => (list.length > 1 && ENDS.has(list.at(-1)) ? list.slice(0, -1) : list);
  if ([bare, noEnd(full), noEnd(bare)].some(v => tight(v) === want)) return 1;
  for (const list of [full, bare]) {
    if (list.length >= typed.length && typed.every((w, i) => (i < typed.length - 1 || (/^\d+$/.test(list[i]) && typed.length > 1) ? list[i] === w : list[i].startsWith(w)))) return 2;
  }
  // Numbers aren't misspellings of each other: 41st St is not 42nd St.
  const name = tight(noEnd(bare)), said = tight(noEnd(/^(?:NORTH|SOUTH|EAST|WEST)$/.test(typed[0]) && typed.length > 2 ? typed.slice(1) : typed));
  if (/\d/.test(name + said) || said.length < 4) return null;
  return typos(name, said) <= (said.length < 7 ? 1 : 2) ? 3 : null;
}
// Suggestions, best first. `sure` is set only when one street fits what was typed and has that exact number.
export function findAddresses(book, text, limit = 8) {
  const {number, words, elsewhere} = parseAddress(text), none = Object.assign([], {sure: null, elsewhere});
  if (number == null || !words.length || elsewhere) return none;
  let hits = Object.entries(book.streets).map(([street, rows]) => ({street, rows, level: streetMatch(street, words)})).filter(h => h.level != null);
  if (hits.some(h => h.level < 3)) hits = hits.filter(h => h.level < 3);
  const out = [];
  for (const {street, rows, level} of hits) {
    const near = rows.map(r => ({r, d: Math.abs(r[0] - number) + (r[0] % 2 === number % 2 ? 0 : .5)})).sort((a, b) => a.d - b.d);
    if (near[0].d > 250) continue;
    const exact = near[0].d === 0;
    out.push({street, row: near[0].r, exact, level, rank: (exact ? 0 : 10) + level + near[0].d / 1000});
    if (level < 2) {
      for (const r of rows.filter(r => r[0] !== number && String(r[0]).startsWith(String(number))).slice(0, 3)) out.push({street, row: r, exact: false, level, rank: 10 + level + .5});
      if (!exact) for (const {r} of near.slice(1, 3)) if (!out.some(o => o.row === r)) out.push({street, row: r, exact: false, level, rank: 10 + level + .6});
    }
  }
  out.sort((a, b) => a.rank - b.rank || a.street.localeCompare(b.street));
  const best = hits.some(h => h.level === 0) ? 0 : 1, fits = out.filter(o => o.exact && o.level === best);
  return Object.assign(out.slice(0, limit), {sure: fits.length === 1 ? fits[0] : null, elsewhere: false});
}
export function readRow(book, street, row) {
  const [number, x, y, hood, flood, evac, zoning, historic, streetFt, zip] = row, pick = (list, i) => (i >= 0 ? book[list][i] : null);
  return {number, street, label: `${number} ${streetName(street)}`, lng: book.origin[0] + x / 1e5, lat: book.origin[1] + y / 1e5,
    hood: (pick('hood', hood) || []).at(-1) || '', flood: pick('flood', flood), evac: pick('evac', evac), zoning: pick('zoning', zoning), historic: pick('historic', historic), streetFt, zip: pick('zip', zip)};
}
const M_LAT = 110574, M_LNG = 100230; // meters per degree at 25.8° N
export function metersTo(home, point) { return Math.hypot((point[0] - home.lng) * M_LNG, (point[1] - home.lat) * M_LAT); }
export function metersToLine(home, coords) {
  let best = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const ax = (coords[i][0] - home.lng) * M_LNG, ay = (coords[i][1] - home.lat) * M_LAT;
    best = Math.min(best, Math.hypot(ax, ay));
    if (!i) continue;
    const bx = (coords[i - 1][0] - home.lng) * M_LNG, by = (coords[i - 1][1] - home.lat) * M_LAT, dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    if (len) { const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)); best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy)); }
  }
  return best;
}
export const feetAway = m => m < 25 ? 'On your block' : m < 320 ? `${(Math.round(m * 3.28084 / 50) * 50).toLocaleString('en-US')} ft away` : `${(m / 1609.34).toFixed(1)} mi away`;
// About 80 m a minute, plus a quarter for walking around blocks.
export const walkMinutes = m => Math.max(1, Math.round(m * 1.25 / 80));
// Names from the legend of the City's zoning map.
export const ZONING = [[/^RS/, 'Single-family residential'], [/^TH/, 'Townhome residential'], [/^RM-1/, 'Residential multifamily, low intensity'], [/^RM-2/, 'Residential multifamily, medium intensity'], [/^RM-3/, 'Residential multifamily, high intensity'], [/^RM-PRD/, 'Multifamily, planned residential'], [/^RMPS/, 'Residential mixed use'], [/^RPS-1/, 'Residential, medium-low density'], [/^RPS-2/, 'Residential, medium density'], [/^RPS-3/, 'Residential, medium-high density'], [/^RPS-4/, 'Residential, high density'], [/^CPS-1/, 'Commercial, limited mixed use'], [/^CPS-2/, 'Commercial, general mixed use'], [/^CPS-3/, 'Commercial, intensive mixed use'], [/^CPS-4/, 'Commercial, intensive phased bayside'], [/^RO$/, 'Residential office'], [/^CD-1/, 'Commercial, low intensity'], [/^CD-2/, 'Commercial, medium intensity'], [/^CD-3/, 'Commercial, high intensity'], [/^TC-1/, 'North Beach Town Center core'], [/^TC-2/, 'North Beach Town Center mixed use'], [/^TC-(3|C)/, 'North Beach Town Center'], [/^MXE/, 'Mixed use entertainment'], [/^GU/, 'Civic and government use'], [/^CCC/, 'Convention Center'], [/^HD/, 'Hospital'], [/^I-1/, 'Urban light industrial'], [/^GC/, 'Golf course'], [/^WD/, 'Waterway'], [/^MR/, 'Marine recreational'], [/^SPE/, 'Special public facilities, educational'], [/^ROS/, 'Recreation and open space'], [/^PF/, 'Public facility'], [/^P$/, 'Parking']];
export const zoningName = code => ZONING.find(([test]) => test.test(code || ''))?.[1] || '';
// FEMA's map here counts feet from an older zero (NGVD29). At Miami Beach it sits 1.55 ft below the one used for
// street heights and tides (NAVD88), per NOAA's VDatum, so 8 ft on FEMA's map is about 6.4 ft beside a street height.
export const NGVD_TO_NAVD = -1.553;
export function floodMeaning(flood) {
  if (!flood) return null;
  if (/^(A|V)/.test(flood.zone)) return {level: 'High risk', text: `${flood.bfe ? `In a 1-in-100-year flood, FEMA expects water to reach about ${(flood.bfe + NGVD_TO_NAVD).toFixed(1)} ft, measured from the same zero as the street height here. FEMA’s map says ${flood.bfe} ft because it uses an older zero.` : 'FEMA maps this area as flooding in a 1-in-100-year flood.'}`, insurance: 'Federally backed mortgages require flood insurance for buildings in this zone.'};
  const insurance = 'Federal rules don’t require flood insurance here, but a lender or Citizens may.';
  if (/0\.2/.test(flood.sub || '')) return {level: 'Moderate risk', text: 'Outside FEMA’s high-risk area, but inside the 1-in-500-year flood area. Flooding can still happen.', insurance};
  return {level: 'Lower risk', text: 'FEMA maps this as an area of minimal flood hazard. Flooding can still happen.', insurance};
}
// How today's highest predicted tide compares with the street, in feet above the same zero (NAVD88).
export function tideRead(streetFt, peakFt) {
  if (streetFt == null || peakFt == null) return null;
  const gap = streetFt - peakFt;
  return gap <= 0 ? {level: 'high', text: 'The predicted tide is as high as the street.'} : gap < 1 ? {level: 'watch', text: `The predicted tide comes within ${gap.toFixed(1)} ft of the street.`} : {level: 'ok', text: `The street sits ${gap.toFixed(1)} ft above the predicted tide.`};
}

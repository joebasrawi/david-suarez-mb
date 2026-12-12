import {json, escape as e, date, searchSite, href, plainItem} from './shared.js?v=583965785a';
import {findAddresses, readRow, streetName, metersTo, metersToLine, feetAway, walkMinutes, zoningName, floodMeaning, tideRead} from './block-lookup.js?v=92516c0abf';
import {cityPicture} from './block-city.js?v=306f62aa9c';
import {installBasemap} from './city-map.js?v=094b460af6';

const $ = s => document.querySelector(s);
const KEY = 'mb-my-block', NEAR = 400; // meters, about a quarter mile
const form = $('#block-form'), input = $('#block-input'), list = $('#block-options'), status = $('#block-status'), result = $('#block-result');
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const dayHere = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'}).format(new Date());
let book, options = [], active = -1, map, current = null, run = 0, typedAt = 0;
const loadBook = () => (book ||= json('addresses').catch(error => { book = null; throw error; }));
const label = o => `${o.row[0]} ${streetName(o.street)}`;

function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; }
function paint() {
  list.innerHTML = options.map((o, i) => `<li role="option" id="block-opt-${i}" aria-selected="${i === active}"><strong translate="no">${e(label(o))}</strong><span>${e(readHood(o))}</span></li>`).join('');
  list.hidden = !options.length; input.setAttribute('aria-expanded', String(!!options.length));
  active >= 0 ? input.setAttribute('aria-activedescendant', 'block-opt-' + active) : input.removeAttribute('aria-activedescendant');
}
let data; const readHood = o => readRow(data, o.street, o.row).hood;
async function suggest() {
  const text = input.value;
  try { data = await loadBook(); } catch { status.textContent = 'The address list didn’t load. Check your connection and try again.'; return null; }
  if (text !== input.value) return null;
  options = findAddresses(data, text); active = -1; paint();
  return options;
}
// Arrow keys only move the highlight; rebuilding the list would make screen readers lose their place.
function highlight(n) {
  active = n;
  [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
  input.setAttribute('aria-activedescendant', 'block-opt-' + active);
  list.children[active]?.scrollIntoView({block: 'nearest'});
}
input.addEventListener('focus', () => loadBook().catch(() => {}), {once: true});
input.addEventListener('input', () => { typedAt++; status.textContent = ''; suggest(); });
input.addEventListener('blur', () => close());
input.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') return close();
  if (!['ArrowDown', 'ArrowUp'].includes(ev.key) || !options.length) return;
  ev.preventDefault();
  if (list.hidden) { list.hidden = false; input.setAttribute('aria-expanded', 'true'); }
  highlight((active + (ev.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + options.length) % options.length);
});
list.addEventListener('pointerdown', ev => ev.preventDefault());
list.addEventListener('click', ev => { const li = ev.target.closest('li'); if (li) choose(options[[...list.children].indexOf(li)]); });
document.addEventListener('click', ev => { if (!form.contains(ev.target)) close(); });
form.addEventListener('submit', ev => { ev.preventDefault(); submitTyped(); });
async function submitTyped() {
  const picked = active >= 0 && !list.hidden ? options[active] : null, typed = input.value.trim();
  if (picked) return choose(picked);
  if (!typed) { status.textContent = 'Type a house number and street, like 1205 Meridian Ave.'; return; }
  const found = await suggest();
  if (!found) return;
  // Open a page only when exactly one address fits. Otherwise the person picks; we never guess.
  if (found.sure) return choose(found.sure);
  input.focus();
  status.textContent = found.elsewhere ? 'That looks like an address outside Miami Beach. This page only covers Miami Beach.'
    : found.length ? 'We don’t have that exact address. Did you mean one of these?'
    : /^\d+\S*\s+\S/.test(typed) ? 'No match in Miami Beach. Check the number and street name.' : 'Start with the house number, like 1205 Meridian Ave.';
  if (found.filter(o => o.exact).length > 1) status.textContent = 'More than one address fits. Pick yours.';
}

function choose(option, {quiet = false} = {}) {
  close();
  const home = readRow(data, option.street, option.row);
  status.textContent = ''; options = [];
  input.value = home.label; current = {street: option.street, number: home.number};
  show(home, quiet);
}
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
function fact(title, value, text, extra = '') { return `<div class="mb-fact"><dt>${title}</dt><dd><strong>${value}</strong>${text ? `<p>${text}</p>` : ''}${extra}</dd></div>`; }

async function show(home, quiet) {
  const mine = ++run, flood = floodMeaning(home.flood);
  result.hidden = false; $('#block-body').hidden = false; $('#block-open').classList.add('is-found'); $('#block-city').hidden = true; $('#block-sample').hidden = true;
  const isSaved = () => { const s = saved(); return s?.street === current.street && s?.number === current.number; };
  result.innerHTML = `<header class="mb-head"><div><p class="dv-kicker">${e(home.hood || 'Miami Beach')}</p><h2 id="block-title" tabindex="-1" translate="no">${e(home.label)}</h2></div><div class="button-row"><button type="button" class="hub-button secondary" id="block-back">Back to the city map</button><button type="button" class="hub-button secondary" id="block-save">${isSaved() ? 'Forget this address' : 'Remember on this device'}</button></div></header>
  <div class="mb-grid">
   <div class="mb-col">
   <section class="mb-tile mb-water" aria-labelledby="mb-water-title"><h3 id="mb-water-title">Street height and today’s tide</h3><div id="mb-tide"><p class="source-note" role="status">Checking the tide gauge…</p></div></section>
   <section class="mb-tile mb-facts" aria-labelledby="mb-facts-title"><h3 id="mb-facts-title">What applies here</h3><dl>
    ${flood ? fact('Flood zone', `<span translate="no">${e(home.flood.zone)}</span> · <span>${flood.level}</span>`, flood.text, `<p>${flood.insurance}</p>`) : ''}
    ${home.evac ? fact('Hurricane evacuation', `Zone ${e(home.evac)}`, `Be ready to leave if the County orders Zone ${e(home.evac)} to evacuate. Orders can change with each storm, so follow the County’s latest instructions.`, '<a href="https://www.miamidade.gov/global/emergency/hurricane/storm-surge-zones.page" target="_blank" rel="noreferrer">Confirm your zone with the County ↗</a>') : ''}
    ${home.zoning ? fact('Zoning', `<span translate="no">${e(home.zoning)}</span>${zoningName(home.zoning) ? ` · <span>${zoningName(home.zoning)}</span>` : ''}`, '') : ''}
    ${home.historic ? fact('Historic district', `<span translate="no">${e(home.historic.replace(/ Historic District$/, ''))}</span>`, 'The Historic Preservation Board reviews demolition and most changes you can see from outside.') : ''}
   </dl></section>
   <section class="mb-tile mb-around" aria-labelledby="mb-around-title"><h3 id="mb-around-title">Getting around</h3><div id="mb-around"></div></section>
   </div>
   <div class="mb-col">
   <section class="mb-tile mb-map" aria-label="Map of the area"><div id="mb-map"></div><p class="mb-key"><span><i class="k-home"></i>Your block</span><span><i class="k-road"></i>Street work</span><span><i class="k-project"></i>City project</span><span><i class="k-build"></i>New building</span></p></section>
   <section class="mb-tile mb-near" aria-labelledby="mb-near-title"><h3 id="mb-near-title">Within a quarter mile</h3><div id="mb-near"><p class="source-note" role="status">Looking around your block…</p></div></section>
   <section class="mb-tile mb-votes" aria-labelledby="mb-votes-title"><h3 id="mb-votes-title">On record at City Hall</h3><div id="mb-votes"></div></section>
   </div>
   <section class="mb-tile mb-act" aria-labelledby="mb-act-title"><h3 id="mb-act-title">Something wrong on your block?</h3><p>Report it to the City first so there’s a record. Then tell David.</p><div class="button-row"><a class="hub-button" href="../app/">Report it to the City →</a><a class="hub-button secondary" href="mailto:david@miamibeachfl.gov?subject=${encodeURIComponent('A problem on my block')}">Email David</a></div></section>
  </div>
  <p class="source-note mb-source">Address, zoning and historic data from the City of Miami Beach. Flood zones from FEMA. Evacuation zones from Miami-Dade County. Street height from the USGS airborne survey flown in 2024, so a street raised since then will be higher. Saved ${date(data.generatedAt, true)}. This page is a guide, not a survey or an insurance determination.</p><p class="source-note mb-source">The map pictures come from OpenStreetMap, which can see the area you’re looking at but not the address you typed. “Remember on this device” saves the address in this browser only.</p>`;
  $('#block-back').addEventListener('click', () => { run++; current = null; result.hidden = true; $('#block-body').hidden = true; input.value = ''; opening(); input.focus({preventScroll: true}); scrollTo({top: 0, behavior: calm() ? 'auto' : 'smooth'}); });
  $('#block-save').addEventListener('click', ev => {
    try { isSaved() ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, JSON.stringify(current)); } catch { return; }
    ev.currentTarget.textContent = isSaved() ? 'Forget this address' : 'Remember on this device';
  });
  if (!quiet) { result.scrollIntoView({block: 'start', behavior: calm() ? 'auto' : 'smooth'}); $('#block-title').focus({preventScroll: true}); }
  tide(home, mine); votes(home, mine); nearby(home, mine);
}

// Live NOAA predictions and gauge reading for Virginia Key, the closest station. The request carries no address.
const NOAA = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=8723214&datum=NAVD&time_zone=lst_ldt&units=english&format=json';
const noaa = async query => { const r = await fetch(NOAA + query, {signal: AbortSignal.timeout(12000)}); if (!r.ok) throw new Error('tide'); return r.json(); };
const clock = t => new Date(t.replace(' ', 'T')).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
// The prediction holds for the day; the gauge reading is asked for again after 10 minutes.
let tides = null, tidesAt = 0;
const reading = value => (value == null || String(value).trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value));
async function tide(home, mine) {
  const day = dayHere();
  if (!tides || tides.day !== day || Date.now() - tidesAt > 6e5) {
    tidesAt = Date.now();
    tides = {day, all: Promise.allSettled([noaa(`&product=predictions&interval=hilo&begin_date=${day.replace(/-/g, '')}&range=24`), noaa('&product=water_level&date=latest')])};
  }
  const [predicted, gauge] = await tides.all;
  if (mine !== run) return;
  const highs = (predicted.value?.predictions || []).filter(p => p.type === 'H' && reading(p.v) != null), peak = highs.sort((a, b) => b.v - a.v)[0], now = reading(gauge.value?.data?.[0]?.v);
  const read = tideRead(home.streetFt, peak ? +peak.v : null), box = $('#mb-tide');
  if (!peak) tides = null;
  if (home.streetFt == null && !peak) { box.innerHTML = '<p>Street height and tide data aren’t available right now.</p>'; return; }
  // Room above the street line for its label, however high the street is.
  const top = Math.max(6, (home.streetFt || 0) * 1.3 + 1), at = v => Math.max(3, Math.min(97, (v + 2) / (top + 2) * 100)).toFixed(1);
  box.innerHTML = `${home.streetFt != null ? `<p class="mb-big"><strong>${home.streetFt.toFixed(1)} ft</strong> street height above sea level*</p>` : '<p>We don’t have a reliable street height for this address.</p>'}
   ${home.streetFt != null && peak ? `<div class="mb-gauge is-${read.level}" aria-hidden="true"><span class="g-water" style="--h:${at(+peak.v)}%"></span><span class="g-tide${at(+peak.v) < 20 ? ' is-low' : ''}" style="--h:${at(+peak.v)}%"><b>High tide ${(+peak.v).toFixed(1)} ft</b></span><span class="g-street" style="--h:${at(home.streetFt)}%"><b>Your street ${home.streetFt.toFixed(1)} ft</b></span></div>` : ''}
   ${peak ? `<p class="mb-read">${read ? read.text + ' ' : ''}Today’s highest tide is ${(+peak.v).toFixed(1)} ft at ${clock(peak.t)}.${now != null ? ` The gauge reads ${now.toFixed(1)} ft now.` : ''}</p>` : '<p class="mb-read">The tide gauge isn’t answering. Try again later.</p>'}
   <p class="source-note">Heavy rain, storms and water pushing up through drains can flood a street that sits above the tide. <span>*Feet above NAVD88, the zero line surveyors use.</span> Tides from <a href="https://tidesandcurrents.noaa.gov/stationhome.html?id=8723214" target="_blank" rel="noreferrer">NOAA, Virginia Key ↗</a>.</p>`;
}

function votes(home, mine) {
  const words = streetName(home.street).replace(/^[NSEW] /, ''), long = words.replace(/\bAve$/, '(?:Ave|Avenue)').replace(/\bSt$/, '(?:St|Street)').replace(/\bRd$/, '(?:Rd|Road)').replace(/\bDr$/, '(?:Dr|Drive)').replace(/\bTer$/, '(?:Ter|Terrace)').replace(/\bBlvd$/, '(?:Blvd|Boulevard)');
  const test = new RegExp('\\b' + long + '\\b', 'i'), base = words.replace(/ \S+$/, '');
  searchSite(/^\d/.test(base) ? words.replace(/ St$/, ' street') : base).then(found => {
    if (mine !== run) return;
    const hits = found.filter(r => (!/^[a-z]+:/i.test(r.u) || /^https:\/\/([a-z0-9-]+\.)*miamibeachfl\.gov\//i.test(r.u)) && ['Vote', 'Agenda', 'Video', 'News'].includes(r.k) && test.test(`${r.t} ${r.s || ''} ${r.w || ''}`)).sort((a, b) => (b.d || '').localeCompare(a.d || '')).slice(0, 5);
    $('#mb-votes').innerHTML = hits.length ? `<ul class="mb-list">${hits.map(r => `<li><a ${/^https:\/\//.test(r.u) ? `href="${e(r.u)}" target="_blank" rel="noreferrer"` : `href="${e(href(r.u))}"`}><strong>${e(r.t)}</strong><span>${e([r.s, r.d && date(r.d, true)].filter(Boolean).join(' · '))}</span></a></li>`).join('')}</ul>` : `<p>We didn’t find ${e(words)} in the titles of this year’s commission items.</p><p><a href="../commission-actions/">Search all decisions →</a></p>`;
  }).catch(() => { if (mine === run) $('#mb-votes').innerHTML = '<p>City Hall records didn’t load. Refresh the page to try again.</p><p><a href="../commission-actions/">Search all decisions →</a></p>'; });
}

const layers = {};
async function look(home, only = ['around', 'city-projects', 'development', 'live-local', 'str']) {
  // A file that fails to load is asked for again next time, and its list says so instead of reading as "nothing nearby".
  const load = name => (layers[name] ||= json(name).catch(() => { delete layers[name]; return null; }));
  const [around, projects, development, liveLocal, str] = await Promise.all(['around', 'city-projects', 'development', 'live-local', 'str'].map(n => (only.includes(n) ? load(n) : null)));
  const soon = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const roads = [...new Map((around?.closures.features || []).map(f => ({p: f.properties, m: metersToLine(home, f.geometry.coordinates), at: f.geometry.coordinates[f.geometry.coordinates.length >> 1]})).filter(r => r.m < NEAR && (r.p.expires || '9') >= soon).sort((a, b) => b.m - a.m).map(r => [r.p.permit, r])).values()].sort((a, b) => a.m - b.m);
  const work = [...new Map((projects?.items || []).filter(p => Number.isFinite(p.lat)).map(p => ({p, m: metersTo(home, [p.lng, p.lat]), at: [p.lng, p.lat]})).filter(r => r.m < NEAR).sort((a, b) => b.m - a.m).map(r => [r.p.projectNumber || r.p.title, r])).values()].sort((a, b) => a.m - b.m);
  const seen = new Set((liveLocal?.applications || []).map(p => p.location?.toLowerCase()));
  const builds = [...(liveLocal?.applications || []).map(p => ({...p, live: true})), ...(development?.projects || []).filter(p => !seen.has(p.location?.toLowerCase()))].filter(p => p.center).map(p => ({p, m: metersTo(home, p.center), at: p.center})).filter(r => r.m < NEAR).sort((a, b) => a.m - b.m);
  const rentals = (str?.buildings || []).filter(b => b.center && b.licensed && metersTo(home, b.center) < NEAR).reduce((n, b) => n + b.licensed, 0);
  return {around, projects, development, liveLocal, str, roads, work, builds, rentals};
}
async function nearby(home, mine) {
  const {around, projects, development, liveLocal, str, roads, work, builds, rentals} = await look(home);
  if (mine !== run) return;
  const today = dayHere();
  const group = (key, title, ok, rows, none, row) => `<section class="mb-group"><h4><i class="k-${key}" aria-hidden="true"></i>${title}${ok ? ` <span>${rows.length}</span>` : ''}</h4>${!ok ? '<p>This list didn’t load. Refresh the page to try again.</p>' : rows.length ? `<ul class="mb-list">${rows.slice(0, 4).map(row).join('')}</ul>${rows.length > 4 ? `<details class="mb-more"><summary>Show ${rows.length - 4} more</summary><ul class="mb-list">${rows.slice(4, 24).map(row).join('')}</ul></details>` : ''}` : `<p>${none}</p>`}</section>`;
  const stage = {approved: 'Approved', review: 'Under review'};
  $('#mb-near').innerHTML = group('road', 'Street work permits', around, roads, 'No current street or lane permits nearby.', r => `<li><div><strong>${e(r.p.kind || 'Street work')}</strong><span><b translate="no">${e(r.p.address)}</b> · ${r.p.expires ? (r.p.expires >= today ? 'Until ' : 'Permit ended ') + date(r.p.expires, true) : 'No end date listed'} · ${feetAway(r.m)}</span></div></li>`)
    + group('project', 'City projects', projects, work, 'No City projects mapped nearby.', r => `<li><a href="../active-projects/?project=${encodeURIComponent(r.p.id)}"><strong>${e(r.p.title)}</strong><span>${e(r.p.sourceLayer?.phase || r.p.phase || 'Project')} · ${feetAway(r.m)}</span></a></li>`)
    + group('build', 'New and bigger buildings', development && liveLocal, builds, 'No major building applications nearby.', r => `<li><a href="../map/"><strong translate="no">${e(r.p.location)}</strong><span>${[r.p.stories ? `${r.p.stories} stories` : '', r.p.live ? 'Live Local Act' : '', stage[r.p.stage] || e(r.p.status || ''), feetAway(r.m)].filter(Boolean).join(' · ')}</span></a></li>`)
    + (!str ? '<p class="source-note">The short-term rental count didn’t load.</p>' : rentals ? `<p class="source-note">${rentals} licensed short-term rental ${rentals === 1 ? 'unit' : 'units'} nearby.</p>` : '');
  const near = (items, at) => items.map(f => ({f, m: metersTo(home, at(f))})).sort((a, b) => a.m - b.m)[0];
  const stop = near(around?.trolleyStops.features || [], f => f.geometry.coordinates), park = near(around?.parks.features || [], f => f.properties.center);
  $('#mb-around').innerHTML = !around ? '<p>This list didn’t load. Refresh the page to try again.</p><p><a href="../map/">See it all on the 3D map →</a></p>' : `<ul class="mb-list">${stop ? `<li><div><strong>Free trolley</strong><span><b translate="no">${e(stop.f.properties.name)}</b> · ${walkMinutes(stop.m)} min walk</span></div></li>` : ''}${park ? `<li><div><strong translate="no">${e(park.f.properties.name)}</strong><span>${park.f.properties.address ? `<b translate="no">${e(park.f.properties.address)}</b> · ` : ''}${walkMinutes(park.m)} min walk</span></div></li>` : ''}</ul><p><a href="../map/">See it all on the 3D map →</a></p>`;
  drawMap(home, mine, [...roads.map(r => ['road', r, (r.p.kind || 'Street work') + ', ' + r.p.address]), ...work.map(r => ['project', r, r.p.title]), ...builds.map(r => ['build', r, r.p.location])]).catch(() => { leaflet = null; if (mine === run) $('#mb-map').innerHTML = '<p class="source-note">The map didn’t load. The lists still work.</p>'; });
}
const asset = (tag, attrs) => new Promise((ok, no) => { const n = Object.assign(document.createElement(tag), attrs); n.onload = ok; n.onerror = no; document.head.append(n); });
let leaflet;
async function drawMap(home, mine, marks) {
  leaflet ||= Promise.all([
    asset('link', {rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=', crossOrigin: ''}),
    asset('script', {src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=', crossOrigin: ''})]);
  await leaflet;
  if (mine !== run) return;
  map?.remove();
  map = L.map('mb-map', {scrollWheelZoom: false, zoomControl: true}).setView([home.lat, home.lng], 16);
  installBasemap(map);
  L.circle([home.lat, home.lng], {radius: NEAR, color: '#6ab9ae', weight: 1.5, fillOpacity: .05, interactive: false}).addTo(map);
  const colors = {road: '#ef9b61', project: '#74bcf3', build: '#d4b5f2'};
  for (const [kind, r, name] of marks) L.circleMarker([r.at[1], r.at[0]], {radius: 6, color: '#17343c', weight: 1.5, fillColor: colors[kind], fillOpacity: 1}).addTo(map).bindPopup(`<strong>${e(name)}</strong><br>${feetAway(r.m)}`);
  L.marker([home.lat, home.lng], {icon: L.divIcon({className: 'mb-pin', iconSize: [22, 22], iconAnchor: [11, 11]}), title: home.label, alt: home.label}).addTo(map);
}

// Before a search: the whole city as dots, and one real block as an example of what comes back.
const SAMPLE = ['PURDY AVE', 1800];
let picture;
function opening() {
  $('#block-open').classList.remove('is-found'); $('#block-city').hidden = false;
  if (picture) picture.clear();
  else picture = cityPicture({book: data, canvas: $('#city-canvas'), tip: $('#city-tip'), level: $('#city-level'), value: $('#city-value'), count: $('#city-count'), name: (street, row) => `${row[0]} ${streetName(street)}`, onPick: (street, row) => choose({street, row, exact: true})});
  sample().catch(() => {});
}
async function sample() {
  const box = $('#block-sample'), row = data.streets[SAMPLE[0]]?.find(r => r[0] === SAMPLE[1]);
  if (!row) return;
  box.hidden = false;
  if (box.childElementCount) return;
  const home = readRow(data, SAMPLE[0], row), flood = floodMeaning(home.flood);
  const cell = (value, text) => `<div><dt>${text}</dt><dd>${value}</dd></div>`;
  const cells = [home.streetFt != null && cell(`${home.streetFt.toFixed(1)} ft`, 'Street height'), flood && cell(`<span translate="no">${e(home.flood.zone)}</span>`, 'Flood zone'), home.evac && cell(`<span translate="no">${e(home.evac)}</span>`, 'Evacuation zone')].filter(Boolean);
  const paintSample = more => { box.innerHTML = `<h2>For example, <span translate="no">${e(home.label)}</span></h2><dl>${[...cells, ...more].join('')}</dl><button type="button" class="block-sample-open">See the full example →</button>`; };
  paintSample([]);
  box.addEventListener('click', ev => { if (ev.target.closest('.block-sample-open')) choose({street: SAMPLE[0], row, exact: true}); });
  const {projects, development, liveLocal, work, builds} = await look(home, ['city-projects', 'development', 'live-local']);
  paintSample([projects && cell(work.length, 'City projects nearby'), development && liveLocal && cell(builds.length, 'New buildings nearby')].filter(Boolean));
}

// Typed on the homepage, or remembered from last time. The address never goes in the page URL, because visit counters record URLs.
(async () => {
  let from = ''; try { from = sessionStorage.getItem('mb-block-query') || ''; sessionStorage.removeItem('mb-block-query'); } catch {}
  const mine = saved();
  const before = typedAt;
  try { data = await loadBook(); } catch { if (from) input.value = from; status.textContent = 'The address list didn’t load. Check your connection and try again.'; return; }
  if (typedAt !== before) { if (!current) opening(); return; } // Someone started typing while the list loaded.
  if (from) { input.value = from; await submitTyped(); if (!current) opening(); return; }
  const row = mine && data.streets[mine.street]?.find(r => r[0] === mine.number);
  if (row) choose({street: mine.street, row, exact: true}, {quiet: true}); else opening();
})();

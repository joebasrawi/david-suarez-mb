const DATA_URLS = {
  actions: '../data/commission-actions.json',
  commissioners: '../data/commissioners.json'
};

const state = {
  data: null,
  people: new Map(),
  selectedId: null,
  query: '',
  meeting: 'all',
  outcome: 'Passed',
  voteType: 'all',
  amendedOnly: false,
  davidOnly: false,
  splitOnly: false
};
// A recorded tally that isn't unanimous, e.g. 5-2 or 4-3.
const isSplit = item => /^\d+-\d+$/.test(item.voteSummary || '') && !/-0$/.test(item.voteSummary);
const tallyDots = item => { const m = (item.voteSummary || '').match(/^(\d+)-(\d+)$/); if (!m) return ''; return '<span class="dv-dots" aria-hidden="true">' + '<i class="y"></i>'.repeat(+m[1]) + '<i></i>'.repeat(+m[2]) + '</span>'; };

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function displayDate(value, short = false) {
  if (!value) return 'Date unavailable';
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-US', short
    ? { month: 'short', day: 'numeric', year: 'numeric' }
    : { month: 'long', day: 'numeric', year: 'numeric' });
}

// Plain headline from shared.js (loaded as a module on every page); falls back to the cleaned official title.
const plainOf = value => globalThis.plainItem ? globalThis.plainItem(value, 140) : { kind: '', headline: friendlyTitle(value) };
function friendlyTitle(value = '') {
  const trimmed = value
    .replace(/^(?:A RESOLUTION|AN ORDINANCE) OF THE MAYOR AND CITY COMMISSION OF THE CITY OF MIAMI BEACH,? FLORIDA,?\s*/i, '')
    .replace(/^REQUEST FOR APPROVAL TO\s*/i, '')
    .replace(/^DISCUSS(?:\/TAKE ACTION)?(?:\s*[-–—:]\s*|\s+)/i, '')
    .split(/;\s+(?:AND|FURTHER)\b/i)[0]
    .replace(/\s+/g, ' ')
    .trim();
  const shortened = trimmed.length > 210 ? `${trimmed.slice(0, 207).replace(/\s+\S*$/, '')}…` : trimmed;
  return shortened.toLowerCase()
    .replace(/^./, letter => letter.toUpperCase())
    .replace(/\bmiami beach\b/g, 'Miami Beach')
    .replace(/\bmiami-dade\b/g, 'Miami-Dade')
    .replace(/\b(rfp|rfq|itb|itn|fy|derm|lpr|far|ldr|nbcra|rda)\b/g, word => word.toUpperCase());
}

async function loadJson(url) {
  const response = await fetch(`${url}?v=20260904b`, { cache: 'no-store',signal:AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

function populateSelect(selector, values) {
  const select = document.querySelector(selector);
  values.forEach(({ value, label }) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.append(option);
  });
}

function renderCoverage() {
  const { coverage, meetings, items } = state.data;
  const passed = items.filter(item => item.outcome === 'Passed').length;
  const amended = items.filter(item => item.amendments.length).length;
  document.querySelector('#coverage-summary').textContent = `Every item the City Commission voted on in 2026, through ${displayDate(coverage.throughDate)}.`;
  document.querySelector('#passed-stat').textContent = passed.toLocaleString();
  document.querySelector('#meeting-stat').textContent = coverage.publishedMinutesCount;
  document.querySelector('#amended-stat').textContent = amended;
  document.querySelector('#split-stat').textContent = items.filter(isSplit).length;
  document.querySelector('#meeting-status-row').innerHTML = meetings.map(meeting => `<span class="${meeting.minutesStatus.includes('Pending') ? 'is-pending' : ''}"><i class="fa-solid ${meeting.minutesStatus.includes('Pending') ? 'fa-clock' : 'fa-circle-check'}" aria-hidden="true"></i>${escapeHtml(displayDate(meeting.date, true))}: ${escapeHtml(meeting.minutesStatus)}</span>`).join('');
}

function setupFilters() {
  populateSelect('#meeting-filter', [...state.data.meetings].reverse().map(meeting => ({ value: meeting.date, label: `${displayDate(meeting.date, true)} · ${meeting.title}` })));
  const outcomes = [...new Set(state.data.items.map(item => item.outcome))].sort();
  populateSelect('#outcome-filter', outcomes.filter(value => value !== 'Passed').map(value => ({ value, label: value })));
  populateSelect('#vote-type-filter', [...new Set(state.data.items.map(item => item.voteType))].sort().map(value => ({ value, label: value })));
}

function filteredItems() {
  const query = state.query.toLowerCase();
  return state.data.items.filter(item => {
    const sponsorText = item.sponsors.map(slug => state.people.get(slug)?.name || '').join(' ');
    const haystack = [item.itemNumber, item.title, item.action, item.motion, item.voteSummary, item.voteType, item.outcome, sponsorText, ...item.amendments].join(' ').toLowerCase();
    return (!query || haystack.includes(query))
      && (state.meeting === 'all' || item.meetingDate === state.meeting)
      && (state.outcome === 'all' || item.outcome === state.outcome)
      && (state.voteType === 'all' || item.voteType === state.voteType)
      && (!state.amendedOnly || item.amendments.length > 0)
      && (!state.davidOnly || item.sponsors.includes('david-suarez'))
      && (!state.splitOnly || isSplit(item));
  }).sort((a, b) => b.meetingDate.localeCompare(a.meetingDate) || a.itemNumber.localeCompare(b.itemNumber, undefined, { numeric: true }));
}

function renderList({ preserveSelection = true } = {}) {
  const items = filteredItems();
  document.querySelector('#result-count').textContent = `${items.length.toLocaleString()} recorded ${items.length === 1 ? 'action' : 'actions'} shown`;
  document.querySelector('#list-count').textContent = items.length.toLocaleString();
  const list = document.querySelector('#decision-list');
  if(!preserveSelection)list.scrollTop=0;
  if (!items.length) {
    list.innerHTML = '<div class="empty-list"><strong>No decisions match these filters.</strong><br>Try searching another phrase or clearing a filter.</div>';
    state.selectedId = null;
    renderDetail();
    return;
  }
  if (!preserveSelection || !items.some(item => item.id === state.selectedId)) state.selectedId = items[0].id;
  let lastDate = '';
  list.innerHTML = items.map(item => {
    const plain = plainOf(item.title);
    const group = item.meetingDate !== lastDate ? `<div class="dv-group" role="presentation"><span>${escapeHtml(displayDate(item.meetingDate))}</span><span>${items.filter(i => i.meetingDate === item.meetingDate).length}</span></div>` : '';
    lastDate = item.meetingDate;
    const tags = [plain.kind && `<span class="dv-kind">${escapeHtml(plain.kind)}</span>`, item.outcome !== 'Passed' && `<span class="dv-outcome" data-outcome="${escapeHtml(item.outcome)}">${escapeHtml(item.outcome)}</span>`, item.amendments.length && '<span class="dv-tag">Amended</span>', item.voteType === 'Consent agenda' && '<span class="dv-tag">Consent</span>'].filter(Boolean).join('');
    return `${group}<button type="button" class="agenda-card decision-card dv-row ${state.selectedId === item.id ? 'is-selected' : ''}" data-item="${escapeHtml(item.id)}" aria-pressed="${state.selectedId === item.id}">
    <span class="agenda-number">${escapeHtml(item.itemNumber)}</span>
    <span class="agenda-card-copy">
      <h3>${escapeHtml(plain.headline)}</h3>
      <span class="dv-meta">${tags}${item.voteSummary ? `<span class="dv-tally${isSplit(item) ? ' is-split' : ''}">${tallyDots(item)}${escapeHtml(item.voteSummary)}</span>` : ''}</span>
    </span>
  </button>`;
  }).join('');
  renderDetail();
}

function renderSponsors(item) {
  if (!item.sponsors.length) return '<p class="department-sponsors">No elected sponsor was identified in the approved minutes for this item.</p>';
  return `<div class="sponsor-grid">${item.sponsors.map(slug => {
    const person = state.people.get(slug);
    if (!person) return '';
    return `<a class="sponsor-card" href="${escapeHtml(person.profileUrl)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(person.portrait)}" alt="Official portrait of ${escapeHtml(person.name)}"><span><strong>${escapeHtml(person.name)}</strong><span>${escapeHtml(person.title)} · ${escapeHtml(person.group)}</span></span></a>`;
  }).join('')}</div>`;
}

function personFor(member) {
  const clean = member.replace(/\s+/g, ' ').trim().toLowerCase();
  for (const person of state.people.values()) if ([person.name, ...(person.aliases || [])].some(alias => alias.toLowerCase() === clean || clean.endsWith(alias.toLowerCase()))) return person;
  return null;
}
function renderRollCall(item) {
  if (!item.rollCall.length) return '<p class="roll-call-empty">The approved minutes don’t list a member-by-member roll call for this item.</p>';
  return `<ul class="dv-roll">${item.rollCall.map(vote => {
    const person = personFor(vote.member), v = (vote.vote || '').toLowerCase();
    const cls = v === 'yes' ? 'is-yes' : v === 'no' ? 'is-no' : 'is-other';
    const name = person ? person.name : vote.member.replace(/^(Mayor|Vice-Mayor|Commissioner)\s+/, '');
    const role = person ? person.title : (vote.member.match(/^(Mayor|Vice-Mayor|Commissioner)/) || [''])[0];
    return `<li class="${cls}${/Suarez/i.test(vote.member) ? ' is-david' : ''}">${person ? `<img src="${escapeHtml(person.portrait)}" alt="" loading="lazy">` : '<span class="dv-avatar" aria-hidden="true"></span>'}<span class="dv-who"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(role)}</span></span><span class="dv-chip">${escapeHtml(vote.vote)}</span></li>`;
  }).join('')}</ul>`;
}

function renderDetail() {
  const detail = document.querySelector('#decision-detail');
  const item = state.data?.items.find(candidate => candidate.id === state.selectedId);
  if (!item) {
    detail.innerHTML = '<div class="empty-detail"><i class="fa-regular fa-circle-check" aria-hidden="true"></i><h2>Select a decision</h2><p>Choose an item to see its vote path, roll call, amendments, sponsors, and official minutes.</p></div>';
    return;
  }
  const meeting = state.data.meetings.find(candidate => candidate.id === item.meetingId);
  const plain = plainOf(item.title);
  const [yes, no] = (item.voteSummary || '').split('-').map(Number);
  detail.innerHTML = `<div class="detail-inner dv-detail">
    <div class="dv-detail-top"><span class="dv-num">${escapeHtml(item.itemNumber)}</span><span>${escapeHtml(displayDate(item.meetingDate))}</span>${plain.kind ? `<span class="dv-kind">${escapeHtml(plain.kind)}</span>` : ''}<span class="outcome-badge" data-outcome="${escapeHtml(item.outcome)}">${escapeHtml(item.outcome)}</span></div>
    <h2>${escapeHtml(plain.headline)}</h2>
    <details class="official-title"><summary>Read the official title</summary><p>${escapeHtml(item.title)}</p></details>
    ${/first reading/i.test(item.action) ? '<p class="notice dv-notice"><strong>First reading, not final.</strong> This vote moves the ordinance forward; it comes back for a second vote before it becomes law.</p>' : ''}
    <section class="dv-vote" aria-label="How the commission voted">
      <div class="dv-score"><strong>${escapeHtml(item.voteSummary ? item.voteSummary.replace('-', '–') : '—')}</strong><span>${escapeHtml(item.voteSummary ? (isSplit(item) ? 'Split vote' : 'Unanimous') : 'Tally not recorded')}</span><span class="dv-path">${escapeHtml(item.voteType)}</span></div>
      ${renderRollCall(item)}
    </section>
    <section class="dv-block"><h3>What happened</h3><blockquote>${escapeHtml(item.action || 'See the approved minutes.')}</blockquote></section>
    ${item.amendments.length ? `<section class="dv-block dv-amend"><h3>Changed during the meeting</h3>${item.amendments.map(amendment => `<p>${escapeHtml(amendment)}</p>`).join('')}</section>` : ''}
    ${item.motion ? `<section class="dv-block"><h3>Motion</h3><p>${escapeHtml(item.motion)}</p></section>` : ''}
    <section class="dv-block"><h3>Sponsors</h3>${renderSponsors(item)}</section>
    ${item.recordExcerpt ? `<details class="dv-more"><summary>Read the extracted minutes</summary><div class="details-body record-evidence">${escapeHtml(item.recordExcerpt)}${item.recordExcerpt.length >= 18000 ? "\nExcerpt shortened. See the linked minutes for the complete record." : ""}</div></details>` : ''}
    <div class="dv-actions"><a class="dv-primary" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noreferrer">Approved minutes <span aria-hidden="true">↗</span></a>${meeting?.videoUrl ? `<a href="${escapeHtml(meeting.videoUrl)}" target="_blank" rel="noreferrer">Watch the meeting <span aria-hidden="true">↗</span></a>` : ''}<button type="button" data-copy-link>Copy link</button><button type="button" class="back-to-list" data-back-to-list>Back to list</button></div>
    <p class="source-note">${escapeHtml(item.voteBasis || 'Extracted from approved minutes. The City’s official record is authoritative.')}</p>
  </div>`;
  const params = new URLSearchParams(location.search);
  params.set('item', item.id);
  for(const [key,value] of Object.entries({q:state.query,meeting:state.meeting,outcome:state.outcome,vote:state.voteType,amended:state.amendedOnly?'1':'',david:state.davidOnly?'1':'',split:state.splitOnly?'1':''})){if(value && value!=='all')params.set(key,value);else params.delete(key);}
  if(state.outcome==='all')params.set('outcome','all');
  history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
}

function resetFilters() {
  state.query = '';
  state.meeting = 'all';
  state.outcome = 'Passed';
  state.voteType = 'all';
  state.amendedOnly = false;
  state.davidOnly = false;
  state.splitOnly = false;
  document.querySelector('#split-filter').checked = false;
  document.querySelector("#decision-david").checked=false;
  document.querySelector('#decision-search').value = '';
  document.querySelector('#meeting-filter').value = 'all';
  document.querySelector('#outcome-filter').value = 'Passed';
  document.querySelector('#vote-type-filter').value = 'all';
  document.querySelector('#amended-filter').checked = false;
  renderList({ preserveSelection: false });
}

function bindEvents() {
  document.querySelector('#decision-list').addEventListener('click', event => {
    const button = event.target.closest('[data-item]');
    if (!button) return;
    state.selectedId = button.dataset.item;
    document.querySelectorAll('#decision-list [data-item]').forEach(card=>{const selected=card.dataset.item===state.selectedId;card.classList.toggle('is-selected',selected);card.setAttribute('aria-pressed',String(selected));});
    renderDetail();document.querySelector('#decision-detail').scrollTop=0;
    if (matchMedia('(max-width: 860px)').matches) document.querySelector('#decision-detail').scrollIntoView({ behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth', block: 'start' });
    revealDetail(document.querySelector('#decision-detail'));
  });
  document.querySelector('#decision-search').addEventListener('input', event => { state.query = event.target.value.trim(); renderList({ preserveSelection: false }); });
  document.querySelector('#meeting-filter').addEventListener('change', event => { state.meeting = event.target.value; renderList({ preserveSelection: false }); });
  document.querySelector('#outcome-filter').addEventListener('change', event => { state.outcome = event.target.value; renderList({ preserveSelection: false }); });
  document.querySelector('#vote-type-filter').addEventListener('change', event => { state.voteType = event.target.value; renderList({ preserveSelection: false }); });
  document.querySelector('#decision-david').addEventListener('change',event=>{state.davidOnly=event.target.checked;renderList({preserveSelection:false});});
  document.querySelector('#split-filter').addEventListener('change', event => { state.splitOnly = event.target.checked; renderList({ preserveSelection: false }); });
  document.querySelector('#amended-filter').addEventListener('change', event => { state.amendedOnly = event.target.checked; renderList({ preserveSelection: false }); });
  document.querySelector('#reset-filters').addEventListener('click', resetFilters);

}

async function initialize() {
  try {
    const [data, commissioners] = await Promise.all([loadJson(DATA_URLS.actions), loadJson(DATA_URLS.commissioners)]);
    state.data = data;
    state.people = new Map(commissioners.items.map(person => [person.slug, person]));
    const params=new URLSearchParams(location.search);
    state.selectedId=params.get('item');
    state.query=params.get('q')||'';
    state.meeting=params.get('meeting')||'all';
    state.outcome=params.get('outcome')||'Passed';
    state.voteType=params.get('vote')||'all';
    state.amendedOnly=params.get('amended')==='1';
    state.davidOnly=params.get('david')==='1';
    state.splitOnly=params.get('split')==='1';
    const selected=data.items.find(item=>item.id===state.selectedId);
    if(selected&&!params.has('outcome'))state.outcome=selected.outcome;
    renderCoverage();
    setupFilters();
    document.querySelector('#decision-search').value=state.query;
    document.querySelector('#meeting-filter').value=state.meeting;
    document.querySelector('#outcome-filter').value=state.outcome;
    document.querySelector('#vote-type-filter').value=state.voteType;
    document.querySelector('#amended-filter').checked=state.amendedOnly;
    document.querySelector('#decision-david').checked=state.davidOnly;
    document.querySelector('#split-filter').checked=state.splitOnly;
    renderList();
    bindEvents();
  } catch (error) {
    console.error('Could not load commission decisions', error);
    document.querySelector('#decision-detail').innerHTML = '<div class="empty-detail"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><h2>Decision history temporarily unavailable</h2><p>Please use the official PrimeGov archive above while this page refreshes.</p></div>';
  }
}

initialize().finally(()=>document.dispatchEvent(new Event('page:ready')));

// The detail pane fades in as one unit (never per paragraph). On phones, where the list and
// detail stack, keyboard and screen-reader focus moves to the new heading.
function revealDetail(pane) {
  const inner = pane.querySelector('.detail-inner');
  if (inner && inner.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    inner.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.22,1,.36,1)' });
  }
  if (matchMedia('(max-width: 860px)').matches) {
    const heading = pane.querySelector('h2');
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }
}

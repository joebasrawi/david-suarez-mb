const DATA_URLS = {
  agenda: '../data/city-agenda.json',
  commissioners: '../data/commissioners.json'
};

const state = {
  agenda: null,
  people: new Map(),
  activeSection: 'all',
  selectedItem: null,
  query: '',
  department: 'all',
  neighborhood: 'all',
  hearing: 'all',
  status: 'all',
  davidOnly: false
};

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function displayDate(value) {
  if (!value) return 'Date not listed';
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function statusLabel(item) {
  if (/withdrawn/i.test(item.status)) return 'Withdrawal noted';
  if (/defer|continued/i.test(item.status)) return 'Deferral history noted';
  if (/first reading/i.test(item.status)) return 'First reading noted';
  if (/second reading/i.test(item.status)) return 'Second reading noted';
  if (/addendum/i.test(item.status)) return 'Addendum noted';
  return 'On agenda';
}
const plainOf = value => globalThis.plainItem ? globalThis.plainItem(value, 120) : { kind: '', headline: value };
const sectionId = label => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const todayMiami = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
function shortDate(value) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}

function optionLabel(value) {
  return value || 'Not specified';
}

async function loadJson(url) {
  const response = await fetch(`${url}?v=20260904`, { cache: 'no-store',signal:AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

function uniqueValues(items, getter) {
  return [...new Set(items.flatMap(getter).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function populateSelect(id, values) {
  const select = document.querySelector(id);
  const first = select.options[0];
  select.replaceChildren(first, ...values.map(value => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    return option;
  }));
}

function setupFilters() {
  const items = state.agenda.items;
  populateSelect('#department-filter', uniqueValues(items, item => item.departments));
  populateSelect('#neighborhood-filter', uniqueValues(items, item => [item.neighborhood]));
  populateSelect('#hearing-filter', uniqueValues(items, item => [item.hearingTime]));
  populateSelect('#status-filter', uniqueValues(items, item => [statusLabel(item)]));
}

function renderMeeting() {
  const meeting = state.agenda.nextMeeting, items = state.agenda.items;
  const today = todayMiami();
  // The source keeps the last agenda until the next one is posted.
  const current = meeting.date >= today;
  document.querySelector('#meeting-meta').textContent = current
    ? `${displayDate(meeting.date)} · ${meeting.itemCount} items for consideration`
    : `${displayDate(meeting.date)} · ${meeting.itemCount} items considered`;
  document.querySelector('#official-agenda-link').href = meeting.officialAgendaUrl;
  document.querySelector('#items-stat').textContent = items.length;
  document.querySelector('#david-stat').textContent = items.filter(item => item.davidInvolved).length;
  document.querySelector('#hearing-stat').textContent = items.filter(item => item.hearingTime).length;
  document.querySelector('#section-stat').textContent = state.agenda.sections.length;
  const status = document.querySelector('#agenda-status');
  if (!current) {
    const next = (state.calendar || []).filter(i => /^City Commission\*?\s*$/i.test(i.title || '') && (i.startLocal || '').slice(0, 10) >= today)
      .sort((a, b) => a.startLocal.localeCompare(b.startLocal))[0];
    const nextDate = next?.startLocal.slice(0, 10);
    const lead = nextDate === today ? 'The commission meets today.' : nextDate ? `Next meeting: ${displayDate(nextDate)}.` : 'The next agenda has not been posted yet.';
    status.innerHTML = `<strong>${escapeHtml(lead)}</strong> <span>${nextDate ? 'Its agenda isn’t in this reader yet, so you’re seeing the last meeting.' : 'You’re seeing the last meeting.'}</span>${next?.url ? ` <a href="${escapeHtml(next.url)}" target="_blank" rel="noreferrer">Meeting notice ↗</a>` : ''}${nextDate === today ? ' <a href="https://www.miamibeachfl.gov/MBTV/" target="_blank" rel="noreferrer">Watch live ↗</a>' : ''}`;
    status.hidden = false;
  }
}

function renderTabs() {
  const tabs = [{ id: 'all', label: 'All items', count: state.agenda.items.length }, ...state.agenda.sections];
  document.querySelector('#section-tabs').innerHTML = `<div class="ag-chips" role="group" aria-label="Agenda sections">${tabs.map(tab => `<button type="button" class="ag-chip" data-section="${escapeHtml(tab.id)}" aria-pressed="${state.activeSection === tab.id}">${escapeHtml(tab.label)} <span>${tab.count}</span></button>`).join('')}</div>`;
}

function filteredItems() {
  const query = state.query.toLowerCase();
  return state.agenda.items.filter(item => {
    const haystack = [item.itemNumber, item.title, item.officialTitle, item.section, item.neighborhood, item.status, ...item.departments, ...item.sponsors].join(' ').toLowerCase();
    return (state.activeSection === 'all' || sectionId(item.section) === state.activeSection)
      && (!query || haystack.includes(query))
      && (state.department === 'all' || item.departments.includes(state.department))
      && (state.neighborhood === 'all' || item.neighborhood === state.neighborhood)
      && (state.hearing === 'all' || item.hearingTime === state.hearing)
      && (state.status === 'all' || statusLabel(item) === state.status)
      && (!state.davidOnly || item.davidInvolved);
  });
}

function listMeta(item) {
  const plain = plainOf(item.officialTitle || item.title);
  const department = item.departments[0] || item.type;
  return `${plain.kind && plain.kind !== 'Item' ? `<span class="dv-kind">${escapeHtml(plain.kind)}</span>` : ''}<span class="dv-tag">${escapeHtml(department)}</span>${item.hearingTime ? `<span class="dv-tag">${escapeHtml(item.hearingTime)}</span>` : ''}${item.davidInvolved ? '<span class="david-mark"><i class="fa-solid fa-star" aria-hidden="true"></i> David</span>' : ''}`;
}

function rowHtml(item) {
  return `<button type="button" class="agenda-card dv-row ${state.selectedItem === item.id ? 'is-selected' : ''}" data-item="${escapeHtml(item.id)}" aria-pressed="${state.selectedItem === item.id}">
    <span class="agenda-number">${escapeHtml(item.itemNumber)}</span>
    <span class="agenda-card-copy"><h3>${escapeHtml(item.title)}</h3><span class="dv-meta">${listMeta(item)}</span></span>
  </button>`;
}

function renderList({ preserveSelection = true } = {}) {
  const items = filteredItems();
  document.querySelector('#result-count').textContent = `${items.length} of ${state.agenda.items.length} agenda items shown`;
  document.querySelector('#list-count').textContent = items.length;
  const list = document.querySelector('#item-list');
  if(!preserveSelection)list.scrollTop=0;
  if (!items.length) {
    list.innerHTML = '<div class="empty-list"><strong>No items match these filters.</strong><br>Try clearing one or more filters.</div>';
    state.selectedItem = null;
    renderDetail();
    return;
  }
  if (!preserveSelection || !items.some(item => item.id === state.selectedItem)) state.selectedItem = items[0].id;
  const groups = [];
  for (const item of items) { const last = groups.at(-1); if (last && last.section === item.section) last.items.push(item); else groups.push({ section: item.section, items: [item] }); }
  list.innerHTML = groups.map(group => `<div class="dv-group" role="presentation"><span>${escapeHtml(group.section)}</span><span>${group.items.length}</span></div>${group.items.map(rowHtml).join('')}`).join('');
  renderDetail();
}

function sponsorCards(item) {
  const people = item.officialSponsors.map(slug => state.people.get(slug)).filter(Boolean);
  if (!people.length) return '<p class="department-sponsors">No elected official is listed as a sponsor on the source page.</p>';
  return `<ul class="dv-roll">${people.map(person => `<li class="${person.slug === 'david-suarez' ? 'is-david' : ''}">
      <img src="${escapeHtml(person.portrait)}" alt="" loading="lazy">
      <span class="dv-who"><strong>${escapeHtml(person.name)}</strong><span>${escapeHtml(person.title)}${person.group && person.group !== person.title ? ' · ' + escapeHtml(person.group) : ''}</span></span>
      <a class="dv-chip ag-profile" href="${escapeHtml(person.profileUrl)}" target="_blank" rel="noreferrer" aria-label="${escapeHtml(person.name)} official profile">Profile ↗</a>
    </li>`).join('')}</ul>`;
}

function renderDetail() {
  const detail = document.querySelector('#item-detail');
  const item = state.agenda.items.find(candidate => candidate.id === state.selectedItem);
  if (!item) {
    detail.innerHTML = '<div class="empty-detail"><i class="fa-regular fa-file-lines" aria-hidden="true"></i><h2>Select an agenda item</h2><p>Choose an item from the list to see its resident-friendly overview and official sponsors.</p></div>';
    return;
  }
  const departments = item.departments.length ? item.departments.join(', ') : 'No department listed';
  const electedLabel = item.officialSponsors.length === 1 ? 'Sponsor' : 'Sponsors';
  const plain = plainOf(item.officialTitle || item.title);
  const upcoming = item.meetingDate >= todayMiami();
  detail.innerHTML = `<div class="detail-inner dv-detail">
    <div class="dv-detail-top"><span class="dv-num">${escapeHtml(item.itemNumber)}</span>${plain.kind && plain.kind !== 'Item' ? `<span class="dv-kind">${escapeHtml(plain.kind)}</span>` : ''}<span>${escapeHtml(item.section)}</span><span class="outcome-badge ag-badge">${upcoming ? 'On the agenda' : `Heard ${escapeHtml(shortDate(item.meetingDate))}`}</span></div>
    <h2>${escapeHtml(item.title)}</h2>
    ${item.officialTitle && item.officialTitle.toLowerCase() !== item.title.toLowerCase() ? `<details class="official-title"><summary>Read the official title</summary><p>${escapeHtml(item.officialTitle)}</p></details>` : ''}
    <p class="ag-note">${upcoming ? 'Scheduled for the commission to consider. Nothing has been decided yet.' : 'This item was on the agenda. Outcomes appear on Decisions & votes once the minutes are approved.'}</p>
    <div class="ag-facts">
      <div><span>Department</span><strong>${escapeHtml(departments)}</strong></div>
      <div><span>Neighborhood</span><strong>${escapeHtml(optionLabel(item.neighborhood))}</strong></div>
      <div><span>Hearing time</span><strong>${escapeHtml(optionLabel(item.hearingTime))}</strong></div>
    </div>
    <section class="dv-block" aria-labelledby="sponsors-label"><h3 id="sponsors-label">${electedLabel}</h3>${sponsorCards(item)}</section>
    <div class="dv-actions">
      <a class="dv-primary" href="${escapeHtml(state.agenda.nextMeeting.officialAgendaUrl)}" target="_blank" rel="noreferrer">Official agenda <span aria-hidden="true">↗</span></a>
      ${upcoming ? '<a href="../meetings/">How to speak or attend</a>' : `<a href="../commission-actions/?q=${encodeURIComponent(item.title)}&outcome=all">See the decision</a>`}
      <button type="button" data-copy-link>Copy link</button>
      <button type="button" class="back-to-list" data-back-to-list>Back to list</button>
    </div>
    <details class="dv-more"><summary>Source details</summary><div class="details-body"><p>${escapeHtml(item.status)}. Short titles and sponsors come from the third-party agenda navigator. PrimeGov is the legal source for final language, attachments and meeting updates.</p><a href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">Open this item in the agenda navigator ↗</a></div></details>
  </div>`;
  const params = new URLSearchParams(location.search);
  params.set('item', item.id);
  for (const [key,value] of Object.entries({q:state.query,department:state.department,neighborhood:state.neighborhood,hearing:state.hearing,status:state.status,section:state.activeSection,david:state.davidOnly?'1':''})) { if(value && value!=='all') params.set(key,value); else params.delete(key); }
  history.replaceState(null, '', `${location.pathname}?${params.toString()}${location.hash}`);
}

function resetFilters() {
  state.query = '';
  state.department = 'all';
  state.neighborhood = 'all';
  state.hearing = 'all';
  state.status = 'all';
  state.davidOnly = false;
  state.activeSection = 'all';
  document.querySelector('#agenda-search').value = '';
  document.querySelector('#department-filter').value = 'all';
  document.querySelector('#neighborhood-filter').value = 'all';
  document.querySelector('#hearing-filter').value = 'all';
  document.querySelector('#status-filter').value = 'all';
  document.querySelector('#david-filter').checked = false;
  renderTabs();
  renderList({ preserveSelection: false });
}

function bindEvents() {
  document.querySelector('#section-tabs').addEventListener('click', event => {
    const chip = event.target.closest('[data-section]');
    if (!chip) return;
    state.activeSection = chip.dataset.section;
    renderTabs();
    renderList({ preserveSelection: false });
  });
  document.querySelector('#item-list').addEventListener('click', event => {
    const button = event.target.closest('[data-item]');
    if (!button) return;
    state.selectedItem = button.dataset.item;
    document.querySelectorAll('#item-list [data-item]').forEach(card => { const selected=card.dataset.item===state.selectedItem;card.classList.toggle('is-selected',selected);card.setAttribute('aria-pressed',String(selected)); });
    renderDetail();
    document.querySelector('#item-detail').scrollTop=0;
    if (matchMedia('(max-width: 860px)').matches) document.querySelector('#item-detail').scrollIntoView({ behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth', block: 'start' });
    revealDetail(document.querySelector('#item-detail'));
  });
  document.querySelector('#agenda-search').addEventListener('input', event => { state.query = event.target.value.trim(); renderList({ preserveSelection: false }); });
  [['#department-filter', 'department'], ['#neighborhood-filter', 'neighborhood'], ['#hearing-filter', 'hearing'], ['#status-filter', 'status']].forEach(([selector, key]) => {
    document.querySelector(selector).addEventListener('change', event => { state[key] = event.target.value; renderList({ preserveSelection: false }); });
  });
  document.querySelector('#david-filter').addEventListener('change', event => { state.davidOnly = event.target.checked; renderList({ preserveSelection: false }); });
  document.querySelector('#reset-filters').addEventListener('click', resetFilters);

}

async function initialize() {
  try {
    const [agenda, commissioners, calendar] = await Promise.all([loadJson(DATA_URLS.agenda), loadJson(DATA_URLS.commissioners), loadJson('../data/city-calendar.json').catch(() => null)]);
    state.calendar = calendar?.items || [];
    state.agenda = agenda;
    state.people = new Map(commissioners.items.map(person => [person.slug, person]));
    const params = new URLSearchParams(location.search);
    state.selectedItem = state.agenda.items.find(item=>item.id===params.get('item') || item.itemNumber===params.get('item'))?.id;
    state.query=params.get('q')||'';
    state.davidOnly=params.get('david')==='1';
    for(const key of ['department','neighborhood','hearing','status'])state[key]=params.get(key)||'all';
    state.activeSection=params.get('section')||'all';
    renderMeeting();
    setupFilters();
    document.querySelector("#agenda-search").value=state.query;
    document.querySelector("#david-filter").checked=state.davidOnly;
    for(const key of ["department","neighborhood","hearing","status"])document.querySelector("#"+key+"-filter").value=state[key];
    renderTabs();
    renderList();
    bindEvents();
  } catch (error) {
    console.error('Could not load agenda reader', error);
    document.querySelector('#item-detail').innerHTML = '<div class="empty-detail"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><h2>Agenda temporarily unavailable</h2><p>Please use the official PrimeGov link above while this page refreshes.</p></div>';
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

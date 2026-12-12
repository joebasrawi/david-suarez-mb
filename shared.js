import {plainItem, sentenceCase} from './plain-title.js?v=457afe3eb6';
export {plainItem, sentenceCase};
export const ROOT = new URL('./', import.meta.url);
export const href = path => new URL(path, ROOT).href;
export const escape = (value = '') => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]));
export const date = (value, short = false) => value ? new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString('en-US', {month: short ? 'short' : 'long', day:'numeric', year:'numeric', timeZone:'America/New_York'}) : 'Not published';
export async function json(file) {
  const response = await fetch(href(`data/${file}.json`), {cache:'no-cache',signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw new Error(`${file} unavailable`);
  return response.json();
}
export function words(value) { return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]+/g) || []; }
export function matches(query, text) { const target = words(text).join(' '); return words(query).every(word => target.includes(word)); }
export function recordTitle(value = '', limit = 160) {
  let clean = value.replace(/^(?:A RESOLUTION|AN ORDINANCE) OF THE MAYOR AND CITY COMMISSION OF THE CITY OF MIAMI BEACH,? FLORIDA,?\s*/i,'').replace(/\s+/g,' ').trim();
  if(clean===clean.toUpperCase()) clean=clean.toLowerCase().replace(/^./,c=>c.toUpperCase()).replace(/\b(miami beach|miami-dade|north beach|south beach|middle beach|florida|collins avenue|ocean drive|alton road|lincoln road|west avenue)\b/g,phrase=>phrase.replace(/\b\w/g,c=>c.toUpperCase())).replace(/\b(rfp|rfq|itb|fdot|ada|fy|lpr|far|ldr|rda|nbcra)\b/g,word=>word.toUpperCase());
  return clean.length > limit ? clean.slice(0,limit).replace(/\s+\S*$/,'') + '…' : clean;
}
export const sourceLink = (url, label = 'Official source') => `<a href="${escape(url)}" target="_blank" rel="noreferrer">${escape(label)} <span aria-hidden="true">↗</span></a>`;
export function newsExcerpt(value='') { return value.replace(/^for immediate release[\s\S]*?[–—]\s*/i,'').replace(/\s*\[(?:&hellip;|…)\]\s*$/,'…').replaceAll('&hellip;','…').replaceAll('&nbsp;',' ').trim(); }
export function thumbnailFallback(scope = document) {
  scope.querySelectorAll('img[data-video]').forEach(img => {
    const fallback = () => { if (!img.src.includes('/hqdefault.')) img.src = `https://i.ytimg.com/vi/${img.dataset.video}/hqdefault.jpg`; };
    img.addEventListener('error', fallback, {once:true});
    img.addEventListener('load', () => { if (img.naturalWidth < 200) fallback(); });
    if (img.complete && img.naturalWidth < 200) fallback();
  });
}
const menu = document.querySelector('[data-menu]');
const nav = document.querySelector('#hub-nav');
menu?.addEventListener('click', () => {
  const open = menu.getAttribute('aria-expanded') !== 'true';
  menu.setAttribute('aria-expanded',String(open)); nav.classList.toggle('is-open',open);
});
document.addEventListener('keydown', event => {
  if(event.key!=='Escape')return;
  const openGroup=document.querySelector('.nav-group[open],.filter-disclosure[open]');
  if(openGroup){openGroup.open=false;openGroup.querySelector('summary').focus();return;}
  if (menu?.getAttribute('aria-expanded') === 'true') {
    menu.setAttribute('aria-expanded','false'); nav.classList.remove('is-open'); menu.focus();
  }
});
document.addEventListener('click', async event => {
  if(event.target.closest('[data-back-to-list]')){
    const selected=document.querySelector('.item-browser [aria-pressed="true"]')||document.querySelector('.item-browser button');
    selected?.focus({preventScroll:true}); document.querySelector('.item-browser')?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }
  const copy = event.target.closest('[data-copy-link]');
  if (copy) {
    try { await navigator.clipboard.writeText(location.href); copy.textContent = 'Link copied'; }
    catch { copy.textContent = 'Copy the address from your browser'; }
  }
});
thumbnailFallback();

 // Secondary navigation is deliberate: click/tap to open, Escape or outside click to close.
 document.addEventListener('click', event => {
   document.querySelectorAll('.nav-group[open],.filter-disclosure[open]').forEach(group => {
     if(!group.contains(event.target)) group.open=false;
   });
 });

 // Keep hidden filters understandable, including filters restored from a shared URL.
 function updateFilterCounts(){
   document.querySelectorAll('.filter-disclosure').forEach(panel=>{
     const count=[...panel.querySelectorAll('select')].filter(select=>select.value && select.value!=='all').length;
     const label=panel.querySelector('.filter-count'),text=count?'('+count+' active)':'';
     if(label.textContent!==text)label.textContent=text;
   });
 }
 document.addEventListener('change',updateFilterCounts);
 document.querySelector('#reset-filters')?.addEventListener('click',()=>queueMicrotask(updateFilterCounts));
 new MutationObserver(updateFilterCounts).observe(document.querySelector('main')||document.body,{childList:true,subtree:true});
 updateFilterCounts();
// The agenda source keeps showing the last meeting until the next agenda is posted,
// so compare its date with today (Miami time) before calling it "next".
export const todayInMiami = () => new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York'}).format(new Date());
export function commissionStatus(agenda, calendarItems = []) {
  const today = todayInMiami(), meeting = agenda?.nextMeeting;
  if (meeting?.date && meeting.date >= today) return {posted:true, date:meeting.date, meeting};
  const next = calendarItems.filter(i => /^City Commission\*?\s*$/i.test(i.title || '') && (i.startLocal || '').slice(0,10) >= today)
    .sort((a,b) => a.startLocal.localeCompare(b.startLocal))[0];
  return {posted:false, date:next ? next.startLocal.slice(0,10) : '', url:next?.url || '', location:next?.location || '', meeting};
}

globalThis.plainItem = plainItem;

// Remember the resident's neighborhood across pages. Any neighborhood picker on the site
// restores the last choice once its options load, unless the URL already picked one.
const AREA_KEY = 'mb-neighborhood';
const areaPickers = ['#home-neighborhood', '#project-neighborhood', '#neighborhood-filter'];
function rememberArea(select) {
  if (!select || select.dataset.remember) return;
  select.dataset.remember = '1';
  let saved = ''; try { saved = localStorage.getItem(AREA_KEY) || ''; } catch {}
  const fromUrl = new URLSearchParams(location.search).has('area');
  const apply = () => {
    if (!saved || fromUrl || select.value === saved || select.dataset.restored) return false;
    if (![...select.options].some(o => (o.value || o.text) === saved)) return false;
    select.value = saved; select.dataset.restored = '1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  if (!apply()) { const obs = new MutationObserver(() => { if (apply()) obs.disconnect(); }); obs.observe(select, { childList: true }); setTimeout(() => obs.disconnect(), 15000); }
  select.addEventListener('change', () => { try { const v = select.value; if (!v || v === 'all') localStorage.removeItem(AREA_KEY); else localStorage.setItem(AREA_KEY, v); } catch {} });
}
areaPickers.forEach(sel => rememberArea(document.querySelector(sel)));

// Site-wide search: a button in the header (and ⌘K / Ctrl+K or "/") opens one box that finds
// pages, services, officials, agenda items, votes, projects, events, videos and news.
const SEARCH_KINDS = ['Page', 'Service', 'Official', 'Agenda', 'Vote', 'Project', 'Event', 'Email', 'Video', 'News'];
let searchIndex = null, searchDialog = null;
const fold = text => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
async function loadSearch() {
  if (!searchIndex) searchIndex = fetch(new URL('data/search-index.json', ROOT)).then(r => r.json()).then(d => d.items.map(i => ({...i, _t: fold(i.t), _a: fold([i.s, i.w, i.k].join(' '))}))).catch(error => { searchIndex = null; throw error; });
  return searchIndex;
}
function rankSearch(items, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored = [];
  for (const i of items) {
    let score = 0, hits = 0;
    for (const w of words) {
      const inTitle = i._t.indexOf(w);
      if (inTitle >= 0) { score += (inTitle === 0 || i._t[inTitle - 1] === ' ' ? 6 : 3); hits++; }
      else if (i._a.includes(w)) { score += 1; hits++; }
    }
    // Every word should match; with three or more words, allow one miss but rank it lower.
    if (hits < words.length - (words.length >= 3 ? 1 : 0) || !hits) continue;
    score += hits === words.length ? 8 : 0;
    if (i.k === 'Page' || i.k === 'Service' || i.k === 'Official') score += 4;
    if (i.d) score += Math.max(0, 2 - (Date.now() - Date.parse(i.d)) / 864e5 / 120);
    scored.push([score, i]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 40).map(x => x[1]);
}
export const SEARCH_GROUPS = SEARCH_KINDS;
export async function searchSite(query) { return rankSearch(await loadSearch(), query); }
function openSearch() {
  if (!searchDialog) {
    searchDialog = document.createElement('dialog');
    searchDialog.className = 'site-search';
    searchDialog.setAttribute('aria-label', 'Search the site');
    searchDialog.innerHTML = `<form method="dialog" class="site-search-box" role="search"><span class="site-search-icon" aria-hidden="true"></span><input type="search" placeholder="Search votes, agenda items, projects, services…" aria-label="Search the site" autocomplete="off" spellcheck="false" aria-controls="site-search-results" aria-autocomplete="list"><kbd>Esc</kbd></form><div class="site-search-hints" data-hints>Try <button type="button">parking</button><button type="button">flooding</button><button type="button">North Beach</button><button type="button">short-term rentals</button><button type="button">trash</button></div><ol id="site-search-results" class="site-search-results" role="listbox"></ol><p class="site-search-foot" aria-live="polite"></p>`;
    document.body.append(searchDialog);
    const input = searchDialog.querySelector('input'), list = searchDialog.querySelector('ol'), foot = searchDialog.querySelector('.site-search-foot'), hints = searchDialog.querySelector('[data-hints]');
    let active = -1, results = [];
    const mark = (text, q) => { let out = escape(text); for (const w of fold(q).split(/\s+/).filter(x => x.length > 1)) out = out.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); return out; };
    const setActive = n => { active = n; [...list.children].forEach((li, i) => { li.classList.toggle('is-active', i === n); li.setAttribute('aria-selected', i === n); }); list.children[n]?.scrollIntoView({block: 'nearest'}); };
    const render = async () => {
      const q = input.value.trim(); hints.hidden = !!q;
      if (!q) { list.innerHTML = ''; foot.textContent = ''; return; }
      const items = await loadSearch(); results = rankSearch(items, q);
      const groups = SEARCH_KINDS.map(k => [k, results.filter(r => r.k === k)]).filter(([, r]) => r.length);
      results = groups.flatMap(([, r]) => r.slice(0, 6));
      let n = 0;
      list.innerHTML = groups.map(([k, r]) => `<li class="site-search-group" role="presentation">${escape(k === 'Vote' ? 'Votes' : k === 'News' ? 'News' : k + 's')}</li>` + r.slice(0, 6).map(i => `<li role="option" id="ssr-${n}" data-n="${n++}"><a href="${escape(/^https?:/.test(i.u) ? i.u : new URL(i.u, ROOT).href)}"${/^https?:/.test(i.u) && !i.u.includes(location.host) ? ' target="_blank" rel="noreferrer"' : ''}><strong>${mark(i.t, q)}</strong><span>${escape([i.s, i.d && date(i.d, true)].filter(Boolean).join(' · '))}</span></a></li>`).join('')).join('');
      foot.textContent = results.length ? `${results.length} results · ↑↓ to move, Enter to open` : `No results for “${q}”. Try a street, neighborhood or topic.`;
      setActive(results.length ? 0 : -1);
    };
    let timer; input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 90); });
    hints.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { input.value = b.textContent; render(); input.focus(); } });
    input.addEventListener('keydown', e => {
      const opts = [...list.querySelectorAll('[role=option]')];
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(opts.length - 1, active + 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)); }
      else if (e.key === 'Enter') { e.preventDefault(); opts[active]?.querySelector('a')?.click(); }
    });
    list.addEventListener('mousemove', e => { const li = e.target.closest('[role=option]'); if (li) setActive([...list.querySelectorAll('[role=option]')].indexOf(li)); });
    searchDialog.addEventListener('click', e => { if (e.target === searchDialog) searchDialog.close(); });
    list.addEventListener('click', e => { if (e.target.closest('a')) searchDialog.close(); });
  }
  loadSearch();
  searchDialog.showModal();
  const input = searchDialog.querySelector('input'); input.select(); input.focus();
}
(function mountSearch() {
  const top = document.querySelector('.hub-top'); if (!top || top.querySelector('.search-toggle')) return;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'search-toggle'; button.setAttribute('aria-label', 'Search the site');
  button.innerHTML = `<svg class="search-glyph" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span class="search-label">Search</span><kbd aria-hidden="true">${mac ? '⌘' : 'Ctrl'} K</kbd>`;
  (top.querySelector('.language-toggle') || top.querySelector('.hub-menu'))?.before(button);
  button.addEventListener('click', openSearch);
  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); searchDialog?.open ? searchDialog.close() : openSearch(); }
  });
})();

// If the full menu doesn't fit on one line (narrow laptops, longer Spanish labels), switch the
// header to the compact Menu button instead of letting items spill out of the bar.
(function fitHeader() {
  const top = document.querySelector('.hub-top'), root = document.documentElement;
  if (!top) return;
  const fit = () => {
    root.classList.remove('nav-compact');
    if (innerWidth <= 900) return;
    const items = [...top.children].filter(el => getComputedStyle(el).display !== 'none');
    const right = Math.max(...items.map(el => el.getBoundingClientRect().right));
    if (right > top.getBoundingClientRect().right - 8) root.classList.add('nav-compact');
  };
  fit();
  addEventListener('resize', () => requestAnimationFrame(fit));
  document.fonts?.ready.then(fit);
  new MutationObserver(() => requestAnimationFrame(fit)).observe(root, { attributes: true, attributeFilter: ['lang'] });
})();

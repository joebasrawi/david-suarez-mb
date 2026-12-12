// Email archive: search and year filter on the list. language.js translates the text set here.
const list = document.querySelector('#mail-list');
const fold = text => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'");

if (list) {
  const input = document.querySelector('#mail-search'), count = document.querySelector('#mail-count'), none = document.querySelector('#mail-none');
  const years = [...document.querySelectorAll('.mail-years button')], rows = [...list.querySelectorAll('.mail-row')];
  let year = '', texts = null, turn = 0;
  const load = () => texts ||= fetch(new URL('data/emails-search.json', import.meta.url)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(all => new Map(Object.entries(all).map(([slug, editions]) => [slug, editions.map(text => ({text, plain: fold(text)}))]))).catch(error => { texts = null; throw error; });

  // The sentence around the first match, with the match marked.
  function quote({text, plain}, words) {
    const at = plain.length === text.length ? plain.indexOf(words[0]) : -1;
    if (at < 0) return null;
    const from = at < 60 ? 0 : text.indexOf(' ', at - 60) + 1, to = Math.min(text.length, at + 130), p = document.createElement('span');
    p.className = 'mail-quote'; p.translate = false;
    p.append(from ? '…' : '', text.slice(from, at), Object.assign(document.createElement('mark'), {textContent: text.slice(at, at + words[0].length)}), text.slice(at + words[0].length, to).replace(/\s\S*$/, ''), to < text.length ? '…' : '');
    return p;
  }

  async function show() {
    const now = ++turn, query = fold(input.value.trim()), words = query.length > 1 ? [...new Set([query, ...query.split(/\s+/)])] : [];
    let all = null;
    if (words.length) {
      try { all = await load(); } catch { if (now === turn) count.textContent = 'Search didn’t load. Check your connection and try again.'; return; }
      if (now !== turn) return;
    }
    const filtered = Boolean(year || words.length);
    let shown = 0;
    for (const row of rows) {
      // English, then Spanish if there is one; the reader's language goes first.
      const editions = [...all?.get(row.dataset.slug) || []], some = e => words.length > 2 && words.slice(1).every(w => e.plain.includes(w));
      if (document.documentElement.lang === 'es') editions.reverse();
      const entry = editions.find(e => e.plain.includes(query)) || editions.find(some), exact = entry?.plain.includes(query);
      const hit = (!year || row.dataset.year === year) && (!all || Boolean(entry));
      // The newest email is already on top of the page until someone filters.
      row.hidden = !hit || (!filtered && row === rows[0]); shown += hit;
      row.querySelector('.mail-quote')?.remove();
      const found = hit && entry ? quote(entry, exact ? [query] : words.slice(1)) : null;
      row.classList.toggle('has-quote', Boolean(found));
      if (found) row.querySelector('.mail-copy').append(found);
    }
    for (const section of list.children) section.hidden = ![...section.querySelectorAll('.mail-row')].some(r => !r.hidden);
    document.querySelector('.mail-latest').hidden = filtered;
    count.textContent = shown === 1 ? '1 email' : `${shown} emails`;
    none.hidden = shown > 0;
    const url = new URL(location.href);
    for (const [k, v] of [['q', input.value.trim()], ['year', year]]) v ? url.searchParams.set(k, v) : url.searchParams.delete(k);
    history.replaceState(null, '', url);
  }
  let timer;
  input.addEventListener('focus', () => load().catch(() => {}), {once: true});
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(show, 140); });
  const pick = value => { year = value; years.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.year === year))); };
  years.forEach(b => b.addEventListener('click', () => { pick(b.dataset.year); show(); }));
  const start = new URLSearchParams(location.search);
  if (years.some(b => b.dataset.year && b.dataset.year === start.get('year'))) pick(start.get('year'));
  input.value = start.get('q') || '';
  if (input.value || year) show();
}

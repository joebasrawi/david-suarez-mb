// Events list: upcoming first, grouped by when they happen, with filters that crossfade.
// The page is built from a snapshot, so past rows are hidden here against the visitor's clock.
(() => {
  const list = document.querySelector('.events-list');
  if (!list) return;
  const rows = [...list.querySelectorAll('.event-row')];
  const filters = [...document.querySelectorAll('[data-filter]')];
  const pastToggle = document.querySelector('[data-past-toggle]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lang = document.documentElement.lang === 'es' ? 'es-US' : 'en-US';
  const now = new Date();
  const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = startOfDay(now);
  const weekEnd = new Date(today); weekEnd.setDate(today.getDate() + 7);
  let filter = 'all';
  let showPast = false;

  const isPast = row => new Date(row.dataset.end) < now;
  const past = rows.filter(isPast);
  const pastLabel = () => (showPast ? 'Hide past events' : 'Show past events') + ' (' + past.length + ')';
  if (past.length && pastToggle) { pastToggle.hidden = false; pastToggle.textContent = pastLabel(); }

  function group(row) {
    const start = startOfDay(new Date(row.dataset.start));
    if (isPast(row)) return 'Past';
    if (start <= today) return 'Today';
    if (start < weekEnd) return 'This week';
    return new Date(row.dataset.start).toLocaleDateString(lang, { month: 'long', year: 'numeric' });
  }

  function render() {
    list.querySelectorAll('.event-group').forEach(h => h.remove());
    let last = null;
    let shown = 0;
    // Past events read newest-first when revealed; upcoming stay soonest-first.
    const ordered = showPast ? [...rows.filter(r => !isPast(r)), ...past.slice().reverse()] : rows;
    ordered.forEach(row => {
      const visible = (filter === 'all' || row.dataset.category === filter) && (showPast || !isPast(row));
      row.hidden = !visible;
      list.append(row);
      if (!visible) return;
      shown++;
      const label = group(row);
      if (label !== last) {
        const h = document.createElement('h2');
        h.className = 'event-group';
        h.textContent = label === 'Past' ? (lang === 'es-US' ? 'Eventos pasados' : 'Past events') : label;
        row.before(h);
        last = label;
      }
    });
    list.classList.toggle('is-empty', shown === 0);
  }

  function swap(update) {
    if (reduced.matches || !list.animate) { update(); render(); return; }
    // Crossfade the list as one unit; never stagger or slide individual rows.
    const out = list.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-out', fill: 'forwards' });
    out.finished.then(() => {
      update(); render();
      out.cancel();
      list.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.22,1,.36,1)' });
    });
  }

  filters.forEach(button => button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    filters.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    swap(() => { filter = button.dataset.filter; });
  }));
  pastToggle?.addEventListener('click', () => {
    swap(() => {
      showPast = !showPast;
      pastToggle.setAttribute('aria-pressed', String(showPast));
      pastToggle.textContent = pastLabel();
    });
  });
  render();
})();

// The opening picture on /my-block/: every Miami Beach address as a dot, colored by the height of its street.
const M_LNG = 100230, M_LAT = 110574, PLACES = [['North Beach', 25.8585, 1], ['Mid-Beach', 25.8185, 1], ['South Beach', 25.7835, 1], ['Venetian Islands', 25.7985, 0, -80.162], ['Normandy Isles', 25.8525, -1], ['Fisher Island', 25.7612, -1]];
const RAMP = {dark: [[1, 240, 112, 78], [2.5, 246, 178, 92], [4, 150, 214, 190], [6, 226, 250, 240]], light: [[1, 196, 62, 32], [2.5, 203, 128, 30], [4, 43, 132, 114], [6, 12, 66, 70]]};
export function heightColor(ft, theme = 'dark') {
  const stops = RAMP[theme], at = Math.max(stops[0][0], Math.min(stops.at(-1)[0], ft));
  const n = Math.max(1, stops.findIndex(s => s[0] >= at)), [a, b] = [stops[n - 1], stops[n]], t = (at - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map(i => Math.round(a[i] + (b[i] - a[i]) * t)).join()})`;
}
// onPick(street, row) runs when someone opens a dot. Returns {clear} to drop the highlighted dot.
export function cityPicture({book, canvas, tip, level, value, count, name, onPick}) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, ctx = canvas.getContext('2d');
  const dots = Object.entries(book.streets).flatMap(([street, rows]) => rows.map(row => ({street, row, ft: row[8], dark: row[8] == null ? '' : heightColor(row[8], 'dark'), light: row[8] == null ? '' : heightColor(row[8], 'light'), mx: (book.origin[0] + row[1] / 1e5) * M_LNG, my: (book.origin[1] + row[2] / 1e5) * M_LAT})));
  const known = dots.filter(d => d.ft != null), heights = known.map(d => d.ft).sort((a, b) => a - b);
  const span = k => dots.reduce(([lo, hi], d) => [Math.min(lo, d[k]), Math.max(hi, d[k])], [Infinity, -Infinity]), [x0, x1] = span('mx'), [y0, y1] = span('my');
  let w = 0, h = 0, shown = calm ? 1 : 0, picked = null, frame = 0, dot = 2;
  const theme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  const limit = () => (+level.value >= +level.max ? Infinity : +level.value);
  function size() {
    const box = canvas.parentElement.getBoundingClientRect(), ratio = Math.min(2, devicePixelRatio || 1);
    if (!box.width) return;
    w = box.width; h = box.height; canvas.width = w * ratio; canvas.height = h * ratio; ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const pad = 18, scale = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0)), left = Math.max(10, Math.min((w - (x1 - x0) * scale) / 2, w - (x1 - x0) * scale - 96)), top = (h - (y1 - y0) * scale) / 2;
    for (const d of dots) { d.x = left + (d.mx - x0) * scale; d.y = top + (y1 - d.my) * scale; }
    for (const p of PLACES) { p.y = top + (y1 - p[1] * M_LAT) * scale; if (p[3]) p.x = left + (p[3] * M_LNG - x0) * scale; }
    dot = Math.max(2, scale * 36); draw();
  }
  function draw() {
    if (!w || !canvas.offsetParent) return;
    const under = limit(), look = theme(), filtering = under !== Infinity, style = getComputedStyle(canvas), plain = style.color;
    ctx.clearRect(0, 0, w, h);
    // The picture fills in from south to north.
    const edge = h - h * shown;
    for (const pass of filtering ? [0, 1] : [1]) for (const d of dots) {
      if (d.y < edge) continue;
      const on = !filtering || (d.ft != null && d.ft < under);
      if (+on !== pass) continue;
      ctx.globalAlpha = on ? (d.ft == null ? .35 : .92) : .16;
      ctx.fillStyle = d.ft == null || !on ? plain : d[look];
      ctx.fillRect(d.x - dot / 2, d.y - dot / 2, dot, dot);
    }
    ctx.globalAlpha = .8 * shown; ctx.fillStyle = style.color; ctx.font = '500 13px Inter, sans-serif'; ctx.textBaseline = 'middle';
    for (const p of PLACES) {
      if (!p[2]) { ctx.textAlign = 'center'; ctx.fillText(p[0], Math.max(p.x, ctx.measureText(p[0]).width / 2 + 4), p.y); continue; }
      const near = dots.filter(d => Math.abs(d.y - p.y) < 14), side = p[2];
      if (!near.length) continue;
      const x = side > 0 ? Math.max(...near.map(d => d.x)) + 14 : Math.min(...near.map(d => d.x)) - 14, wide = ctx.measureText(p[0]).width;
      if (x + side * wide > w - 4 || x + side * wide < 4) continue;
      ctx.textAlign = side > 0 ? 'left' : 'right'; ctx.fillText(p[0], x, p.y);
    }
    ctx.globalAlpha = 1;
    if (picked) { ctx.strokeStyle = style.getPropertyValue('--text') || '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(picked.x, picked.y, 8, 0, 7); ctx.stroke(); }
  }
  const redraw = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
  function say() {
    const under = limit(), n = heights.filter(v => v < under).length, all = heights.length.toLocaleString('en-US');
    value.textContent = under === Infinity ? 'at any height' : `lower than ${under.toFixed(1)} ft`;
    count.textContent = under === Infinity ? `${all} addresses with a measured street height.` : `${n.toLocaleString('en-US')} of ${all} addresses sit on a street lower than ${under.toFixed(1)} ft.`;
  }
  function nearest(ev, reach) {
    const box = canvas.getBoundingClientRect(), x = ev.clientX - box.left, y = ev.clientY - box.top, under = limit();
    let best = null, gap = reach;
    for (const d of dots) { if (under !== Infinity && !(d.ft != null && d.ft < under)) continue; const g = Math.hypot(d.x - x, d.y - y); if (g < gap) { gap = g; best = d; } }
    return best;
  }
  function point(d, button) {
    if (picked === d && !tip.hidden && tip.classList.contains('is-touch') === !!button) return;
    picked = d; canvas.style.cursor = d ? 'pointer' : ''; tip.hidden = !d;
    if (d) {
      const title = document.createElement('strong'), info = document.createElement('span');
      title.translate = false; title.textContent = name(d.street, d.row); info.textContent = d.ft == null ? 'No height on file' : `${d.ft.toFixed(1)} ft`;
      tip.replaceChildren(title, info);
      if (button) { const open = document.createElement('button'); open.type = 'button'; open.className = 'hub-button'; open.textContent = 'Open this block'; open.addEventListener('click', () => onPick(d.street, d.row)); tip.append(open); }
      tip.classList.toggle('is-touch', !!button);
      const half = tip.offsetWidth / 2, above = d.y - tip.offsetHeight - 16;
      tip.style.left = Math.max(half + 6, Math.min(w - half - 6, d.x)) + 'px'; tip.style.top = (above > 4 ? above : d.y + 16) + 'px';
    }
    redraw();
  }
  let touch = false;
  canvas.addEventListener('pointerdown', ev => { touch = ev.pointerType !== 'mouse'; });
  canvas.addEventListener('pointermove', ev => { if (ev.pointerType === 'mouse') point(nearest(ev, 16), false); });
  canvas.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') point(null); });
  // A finger covers many dots, so a tap shows which address it found before opening it.
  canvas.addEventListener('click', ev => { // A click opens exactly the address shown beside the pointer, never a neighbor a fraction of a pixel away.
    const d = touch ? nearest(ev, 30) : picked || nearest(ev, 16); if (touch) point(d, true); else if (d) onPick(d.street, d.row); });
  level.addEventListener('input', () => { point(null); say(); redraw(); });
  document.addEventListener('theme:change', redraw);
  const watch = new ResizeObserver(() => { point(null); size(); }); watch.observe(canvas.parentElement);
  say(); size();
  if (!calm) { const from = performance.now(), grow = now => { shown = 1 - (1 - Math.min(1, (now - from) / 1300)) ** 3; draw(); if (shown < 1) requestAnimationFrame(grow); }; requestAnimationFrame(grow); }
  return {clear: () => point(null)};
}

import { locale } from '../language.js';

const app = document.querySelector('.app');
const listEl = document.getElementById('list');
const detail = document.querySelector('.detail');
const detailBody = detail.querySelector('.detail-body');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => matchMedia('(max-width: 52rem)').matches;
const METERS_PER_STORY = 3.4;
const COLORS = { approved: '#ff6a45', review: '#78d6c8', dev: '#edbd79', devReview: '#f3dcae', building: '#132f3a', buildingTop: '#1b3e4b' };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const date = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' }) : null;
const money = n => n ? new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD', notation: n >= 1e6 ? 'compact' : 'standard', maximumFractionDigits: n >= 1e6 ? 1 : 0 }).format(n) : null;
const num = n => n ? new Intl.NumberFormat(locale()).format(Math.round(n)) : null;
const title = s => String(s).replace(/\s+/g, ' ').replace(/\.$/, '').replace(/\b(Rd|Ave|Dr|St|Av)\b\.?/g, m => ({ Rd: 'Rd', Ave: 'Ave', Dr: 'Dr', St: 'St', Av: 'Ave' }[m.replace('.', '')]));
const es = () => locale() === 'es-US';
const L = (en, sp) => (es() ? sp : en);
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

// The photorealistic engine (and its 4 MB Cesium download) starts loading now, in parallel with the map data.
const KEY = document.querySelector('meta[name="google-maps-key"]')?.content;
const photoModule = KEY && new URLSearchParams(location.search).get('engine') !== 'flat'
  ? import('./engine-photo.js?v=17').then(m => { m.preload(KEY).catch(() => {}); return m; })
  : null;
photoModule?.catch(() => {});

// MapLibre is only needed for the stylized fallback, so it is fetched only then.
function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  const cssDone = new Promise(resolve => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css';
    css.onload = css.onerror = resolve;
    document.head.appendChild(css);
  });
  const jsDone = new Promise((resolve, reject) => {
    const js = document.createElement('script');
    js.src = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
    js.onload = resolve; js.onerror = () => reject(new Error('Could not load MapLibre'));
    document.head.appendChild(js);
  });
  return Promise.all([cssDone, jsDone]);
}

function waitFor(test, ms = 15000) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    (function check() { if (test()) return resolve(); if (performance.now() - start > ms) return reject(new Error('timeout')); requestAnimationFrame(check); })();
  });
}

async function style() {
  const s = await (await fetch('https://tiles.openfreemap.org/styles/dark')).json();
  const tint = { background: '#071c25', water: '#0a3541', landuse_residential: '#0a222b', landcover_wood: '#0b2a2c', landuse_park: '#0c2d2e' };
  s.layers = s.layers.filter(l => l.id !== 'building' && !/^(aeroway|railway|road_oneway|boundary)/.test(l.id));
  for (const l of s.layers) {
    if (tint[l.id]) { if (l.type === 'background') l.paint = { 'background-color': tint[l.id] }; else l.paint = { ...l.paint, 'fill-color': tint[l.id] }; }
    if (l.type === 'line' && /^highway/.test(l.id)) l.paint = { ...l.paint, 'line-color': /major|motorway/.test(l.id) ? '#1d4250' : '#163642', 'line-opacity': .9 };
    if (l.type === 'symbol') l.paint = { ...l.paint, 'text-color': '#7f989f', 'text-halo-color': '#071c25' };
  }
  const labels = s.layers.findIndex(l => l.type === 'symbol');
  s.sources.mbb = { type: 'geojson', data: '../data/mb-buildings.json', maxzoom: 16, tolerance: 0.2 };
  s.layers.splice(labels, 0, {
    id: 'buildings-3d', type: 'fill-extrusion', source: 'mbb', minzoom: 12.5,
    paint: {
      'fill-extrusion-color': ['interpolate', ['linear'], ['get', 'h'], 0, COLORS.building, 60, '#1b3d4a', 200, '#24505e', 400, '#2d6070'],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 14, ['*', ['max', ['get', 'h'], 14], 0.3048]],
      'fill-extrusion-opacity': .9,
      'fill-extrusion-vertical-gradient': true
    }
  });
  return s;
}

function featuresFor(data) {
  // One footprint per parcel; if two cases share a parcel, the approved one wins.
  const byKey = new Map();
  for (const f of data.parcels.features) {
    const key = JSON.stringify(f.geometry.coordinates[0]?.[0] || f.geometry.coordinates).slice(0, 80);
    const prev = byKey.get(key);
    if (!prev || (prev.properties.stage !== 'approved' && f.properties.stage === 'approved')) byKey.set(key, f);
  }
  return { type: 'FeatureCollection', features: [...byKey.values()].map((f, i) => ({ ...f, id: i, properties: { ...f.properties, h: f.properties.stories ? Math.round((f.properties.stories * 10.5) / 5) * 5 * 0.3048 : 0 } })) };
}

// Flood risk: FEMA zone at the site and the nearest City-mapped tidal flooding spot.
const FLOOD = { VE: '#3d7bff', AE: '#43a6e8', X: '#8fd0ef', tidal: '#6fe3ff' };
const inPoly = (pt, geom) => {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let c = false;
  for (const rings of polys) for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > pt[1]) !== (r[j][1] > pt[1]) && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
const metersBetween = (a, b) => { const k = Math.PI / 180, R = 6371000, dLat = (b[1] - a[1]) * k, dLng = (b[0] - a[0]) * k; return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * k) * Math.cos(b[1] * k) * Math.sin(dLng / 2) ** 2)); };
function floodFor(a, flood) {
  if (!a.center || !flood) return null;
  const rank = { VE: 3, AE: 2, X: 1 };
  const zone = flood.zones.features.filter(f => inPoly(a.center, f.geometry)).sort((x, y) => (rank[y.properties.zone] || 0) - (rank[x.properties.zone] || 0))[0]?.properties || null;
  const ringPt = g => (g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0]);
  const spots = flood.tidal.features.map(f => { const r = ringPt(f.geometry); const inside = inPoly(a.center, f.geometry); const d = inside ? 0 : Math.min(...r.map(p => metersBetween(a.center, p))); return { ...f.properties, d }; }).filter(x => x.d <= 402).sort((x, y) => x.d - y.d);
  return { zone, spot: spots[0] || null, spots: spots.length };
}
function floodFacts(a) {
  const f = a.flood; if (!f) return [];
  const z = f.zone;
  const zoneText = !z ? L('Outside the mapped FEMA flood zones', 'Fuera de las zonas de inundación de FEMA')
    : z.zone === 'VE' ? L(`VE, coastal high hazard with waves${z.bfe ? ` · base flood elevation ${z.bfe} ft` : ''}`, `VE, alto riesgo costero con oleaje${z.bfe ? ` · elevación base de inundación ${z.bfe} pies` : ''}`)
    : z.zone === 'AE' ? L(`AE, 1% annual flood chance${z.bfe ? ` · base flood elevation ${z.bfe} ft` : ''}`, `AE, 1% de probabilidad anual de inundación${z.bfe ? ` · elevación base de inundación ${z.bfe} pies` : ''}`)
    : L('X, moderate to low flood risk', 'X, riesgo de inundación moderado a bajo');
  const freq = { Frequently: L('frequently', 'con frecuencia'), Occasionally: L('occasionally', 'ocasionalmente'), Rarely: L('rarely', 'rara vez') };
  const spot = f.spot ? (f.spot.d === 0 ? L(`On a City-mapped tidal flooding spot (floods ${freq[f.spot.freq] || f.spot.freq})`, `En un punto de inundación por marea de la Ciudad (se inunda ${freq[f.spot.freq] || f.spot.freq})`) : L(`City-mapped tidal flooding spot ${Math.round(f.spot.d * 3.281)} ft away (floods ${freq[f.spot.freq] || f.spot.freq})`, `Punto de inundación por marea de la Ciudad a ${Math.round(f.spot.d * 3.281)} pies (se inunda ${freq[f.spot.freq] || f.spot.freq})`)) : null;
  return [[L('FEMA flood zone', 'Zona de inundación FEMA'), zoneText, true], spot ? [L('Tidal flooding', 'Inundación por marea'), spot, true] : null].filter(Boolean);
}

// Local business categories, controlled bilingual subtypes, and island areas
const BIZ_CATS = {
  food: ['Food & drink', 'Comida y bebida', 'Food', 'Comida'],
  retail: ['Retail & shops', 'Tiendas y comercio', 'Retail', 'Tiendas'],
  care: ['Salons & wellness', 'Salones y bienestar', 'Salons', 'Salones'],
  culture: ['Arts & nightlife', 'Arte y vida nocturna', 'Culture', 'Arte'],
  service: ['Local services', 'Servicios locales', 'Services', 'Servicios']
};
const BIZ_SUBTYPES = {
  restaurant: ['Restaurant', 'Restaurante', 'dining eat comida'],
  cafe: ['Cafe & coffee', 'Cafetería y café', 'coffee cafecito espresso tea bakery'],
  bakery: ['Bakery', 'Panadería y pastelería', 'pastry bread donuts bagels'],
  bar: ['Bar & lounge', 'Bar y lounge', 'drinks cocktails pub tavern'],
  pizza: ['Pizzeria', 'Pizzería', 'pizza'],
  ice_cream: ['Ice cream & gelato', 'Heladería y gelato', 'dessert sweets helado'],
  food_truck: ['Food truck & cart', 'Carrito de comida', 'mobile food'],
  grocery: ['Market & grocery', 'Mercado y supermercado', 'deli convenience food'],
  pharmacy: ['Pharmacy', 'Farmacia', 'drugstore medicine'],
  liquor: ['Wine & spirits', 'Licorería y vinos', 'liquor store'],
  clothing: ['Clothing & boutique', 'Ropa y boutique', 'apparel fashion shoes tienda'],
  jewelry: ['Jewelry & watches', 'Joyería y relojes', 'jeweler'],
  florist: ['Florist', 'Florería', 'flowers floristeria'],
  specialty_retail: ['Specialty shop', 'Tienda especializada', 'dispensary smoke cigar'],
  retail: ['Retail shop', 'Tienda', 'store shopping comercio'],
  barber: ['Barber shop', 'Barbería', 'barbershop barbero haircut shave peluqueria'],
  salon: ['Hair & beauty salon', 'Salón de belleza', 'haircut nails unas manicure lash peluqueria'],
  spa: ['Spa & massage', 'Spa y masajes', 'facial wellness'],
  fitness: ['Fitness & gym', 'Gimnasio y fitness', 'pilates yoga workout'],
  tattoo: ['Tattoo studio', 'Estudio de tatuajes', 'piercing'],
  theater: ['Theater & cinema', 'Teatro y cine', 'movie'],
  arts: ['Arts & gallery', 'Arte y galería', 'museum'],
  nightlife: ['Music & nightlife', 'Música y vida nocturna', 'club lounge'],
  entertainment: ['Entertainment', 'Entretenimiento', 'fun venue'],
  cleaners: ['Cleaners & tailoring', 'Lavandería y sastrería', 'dry clean alterations tintoreria'],
  childcare: ['Child care', 'Guardería infantil', 'daycare preschool'],
  vet: ['Veterinary clinic', 'Clínica veterinaria', 'pet animal'],
  auto: ['Auto service', 'Servicio automotriz', 'car mechanic repair'],
  locksmith: ['Locksmith', 'Cerrajería', 'keys cerrajero'],
  therapy: ['Physical therapy', 'Fisioterapia', 'rehab chiropractic'],
  service: ['Local service', 'Servicio local', 'services']
};
const BIZ_AREAS = {
  north: ['North', 'Norte'],
  mid: ['Mid-Beach', 'Mid'],
  south: ['South', 'Sur']
};
const bizAreaKey = area => (area === 'North Beach' ? 'north' : area === 'Mid-Beach' ? 'mid' : 'south');
const bizSubLabel = a => {
  const row = Object.hasOwn(BIZ_SUBTYPES, a.subtype) ? BIZ_SUBTYPES[a.subtype] : null;
  return row ? L(row[0], row[1]) : (a.subtype || L('Local business', 'Negocio local'));
};
const BIZ_MAIL = (name = '') => {
  const subj = es()
    ? (name ? `Mapa de negocios locales de Miami Beach: ${name}` : 'Mapa de negocios locales de Miami Beach')
    : (name ? `Miami Beach Local Business Map: ${name}` : 'Miami Beach Local Business Map');
  return `mailto:david@miamibeachfl.gov?subject=${encodeURIComponent(subj)}`;
};

// Filters & resident-friendly search (order-independent tokens, normalized street types, accents, apostrophes & synonyms)
const SEARCH = new Map();
const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/['’`]/g, '')
  .replace(/&/g, ' and ')
  .replace(/\b(?:north[- ]beach|playa[- ]norte)\b/g, 'northbeach')
  .replace(/\bmid[- ]beach\b/g, 'midbeach')
  .replace(/\b(?:south[- ]beach|playa[- ]sur)\b/g, 'southbeach')
  .replace(/\bsunset harbou?r\b/g, 'sunsetharbour')
  .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, '$1')
  .replace(/\b(north|south|east|west)\s+(\d+)\b/g, (_, d, n) => `${d[0]} ${n}`)
  .replace(/\b(?:avenue|avenida)\b/g, 'ave').replace(/\b(?:street|calle)\b/g, 'st').replace(/\broad\b/g, 'rd')
  .replace(/\bdrive\b/g, 'dr').replace(/\bboulevard\b/g, 'blvd').replace(/\bterrace\b/g, 'ter')
  .replace(/\bplace\b/g, 'pl').replace(/\bcourt\b/g, 'ct').replace(/\blane\b/g, 'ln')
  .replace(/\bt\s+j\s+maxx\b/g, 'tj maxx')
  .replace(/[^a-z0-9#/-]+/g, ' ').replace(/\s+/g, ' ').trim();
const searchText = a => {
  const sub = a.layer === 'biz' && Object.hasOwn(BIZ_SUBTYPES, a.subtype) ? BIZ_SUBTYPES[a.subtype] : null;
  const cat = a.layer === 'biz' && Object.hasOwn(BIZ_CATS, a.category) ? [BIZ_CATS[a.category][2], BIZ_CATS[a.category][3]] : [];
  const h = fold([
    a.location, a.number, a.layer === 'biz' ? '' : a.id, a.owner, a.applicant, a.formerly, a.summary, a.uses, a.planner, a.address, a.permit,
    a.kind && KIND[a.kind]?.[0], a.type, a.department, a.neighborhood, a.area, a.note, a.noteEs,
    ...(sub ? sub : [a.subtype]), ...cat, a.description, a.limits,
    ...(a.sites || []).flatMap(x => [x.owner, x.address]), ...(a.cases || []).map(c => c.number)
  ].filter(Boolean).join(' '));
  return h.includes('-') ? `${h} ${h.replace(/-/g, ' ')}` : h;
};
const matchTok = (hay, t) => {
  if (t.includes('-')) return hay.includes(t) || t.split('-').filter(Boolean).every(p => matchTok(hay, p));
  return (/^\d+$/.test(t) || t.length === 1) ? (` ${hay} `).includes(` ${t} `)
    : t.length <= 3 ? (` ${hay}`).includes(` ${t}`)
    : hay.includes(t);
};
const found = (id, f) => {
  if (!f.tokens?.length) return true;
  const hay = SEARCH.get(id) || '';
  return f.tokens.every(t => matchTok(hay, t));
};
const matchesBiz = (a, f) => {
  if (f.bizFilter === 'featured' && !a.featured) return false;
  if (f.bizFilter === 'new' && !a.isNew) return false;
  if (f.bizFilter === 'staple' && !a.isStaple) return false;
  if (f.bizCat && f.bizCat !== 'all' && a.category !== f.bizCat) return false;
  if (f.bizArea && f.bizArea !== 'all' && bizAreaKey(a.area) !== f.bizArea) return false;
  return true;
};
const matches = (a, f) => f.layers.includes(a.layer)
  && (!f.review || !['ll', 'dev'].includes(a.layer) || a.stage !== 'approved')
  && (a.layer !== 'biz' || matchesBiz(a, f))
  && found(a.id, f);
const filterExpr = f => ['all', ['in', ['get', 'layer'], ['literal', f.layers]], f.review ? ['!=', ['get', 'stage'], 'approved'] : true,
  f.tokens?.length ? ['in', ['get', 'id'], ['literal', [...SEARCH.keys()].filter(id => found(id, f))]] : true];

// City capital projects (Public Works and others), from the City's project map.
const PHASE = { plan: ['Planning', 'Planificación'], design: ['Design', 'Diseño'], build: ['Construction', 'Construcción'] };
const phaseOf = p => (/constr/i.test(p || '') ? 'build' : /design/i.test(p || '') ? 'design' : 'plan');
function cityCard(a) {
  return `<li><button type="button" class="card" data-id="${esc(a.id)}" data-stage="${a.stage}" data-layer="city"><span class="bar" aria-hidden="true"></span><span class="addr">${esc(a.location)}</span><span class="ht na phase-${a.stage}">${esc(L(...PHASE[a.stage]))}</span><span class="meta">${esc([a.department, a.neighborhood].filter(Boolean).join(' · '))}</span></button></li>`;
}
function cityDetailHtml(a) {
  const facts = [
    [L('What', 'Qué'), a.description, true],
    [L('Where', 'Dónde'), a.limits, true],
    [L('Phase', 'Fase'), L(...PHASE[a.stage])],
    [L('Status', 'Estado'), a.status],
    [L('Type', 'Tipo'), a.type],
    [L('Department', 'Departamento'), a.department],
    [L('Neighborhood', 'Vecindario'), a.neighborhood],
    a.startDate ? [L('Start', 'Inicio'), date(a.startDate)] : null,
    a.endDate ? [L('Expected end', 'Fin previsto'), date(a.endDate)] : null,
    ...floodFacts(a)
  ].filter(f => f && f[1] && f[1] !== 'null');
  return `
    <span class="status city phase-${a.stage}">${esc(L('City project', 'Proyecto de la Ciudad'))} · ${esc(L(...PHASE[a.stage]))}</span>
    <h2 id="detail-title">${esc(a.location)}</h2>
    <p class="case">${esc(a.projectNumber ? L(`Project ${a.projectNumber}`, `Proyecto ${a.projectNumber}`) : '')}</p>
    <dl class="facts">${facts.map(([k, v, wide]) => `<div class="${wide ? 'wide' : ''}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <div class="links">${a.link ? `<a href="${esc(a.link)}" target="_blank" rel="noopener">${L('City project page', 'Página del proyecto')}</a>` : ''}<a class="${a.link ? 'ghost' : ''}" href="https://www.miamibeachfl.gov/city-hall/capital-improvement-projects/" target="_blank" rel="noopener">${L('City capital projects', 'Proyectos de capital de la Ciudad')}</a></div>
    <p class="fine">${L('Source: City of Miami Beach capital project map.', 'Fuente: mapa de proyectos de capital de la Ciudad de Miami Beach.')}</p>`;
}
const KIND = { new: ['New building', 'Edificio nuevo'], major: ['Major renovation', 'Gran renovación'], rezoning: ['Rezoning', 'Cambio de zonificación'] };
function devCard(a) {
  const ht = a.stories ? `<span class="ht">${a.stories}<small>${L('stories', 'pisos')}</small></span>` : `<span class="ht na">${esc(L(...KIND[a.kind]))}</span>`;
  const when = a.stage === 'approved' ? L('Approved', 'Aprobado') : a.stage === 'denied' ? L('Denied', 'Denegado') : L(`Filed ${date(a.filed)}`, `Presentado el ${date(a.filed)}`);
  return `<li><button type="button" class="card" data-id="${esc(a.id)}" data-stage="${a.stage}" data-layer="dev"><span class="bar" aria-hidden="true"></span><span class="addr">${esc(a.location)}</span>${ht}<span class="meta">${esc(when)} · ${esc(a.boards.map(b => b.replace(' Board', '')).join(' + '))}</span></button></li>`;
}
// Getting around (lane closures), parks, short-term rentals
const TODAY = new Date().toISOString().slice(0, 10);
function simpleCard(a, right, meta) {
  return `<li><button type="button" class="card" data-id="${esc(a.id)}" data-stage="${esc(a.stage)}" data-layer="${a.layer}"><span class="bar" aria-hidden="true"></span><span class="addr">${esc(a.location)}</span><span class="ht na">${right}</span><span class="meta">${esc(meta)}</span></button></li>`;
}
function roadCard(a) { return simpleCard(a, esc(a.stage === 'open' ? L('Open permit', 'Permiso vigente') : L('Past end date', 'Vencido')), [a.kind, a.expires ? L(`ends ${date(a.expires)}`, `termina ${date(a.expires)}`) : ''].filter(Boolean).join(' · ')); }
function parkCard(a) { return simpleCard(a, a.acres ? `${a.acres}<small>${L('acres', 'acres')}</small>` : '', [a.type, a.address].filter(Boolean).join(' · ')); }
function strCard(a) { return simpleCard(a, `${a.licensed}<small>${L('licensed', 'licencias')}</small>`, a.pending ? L(`${a.pending} more pending`, `${a.pending} más pendientes`) : L('Certificates of Use', 'Certificados de Uso')); }
function bizCard(a) {
  const right = a.featured ? esc(L('Spotlight', 'Destacado'))
    : a.isNew ? esc(L('New', 'Nuevo'))
    : a.years >= 10 ? `<span class="staple">${a.years}<small>${L('yrs', 'años')}</small></span>`
    : a.since ? esc(a.since.slice(0, 4))
    : esc(L(...(Object.hasOwn(BIZ_CATS, a.category) ? [BIZ_CATS[a.category][2], BIZ_CATS[a.category][3]] : ['Local', 'Local'])));
  const cls = a.years >= 10 && !a.featured && !a.isNew ? 'ht staple' : 'ht na';
  const meta = [a.neighborhood || a.area, a.address, bizSubLabel(a)].filter(Boolean).join(' · ');
  return `<li><button type="button" class="card" data-id="${esc(a.id)}" data-stage="${esc(a.stage)}" data-layer="biz"><span class="bar" aria-hidden="true"></span><span class="addr">${esc(a.name)}</span><span class="${cls}">${right}</span><span class="meta">${esc(meta)}</span></button></li>`;
}
function bizDetailHtml(a, coloc = []) {
  const catRow = Object.hasOwn(BIZ_CATS, a.category) ? BIZ_CATS[a.category] : ['Local business', 'Negocio local'];
  const catLabel = L(catRow[0], catRow[1]);
  const subLabel = bizSubLabel(a);
  const statusTag = a.featured ? L('Spotlight', 'Destacado')
    : a.isNew ? L('Last 12 months', 'Últimos 12 meses')
    : a.isStaple ? L('10+ yr staple', '10+ años en MB')
    : L('Local business', 'Negocio local');
  const hero = a.featured && (a.badge || a.since)
    ? `<p class="hero-num biz featured"><b>★</b><span>${esc(a.badge || (a.since ? L(`Featured local · Licensed since ${date(a.since)}`, `Destacado local · Con licencia desde ${date(a.since)}`) : L('Featured Miami Beach local business', 'Negocio local destacado de Miami Beach')))}</span></p>`
    : a.isNew && a.since
    ? `<p class="hero-num biz new"><b>${esc(L('NEW', 'NUEVO'))}</b><span>${esc(L(`Licensed since ${date(a.since)} · Active Miami Beach storefront`, `Con licencia desde ${date(a.since)} · Local activo en Miami Beach`))}</span></p>`
    : a.years >= 10 && a.since
    ? `<p class="hero-num biz"><b>${a.years}</b><span>${esc(L(`years on record · Licensed since ${date(a.since)}`, `años en registro · Con licencia desde ${date(a.since)}`))}</span></p>`
    : '';
  const note = es() ? (a.noteEs || a.note) : a.note;
  const fullAddr = [a.address, a.zip ? `Miami Beach, FL ${a.zip}` : 'Miami Beach, FL'].filter(Boolean).join(', ');
  const facts = [
    [L('Address', 'Dirección'), fullAddr, true],
    [L('Category', 'Categoría'), subLabel.toLowerCase() !== catLabel.toLowerCase() ? `${catLabel} · ${subLabel}` : catLabel, true],
    [L('Neighborhood', 'Vecindario'), a.neighborhood && a.area && a.neighborhood !== a.area ? `${a.neighborhood} · ${a.area}` : (a.neighborhood || a.area)],
    a.since ? [L('First licensed', 'Primera licencia'), date(a.since)] : null,
    ...floodFacts(a),
    a.btr ? [L('City license (BTR)', 'Licencia municipal (BTR)'), a.btr] : null,
    a.receipt ? [L('County receipt', 'Recibo del Condado'), a.receipt] : null
  ].filter(f => f && f[1]);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${a.name} ${a.address} Miami Beach FL`)}`;
  const links = [
    a.website ? `<a href="${esc(a.website)}" target="_blank" rel="noopener">${L('Visit website', 'Visitar sitio web')}</a>` : '',
    a.instagram ? `<a class="${a.website ? 'ghost' : ''}" href="${esc(a.instagram)}" target="_blank" rel="noopener">Instagram</a>` : '',
    `<a class="${a.website || a.instagram ? 'ghost' : ''}" href="${esc(mapsUrl)}" target="_blank" rel="noopener">${L('Directions & hours on Google Maps', 'Cómo llegar y horarios en Google Maps')}</a>`,
    `<a class="ghost" href="https://apps.miamibeachfl.gov/businessdirectory/" target="_blank" rel="noopener">${L('City Business Directory', 'Directorio de Negocios de la Ciudad')}</a>`,
    `<a class="ghost" href="${esc(BIZ_MAIL(a.name))}">${L('Update or feature this business', 'Actualizar o destacar este negocio')}</a>`
  ].filter(Boolean).join('');
  const others = coloc.filter(o => o.id !== a.id);
  const colocHtml = others.length ? `<section class="coloc"><h3>${esc(L(`Also at this address (${others.length})`, `También en esta dirección (${others.length})`))}</h3><ul class="coloc-list">${others.map(o => `<li><button type="button" data-pick-id="${esc(o.id)}"><span>${esc(o.name)}</span><small>${esc(bizSubLabel(o))}</small></button></li>`).join('')}</ul></section>` : '';
  return `<span class="status biz ${esc(a.stage)}">${esc(statusTag)} · ${esc(catLabel)}</span>
    <h2 id="detail-title" tabindex="-1">${esc(a.name)}</h2>
    <p class="case">${esc([a.neighborhood || a.area, subLabel].filter(Boolean).join(' · '))}</p>
    ${hero}
    ${note ? `<p class="biz-note">${esc(note)}</p>` : ''}
    ${factsHtml(facts)}
    <div class="links">${links}</div>
    ${colocHtml}
    <p class="fine">${L('Source: Miami-Dade County Business Tracker and City of Miami Beach Business Directory. Active public storefronts only; home businesses, residential units and personal contact details are excluded. License records do not guarantee current hours.', 'Fuente: Business Tracker del Condado Miami-Dade y Directorio de Negocios de la Ciudad de Miami Beach. Solo locales comerciales activos; se excluyen negocios en casa, unidades residenciales y datos personales. Los registros de licencia no garantizan horarios actuales.')}</p>`;
}
const factsHtml = facts => `<dl class="facts">${facts.filter(f => f && f[1]).map(([k, v, wide]) => `<div class="${wide ? 'wide' : ''}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
function roadDetailHtml(a) {
  return `<span class="status road">${esc(L('Right-of-way permit', 'Permiso de vía pública'))} · ${esc(a.stage === 'open' ? L('Open', 'Vigente') : L('Past end date', 'Vencido'))}</span>
    <h2 id="detail-title">${esc(a.location)}</h2><p class="case">${esc(a.permit)}</p>
    ${factsHtml([[L('Work', 'Trabajo'), a.kind, true], [L('What the permit says', 'Lo que dice el permiso'), a.desc, true], [L('Issued', 'Emitido'), date(a.issued)], [L('Permit end date', 'Fin del permiso'), date(a.expires)]])}
    <p class="fine">${L("Source: City of Miami Beach lane closure map. The City lists this permit as active; work may already be finished if the end date has passed.", 'Fuente: mapa de cierres de carriles de la Ciudad de Miami Beach. La Ciudad lista este permiso como activo; el trabajo puede haber terminado si la fecha de fin ya pasó.')}</p>`;
}
function parkDetailHtml(a) {
  return `<span class="status park">${esc(L('Park', 'Parque'))}</span><h2 id="detail-title">${esc(a.location)}</h2><p class="case">${esc(a.type || '')}</p>
    ${factsHtml([[L('Address', 'Dirección'), a.address, true], a.acres ? [L('Size', 'Tamaño'), `${a.acres} ${L('acres', 'acres')}`] : null, a.phone ? [L('Phone', 'Teléfono'), a.phone] : null, ...floodFacts(a)])}
    <div class="links"><a href="https://www.miamibeachfl.gov/city-hall/parks-and-recreation/" target="_blank" rel="noopener">${L('Parks & Recreation', 'Parques y Recreación')}</a><a class="ghost" href="https://www.miamibeachfl.gov/city-hall/fire/ocean-rescue/" target="_blank" rel="noopener">${L("Today's beach conditions", 'Condiciones de la playa hoy')}</a></div>
    <p class="fine">${L('Source: Miami-Dade County park boundaries.', 'Fuente: límites de parques del Condado Miami-Dade.')}</p>`;
}
function strDetailHtml(a) {
  return `<span class="status str">${esc(L('Short-term rentals', 'Alquileres a corto plazo'))}</span><h2 id="detail-title">${esc(a.location)}</h2><p class="case">${esc(L('Counted by building', 'Contado por edificio'))}</p>
    <p class="hero-num str"><b>${a.licensed}</b><span>${L(`units with a short-term rental Certificate of Use${a.pending ? ` · ${a.pending} more pending` : ''}`, `unidades con Certificado de Uso para alquiler a corto plazo${a.pending ? ` · ${a.pending} más pendientes` : ''}`)}</span></p>
    ${factsHtml([[L('Latest application', 'Última solicitud'), date(a.latest)], ...floodFacts(a)])}
    <div class="links"><a href="https://www.miamibeachfl.gov/business/vacation-short-term-rentals/" target="_blank" rel="noopener">${L("City's short-term rental rules", 'Reglas de alquiler a corto plazo de la Ciudad')}</a></div>
    <p class="fine">${L("Source: City of Miami Beach Civic Access, certificates filed since mid-2025. A certificate means the City approved the unit for short-term rental, not that it is currently rented. Units and owners are not shown.", 'Fuente: Civic Access de la Ciudad de Miami Beach, certificados presentados desde mediados de 2025. Un certificado significa que la Ciudad aprobó la unidad para alquiler a corto plazo, no que esté alquilada ahora. No se muestran unidades ni propietarios.')}</p>`;
}

function card(a) {
  if (a.layer === 'biz') return bizCard(a);
  if (a.layer === 'road') return roadCard(a);
  if (a.layer === 'park') return parkCard(a);
  if (a.layer === 'str') return strCard(a);
  if (a.layer === 'city') return cityCard(a);
  if (a.layer === 'dev') return devCard(a);
  const ht = a.stories ? `<span class="ht">${a.stories}<small>stories</small></span>` : `<span class="ht na">In review</span>`;
  const when = a.stage === 'approved' ? L('Approved', 'Aprobado') : L(`Filed ${date(a.filed)}`, `Presentado el ${date(a.filed)}`);
  return `<li><button type="button" class="card" data-id="${esc(a.id)}" data-stage="${a.stage}" data-layer="ll"><span class="bar" aria-hidden="true"></span><span class="addr">${esc(title(a.location))}</span>${ht}<span class="meta">${esc(when)} · ${esc(a.number)}</span></button></li>`;
}

function owners(a) {
  // Company names only: drop 'C/O <person>' care-of lines and condo placeholder rows.
  return [...new Set(a.sites.map(s => (s.owner || '').replace(/\s+C\/O\b.*$/i, '').trim()).filter(o => o && !/REFERENCE ONLY/i.test(o)))];
}

function devDetailHtml(a) {
  const status = a.stage === 'approved' ? L('Approved', 'Aprobado') : a.stage === 'denied' ? L('Denied', 'Denegado') : a.status === 'On Hold' ? L('On hold', 'En espera') : L('Under review', 'En revisión');
  const hero = a.stories
    ? `<p class="hero-num dev"><b>${a.stories}</b><span>${L(`stories${a.stage === 'approved' ? ' approved' : ' proposed'} · about ${a.heightFt} ft`, `pisos ${a.stage === 'approved' ? 'aprobados' : 'propuestos'} · unos ${a.heightFt} pies`)}</span></p>` : '';
  const q = a.compare?.quarterMile;
  let compare = '';
  if (a.heightFt && q?.tallest) {
    const rows = [
      { k: L('This project', 'Este proyecto'), ft: a.heightFt, note: L(`about ${a.heightFt} ft · ${a.stories} stories`, `unos ${a.heightFt} pies · ${a.stories} pisos`), cls: 'me dev' },
      { k: L('Tallest within ¼ mile', 'Más alto a ¼ de milla'), ft: q.tallest.ft, note: `${q.tallest.ft} ft${q.tallest.address ? ' · ' + title(q.tallest.address.toLowerCase().replace(/\b\w/g, x => x.toUpperCase())) : ''}`, cls: 'tall' },
      { k: L('Typical building within ¼ mile', 'Edificio típico a ¼ de milla'), ft: q.typicalFt, note: `${q.typicalFt} ft`, cls: 'typ' }
    ];
    const max = Math.max(...rows.map(r => r.ft));
    compare = `<section class="compare"><h3>${L('How it compares', 'Cómo se compara')}</h3><ul>${rows.map((r, i) => `<li class="${r.cls}"><span class="k">${esc(r.k)}</span><span class="track"><span class="fill" style="--w:${Math.max(2, (r.ft / max) * 100).toFixed(1)}%;--d:${0.25 + i * 0.12}s"></span></span><span class="v">${esc(r.note)}</span></li>`).join('')}</ul><p class="fine">${L('Existing heights: Miami-Dade County LiDAR. Project height from the case description, estimated at 10.5 ft per story.', 'Alturas existentes: LiDAR del Condado Miami-Dade. Altura del proyecto según la descripción del caso, estimada a 10.5 pies por piso.')}</p></section>`;
  }
  const facts = [
    [L('What was filed', 'Lo que se presentó'), a.summary, true],
    [L('First filed', 'Primera presentación'), date(a.filed)],
    [L('Owner of record', 'Propietario registrado'), a.owner, true],
    ...floodFacts(a),
    a.lotSize ? [L('Lot size', 'Tamaño del lote'), `${num(a.lotSize)} sq ft`] : null,
    a.existing?.yearBuilt ? [L('Built there now', 'Construido allí hoy'), a.existing.floors ? L(`${a.existing.floors}-story building, ${a.existing.yearBuilt}`, `Edificio de ${a.existing.floors} pisos, ${a.existing.yearBuilt}`) : String(a.existing.yearBuilt)] : null
  ].filter(f => f && f[1]);
  const cases = a.cases.map(c => `<li><a href="${esc(c.link)}" target="_blank" rel="noopener"><b>${esc(c.number)}</b><span>${esc(c.board.replace(' Board', ''))} · ${esc(c.type)} · ${esc(c.status)} · ${esc(date(c.filed))}</span></a></li>`).join('');
  return `
    <span class="status dev ${a.stage}">${esc(status)} · ${esc(L(...KIND[a.kind]))}</span>
    <h2 id="detail-title">${esc(a.location)}</h2>
    <p class="case">${esc(a.boards.join(' · '))}</p>
    ${hero}
    ${compare}
    <dl class="facts">${facts.map(([k, v, wide]) => `<div class="${wide ? 'wide' : ''}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <h3 class="cases-title">${L('City case files', 'Expedientes de la Ciudad')}</h3>
    <ul class="cases">${cases}</ul>
    <p class="fine">${L('Cases and descriptions: City of Miami Beach Civic Access. Owner: City parcel map.', 'Casos y descripciones: Civic Access de la Ciudad de Miami Beach. Propietario: mapa de parcelas de la Ciudad.')}</p>`;
}

function detailHtml(a, coloc = []) {
  if (a.layer === 'biz') return bizDetailHtml(a, coloc);
  if (a.layer === 'road') return roadDetailHtml(a);
  if (a.layer === 'park') return parkDetailHtml(a);
  if (a.layer === 'str') return strDetailHtml(a);
  if (a.layer === 'city') return cityDetailHtml(a);
  if (a.layer === 'dev') return devDetailHtml(a);
  const sale = a.sites.filter(s => s.lastSale?.price).sort((x, y) => (y.lastSale.date || '').localeCompare(x.lastSale.date || ''))[0];
  const lot = a.sites.reduce((n, s) => n + (Number(s.lotSize) || 0), 0);
  const built = a.sites.map(s => s.existing).filter(e => e?.yearBuilt);
  const own = owners(a);
  const facts = [
    ['Filed', date(a.filed)],
    [a.stage === 'approved' ? 'Applicant' : 'Owner of record', (a.applicant || '').replace(/\s+C\/O\b.*$/i, '') || own[0] || null, true],
    a.applicant && own.length && norm(own[0]) !== norm(a.applicant.replace(/\s+C\/O\b.*$/i, '')) ? ['Owner of record', own.join(' · '), true] : null,
    sale ? ['Last sale', `${money(sale.lastSale.price)} · ${date(sale.lastSale.date)}`] : null,
    ...floodFacts(a),
    lot ? ['Lot size', `${num(lot)} sq ft`] : null,
    built.length ? ['Built there now', built.length > 1 ? L(`${built.length} buildings, ${Math.min(...built.map(b => b.yearBuilt))}–${Math.max(...built.map(b => b.yearBuilt))}`, `${built.length} edificios, ${Math.min(...built.map(b => b.yearBuilt))}–${Math.max(...built.map(b => b.yearBuilt))}`) : (built[0].floors ? L(`${built[0].floors}-story building, ${built[0].yearBuilt}`, `Edificio de ${built[0].floors} pisos, ${built[0].yearBuilt}`) : String(built[0].yearBuilt)), true] : null,
    a.planner ? ['City planner', a.planner] : null,
    a.uses ? ['Also includes', a.uses, true] : null
  ].filter(f => f && f[1]);
  const hero = a.stories
    ? `<p class="hero-num"><b>${a.stories}</b><span>${L(`stories approved · about ${a.heightFt} ft · at least 40% of rental units affordable for 30 years`, `pisos aprobados · unos ${a.heightFt} pies (${Math.round(a.heightFt * 0.3048)} m) · al menos 40% de las unidades de alquiler asequibles por 30 años`)}</span></p>`
    : `<p class="hero-num pending"><span>Height isn't public until the City issues its order. The submitted plans are in the case file.</span></p>`;
  const c = a.compare;
  let compare = '';
  if (c && c.quarterMile.tallest) {
    const q = c.quarterMile, m = c.mile;
    const rows = [
      a.heightFt ? { k: L('This project (approved)', 'Este proyecto (aprobado)'), ft: a.heightFt, note: L(`about ${a.heightFt} ft · ${a.stories} stories`, `unos ${a.heightFt} pies · ${a.stories} pisos`), cls: 'me' } : null,
      { k: L('Tallest within ¼ mile', 'Más alto a ¼ de milla'), ft: q.tallest.ft, note: `${q.tallest.ft} ft${q.tallest.address ? ' · ' + title(q.tallest.address.toLowerCase().replace(/\b\w/g, x => x.toUpperCase())) : ''}`, cls: 'tall' },
      { k: L('Typical building within ¼ mile', 'Edificio típico a ¼ de milla'), ft: q.typicalFt, note: `${q.typicalFt} ft`, cls: 'typ' },
      { k: L('Tallest within 1 mile', 'Más alto a 1 milla'), ft: m.tallest.ft, note: `${m.tallest.ft} ft${m.tallest.address ? ' · ' + title(m.tallest.address.toLowerCase().replace(/\b\w/g, x => x.toUpperCase())) : ''}`, cls: 'far' }
    ].filter(Boolean);
    const max = Math.max(...rows.map(r => r.ft));
    const times = a.heightFt && q.typicalFt ? Math.round(a.heightFt / q.typicalFt) : null;
    const lede = a.heightFt
      ? (times >= 2 ? L(`About ${times}× the height of the typical building around it. ${q.taller === 0 ? 'Nothing within a quarter mile is taller.' : q.taller === 1 ? 'Only one building within a quarter mile is taller.' : q.taller + ' buildings within a quarter mile are taller.'}`, `Unas ${times} veces la altura del edificio típico a su alrededor. ${q.taller === 0 ? 'Nada a un cuarto de milla es más alto.' : q.taller === 1 ? 'Solo un edificio a un cuarto de milla es más alto.' : q.taller + ' edificios a un cuarto de milla son más altos.'}`) : '')
      : L('Height not public yet. For context, what stands around it today:', 'La altura aún no es pública. Como referencia, lo que hay a su alrededor hoy:');
    compare = `<section class="compare"><h3>${L('How it compares', 'Cómo se compara')}</h3>${lede ? `<p class="compare-lede">${esc(lede)}</p>` : ''}<ul>${rows.map((r, i) => `<li class="${r.cls}"><span class="k">${esc(r.k)}</span><span class="track"><span class="fill" style="--w:${Math.max(2, (r.ft / max) * 100).toFixed(1)}%;--d:${0.25 + i * 0.12}s"></span></span><span class="v">${esc(r.note)}</span></li>`).join('')}</ul><p class="fine">${L('Existing heights: Miami-Dade County building footprints (LiDAR). Project height estimated at 10.5 ft per story.', 'Alturas existentes: huellas de edificios del Condado Miami-Dade (LiDAR). Altura del proyecto estimada a 10.5 pies por piso.')}</p></section>`;
  }
  const links = [
    a.links.order ? `<a href="${esc(a.links.order)}" target="_blank" rel="noopener">Read the signed approval</a>` : '',
    `<a class="${a.links.order ? 'ghost' : ''}" href="${esc(a.links.civicAccess)}" target="_blank" rel="noopener">Plans and filings (Civic Access)</a>`,
    `<a class="ghost" href="${esc(a.links.cityList)}" target="_blank" rel="noopener">City's Live Local list</a>`
  ].join('');
  return `
    <span class="status ${a.stage}">${a.stage === 'approved' ? 'Approved' : 'Under review'}</span>
    <h2 id="detail-title">${esc(title(a.location))}</h2>
    <p class="case">${esc(a.number)}${a.formerly ? ` · ${L('formerly', 'antes')} ${esc(a.formerly)}` : ''}</p>
    ${hero}
    ${compare}
    <dl class="facts">${facts.map(([k, v, wide]) => `<div class="${wide ? 'wide' : ''}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <div class="links">${links}</div>
    <p class="fine">Owner and sale data: City of Miami Beach parcel map. Status: City of Miami Beach Civic Access.</p>`;
}

// ---------- Flat engine (MapLibre): stylized 3D city from LiDAR footprints ----------
async function flatEngine({ data, apps, byId, cb }) {
  const [mapStyle] = await Promise.all([style(), loadMapLibre()]);
  const map = new maplibregl.Map({
    container: 'map', style: mapStyle, center: [-80.1335, 25.808], zoom: 11.7, pitch: 0, bearing: 0,
    maxBounds: [[-80.7, 25.4], [-79.6, 26.25]], attributionControl: { compact: true }, fadeDuration: 300
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  // Sources and layers can be added before the building footprints and base tiles finish.
  await map.once('style.load');
  if (cb.flood) {
    map.addSource('flood-zones', { type: 'geojson', data: cb.flood.zones });
    map.addSource('flood-tidal', { type: 'geojson', data: cb.flood.tidal });
    const before = 'buildings-3d';
    map.addLayer({ id: 'flood-zones', type: 'fill', source: 'flood-zones', layout: { visibility: 'none' }, paint: { 'fill-color': ['match', ['get', 'zone'], 'VE', FLOOD.VE, 'AE', FLOOD.AE, FLOOD.X], 'fill-opacity': ['match', ['get', 'zone'], 'VE', .42, 'AE', .3, .12] } }, before);
    map.addLayer({ id: 'flood-tidal', type: 'fill', source: 'flood-tidal', layout: { visibility: 'none' }, paint: { 'fill-color': FLOOD.tidal, 'fill-opacity': ['match', ['get', 'freq'], 'Frequently', .75, 'Occasionally', .5, .3] } }, before);
    map.addLayer({ id: 'flood-tidal-line', type: 'line', source: 'flood-tidal', layout: { visibility: 'none' }, paint: { 'line-color': '#d4f7ff', 'line-width': 1.2 } }, before);
  }
  // Line and area overlays for the extra views
  const OV = cb.overlays || {};
  const addOv = (id, src, layers) => { if (!src) return; map.addSource(id, { type: 'geojson', data: src }); for (const l of layers) map.addLayer({ ...l, source: id, layout: { ...(l.layout || {}), visibility: 'none' } }, 'buildings-3d'); };
  addOv('ov-parks', OV.parks, [{ id: 'ov-parks', type: 'fill', paint: { 'fill-color': '#5fd38a', 'fill-opacity': .32 } }, { id: 'ov-parks-line', type: 'line', paint: { 'line-color': '#9ff0bb', 'line-width': 1.2 } }]);
  addOv('ov-beach', OV.beaches, [{ id: 'ov-beach', type: 'fill', paint: { 'fill-color': '#f4dca0', 'fill-opacity': .38 } }]);
  addOv('ov-bike', OV.bikeways, [{ id: 'ov-bike', type: 'line', paint: { 'line-color': '#9be564', 'line-width': ['case', ['get', 'protected'], 3, 2], 'line-opacity': .85 } }]);
  addOv('ov-trolley', OV.trolleyRoutes, [{ id: 'ov-trolley', type: 'line', paint: { 'line-color': '#ffd166', 'line-width': 3.2, 'line-opacity': .9 } }]);
  addOv('ov-closures', OV.closures, [{ id: 'ov-closures', type: 'line', paint: { 'line-color': ['case', ['>=', ['get', 'expires'], TODAY], '#ff8a3d', '#a3654a'], 'line-width': 4, 'line-opacity': .9 } }]);
  addOv('ov-str', OV.str, [{ id: 'ov-str', type: 'fill', paint: { 'fill-color': '#c18cff', 'fill-opacity': ['interpolate', ['linear'], ['get', 'licensed'], 0, .25, 30, .7] } }]);
  const OVMAP = { parks: ['ov-parks', 'ov-parks-line'], beaches: ['ov-beach'], bikeways: ['ov-bike'], trolley: ['ov-trolley'], closures: ['ov-closures'], str: ['ov-str'] };

  const fc = featuresFor(data);
  map.addSource('ll', { type: 'geojson', data: fc });
  map.addLayer({ id: 'll-glow', type: 'line', source: 'll', paint: { 'line-color': ['case', ['==', ['get', 'layer'], 'dev'], ['match', ['get', 'stage'], 'approved', COLORS.dev, COLORS.devReview], ['match', ['get', 'stage'], 'approved', COLORS.approved, COLORS.review]], 'line-width': 10, 'line-blur': 8, 'line-opacity': .55 } });
  map.addLayer({ id: 'll-plate', type: 'fill', source: 'll', paint: { 'fill-color': ['case', ['==', ['get', 'layer'], 'dev'], ['match', ['get', 'stage'], 'approved', COLORS.dev, COLORS.devReview], ['match', ['get', 'stage'], 'approved', COLORS.approved, COLORS.review]], 'fill-opacity': ['match', ['get', 'stage'], 'approved', .25, .32] } });
  map.addLayer({ id: 'll-tower', type: 'fill-extrusion', source: 'll', filter: ['all', ['==', ['get', 'stage'], 'approved'], ['>', ['get', 'h'], 0]], paint: {
    'fill-extrusion-color': ['case', ['boolean', ['feature-state', 'active'], false], ['case', ['==', ['get', 'layer'], 'dev'], '#f6d08f', '#ff8a6b'], ['case', ['==', ['get', 'layer'], 'dev'], COLORS.dev, COLORS.approved]],
    'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': .92, 'fill-extrusion-vertical-gradient': true } });
  map.addLayer({ id: 'll-line', type: 'line', source: 'll', paint: { 'line-color': ['case', ['==', ['get', 'layer'], 'dev'], '#f6d9a6', ['match', ['get', 'stage'], 'approved', '#ffb39f', '#c9f3ec']], 'line-width': ['case', ['boolean', ['feature-state', 'active'], false], 3, 1.6] } });

  // Quarter-mile and one-mile rings around the selected site
  const circle = (c, r, n = 128) => { const k = Math.PI / 180, out = []; for (let i = 0; i <= n; i++) { const t = (i / n) * 2 * Math.PI; out.push([c[0] + (r / (111320 * Math.cos(c[1] * k))) * Math.sin(t), c[1] + (r / 110540) * Math.cos(t)]); } return out; };
  map.addSource('rings', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'rings', type: 'line', source: 'rings', paint: { 'line-color': '#b8e0cc', 'line-width': 1.4, 'line-dasharray': [2, 3], 'line-opacity': 0 } }, 'll-glow');
  map.addLayer({ id: 'ring-labels', type: 'symbol', source: 'rings', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-letter-spacing': .08 }, paint: { 'text-color': '#b8e0cc', 'text-halo-color': '#071c25', 'text-halo-width': 1.5, 'text-opacity': 0 } });
  const showRings = a => {
    if (!a?.center) return map.getSource('rings').setData({ type: 'FeatureCollection', features: [] });
    const feats = [[402, L('¼ mile', '¼ milla')], [1609, L('1 mile', '1 milla')]].flatMap(([r, label]) => { const ring = circle(a.center, r); return [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } }, { type: 'Feature', properties: { label }, geometry: { type: 'Point', coordinates: ring[0] } }]; });
    map.getSource('rings').setData({ type: 'FeatureCollection', features: feats });
    fadePaint('rings', 'line-opacity', .7); fadePaint('ring-labels', 'text-opacity', 1);
  };
  function fadePaint(layer, prop, to, ms = 700) {
    if (reduced) return map.setPaintProperty(layer, prop, to);
    map.setPaintProperty(layer, prop + '-transition', { duration: ms, delay: 0 }); map.setPaintProperty(layer, prop, to);
  }
  const baseColor = ['interpolate', ['linear'], ['get', 'h'], 0, COLORS.building, 60, '#1b3d4a', 200, '#24505e', 400, '#2d6070'];
  const compareBuildings = a => {
    map.setPaintProperty('buildings-3d', 'fill-extrusion-color', a?.heightFt
      ? ['case', ['>', ['get', 'h'], a.heightFt], '#8fb9c2', ['interpolate', ['linear'], ['get', 'h'], 0, '#0f2731', 200, '#183a46']]
      : baseColor);
  };

  // Clustered WebGL layer for local businesses (avoids 1,600+ DOM markers)
  const bizGeoJson = list => ({
    type: 'FeatureCollection',
    features: list.filter(a => a.center).map(a => ({
      type: 'Feature',
      properties: { id: a.id, stage: a.stage, name: a.name },
      geometry: { type: 'Point', coordinates: a.center }
    }))
  });
  const bizAll = apps.filter(a => a.layer === 'biz');
  map.addSource('biz', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster: true, clusterMaxZoom: 15, clusterRadius: 42 });
  map.addLayer({ id: 'biz-clusters', type: 'circle', source: 'biz', filter: ['has', 'point_count'], layout: { visibility: 'none' }, paint: {
    'circle-color': ['step', ['get', 'point_count'], '#f5b963', 20, '#e89c3d', 75, '#d97c24'],
    'circle-radius': ['step', ['get', 'point_count'], 16, 20, 21, 75, 26],
    'circle-opacity': .9,
    'circle-stroke-width': 2,
    'circle-stroke-color': '#071a22'
  } });
  map.addLayer({ id: 'biz-cluster-count', type: 'symbol', source: 'biz', filter: ['has', 'point_count'], layout: {
    visibility: 'none', 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 12
  }, paint: { 'text-color': '#071a22' } });
  map.addLayer({ id: 'biz-points', type: 'circle', source: 'biz', filter: ['!', ['has', 'point_count']], layout: { visibility: 'none' }, paint: {
    'circle-color': ['match', ['get', 'stage'], 'featured', '#ff6a45', 'new', '#78d6c8', '#f5b963'],
    'circle-radius': ['match', ['get', 'stage'], 'featured', 8, 'new', 6.5, 5.5],
    'circle-stroke-width': 2,
    'circle-stroke-color': '#071a22'
  } });
  map.addLayer({ id: 'biz-active', type: 'circle', source: 'biz', filter: ['==', ['get', 'id'], ''], layout: { visibility: 'none' }, paint: {
    'circle-color': '#ffffff', 'circle-radius': 10, 'circle-stroke-width': 3, 'circle-stroke-color': '#ff6a45'
  } });
  const BIZ_LAYERS = ['biz-clusters', 'biz-cluster-count', 'biz-points', 'biz-active'];

  // Markers (HTML, so they use the brand type)
  const markers = new Map();
  for (const a of apps) {
    if (!a.center || a.layer === 'biz') continue;
    const el = document.createElement('button');
    el.type = 'button'; el.className = `pin ${a.stage} ${a.layer}`; el.dataset.layer = a.layer; el.dataset.stage = a.stage; el.dataset.id = a.id; el.setAttribute('aria-label', `${title(a.location)}, ${a.stage === 'approved' ? 'approved' : 'under review'}`);
    el.innerHTML = a.layer === 'str' ? `<b>${a.licensed}</b>` : ['city', 'road', 'park'].includes(a.layer) ? '<i></i>' : a.layer === 'dev' ? (a.stories >= 5 ? `<b>${a.stories}</b>` : '<i></i>') : a.stories ? `<b>${a.stories}</b>` : '<i></i>';
    const wrap = document.createElement('div'); wrap.className = 'pin-wrap'; wrap.appendChild(el);
    const marker = new maplibregl.Marker({ element: wrap, anchor: 'bottom', offset: [0, -6] }).setLngLat(a.center).addTo(map);
    markers.set(a.id, { marker, el });
    el.addEventListener('click', ev => { ev.stopPropagation(); cb.pick(a.id); });
    wrap.addEventListener('click', ev => { ev.stopPropagation(); cb.pick(a.id); });
    el.addEventListener('mouseenter', () => cb.hover(a.id, true));
    el.addEventListener('mouseleave', () => cb.hover(a.id, false));
  }

  const bounds = apps.filter(a => a.center).reduce((b, a) => b.extend(a.center), new maplibregl.LngLatBounds(apps.find(a => a.center).center, apps.find(a => a.center).center));
  // Desktop: a tilted view of the whole beach beside the panel. Phones: flat, fit into the strip above the sheet.
  const phonePad = () => ({ top: 84, bottom: Math.round(cb.cover()) + 40, left: 28, right: 56 });
  const home = () => phone()
    ? { ...(map.cameraForBounds(bounds, { padding: phonePad() }) || { center: bounds.getCenter(), zoom: 10.45 }), padding: { top: 0, bottom: 0, left: 0, right: 0 }, bearing: 0, pitch: 0 }
    : { center: [-80.1335, 25.8135], zoom: 12.55, padding: { top: 60, bottom: 20, left: document.querySelector('.panel').offsetWidth + 40, right: 20 }, bearing: -20, pitch: 52 };

  // Pulse the under-review footprints only while Live Local / Development is visible (avoids 60fps idle renders on other views).
  let pulseOn = false, pulseRaf = 0;
  function setPulse(on) {
    if (reduced || on === pulseOn) return;
    pulseOn = on;
    if (on) {
      const tick = now => {
        if (!pulseOn) return;
        const p = (Math.sin(now / 520) + 1) / 2;
        map.setPaintProperty('ll-glow', 'line-opacity', ['case', ['==', ['get', 'layer'], 'dev'], .35, ['match', ['get', 'stage'], 'approved', .5, .25 + p * .55]]);
        map.setPaintProperty('ll-glow', 'line-width', ['case', ['==', ['get', 'layer'], 'dev'], 6, ['match', ['get', 'stage'], 'approved', 10, 6 + p * 10]]);
        pulseRaf = requestAnimationFrame(tick);
      };
      pulseRaf = requestAnimationFrame(tick);
    } else if (pulseRaf) {
      cancelAnimationFrame(pulseRaf); pulseRaf = 0;
    }
  }

  // Hover tooltip on footprints & business points
  const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14 });
  for (const layer of ['ll-plate', 'll-tower']) {
    map.on('mousemove', layer, e => {
      const a = byId.get(e.features[0].properties.id); if (!a) return;
      map.getCanvas().style.cursor = 'pointer';
      tip.setLngLat(e.lngLat).setHTML(cb.tip(a)).addTo(map);
      cb.hover(a.id, true);
    });
    map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = ''; tip.remove(); cb.hover(null, false); });
    map.on('click', layer, e => cb.pick(e.features[0].properties.id));
  }
  map.on('click', 'biz-clusters', async e => {
    const f = e.features[0];
    const zoom = await map.getSource('biz').getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(17.5, zoom + 0.5), duration: reduced ? 0 : 600 });
  });
  map.on('mouseenter', 'biz-clusters', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'biz-clusters', () => { map.getCanvas().style.cursor = ''; });
  map.on('mousemove', 'biz-points', e => {
    const a = byId.get(e.features[0].properties.id); if (!a) return;
    map.getCanvas().style.cursor = 'pointer';
    tip.setLngLat(e.features[0].geometry.coordinates).setHTML(cb.tip(a)).addTo(map);
    cb.hover(a.id, true);
  });
  map.on('mouseleave', 'biz-points', () => { map.getCanvas().style.cursor = ''; tip.remove(); cb.hover(null, false); });
  map.on('click', 'biz-points', e => cb.pick(e.features[0].properties.id));

  return {
    intro() { map.jumpTo(home()); },
    hover(id) { markers.forEach(({ el }, key) => el.classList.toggle('is-hover', key === id)); },
    select(a, { fly, detailWidth }) {
      fc.features.forEach(f => map.setFeatureState({ source: 'll', id: f.id }, { active: f.properties.id === a.id }));
      markers.forEach(({ el }, key) => el.classList.toggle('is-active', key === a.id));
      map.setFilter('biz-active', ['==', ['get', 'id'], a.layer === 'biz' ? a.id : '']);
      if (a.layer === 'biz') { fadePaint('rings', 'line-opacity', 0); fadePaint('ring-labels', 'text-opacity', 0); compareBuildings(null); }
      else { showRings(a); compareBuildings(a); }
      if (fly && a.center) {
        const padding = phone() ? { top: 70, bottom: Math.round(cb.cover()) + 10, left: 20, right: 20 } : { top: 80, bottom: 60, left: document.querySelector('.panel').offsetWidth + 40, right: detailWidth + 60 };
        const cam = { center: a.center, zoom: a.layer === 'biz' ? 17.2 : (a.stories && a.stories > 14 ? 16.6 : 17.1), pitch: a.layer === 'biz' ? 45 : 62, bearing: map.getBearing() - 18, padding };
        reduced ? map.jumpTo(cam) : map.flyTo({ ...cam, duration: 1800, curve: 1.5, essential: true });
      }
    },
    clear({ fly: goHome = true } = {}) {
      fc.features.forEach(f => map.setFeatureState({ source: 'll', id: f.id }, { active: false }));
      markers.forEach(({ el }) => el.classList.remove('is-active'));
      map.setFilter('biz-active', ['==', ['get', 'id'], '']);
      fadePaint('rings', 'line-opacity', 0); fadePaint('ring-labels', 'text-opacity', 0); compareBuildings(null);
      if (goHome) { const cam = home(); reduced ? map.jumpTo(cam) : map.flyTo({ ...cam, duration: 2000, curve: 1.4 }); }
    },
    overlays(on) { for (const [k, ids] of Object.entries(OVMAP)) for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on.includes(k) ? 'visible' : 'none'); },
    // Keyboard flying: forward/right in screen pixels per second, turn in degrees per second.
    move({ forward, right, turn, up }, dt, fast) {
      map.stop();
      const k = (fast ? 2.6 : 1) * dt, len = Math.hypot(forward, right), n = len > 1 ? 1 / len : 1;
      if (forward || right) map.panBy([right * n * 520 * k, -forward * n * 520 * k], { duration: 0 });
      if (turn) map.setBearing(map.getBearing() + turn * 70 * k);
      if (up) map.setZoom(map.getZoom() - up * 1.1 * k);
    },
    flood(on) { for (const id of ['flood-zones', 'flood-tidal', 'flood-tidal-line']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); },
    filter(f) {
      markers.forEach(({ el }) => { const hide = !matches({ id: el.dataset.id, layer: el.dataset.layer, stage: el.dataset.stage }, f); el.classList.toggle('is-dim', hide); el.parentElement.style.display = hide ? 'none' : ''; });
      const expr = filterExpr(f);
      for (const id of ['ll-glow', 'll-plate', 'll-line']) map.setFilter(id, expr);
      map.setFilter('ll-tower', ['all', ['==', ['get', 'stage'], 'approved'], ['>', ['get', 'h'], 0], expr]);
      setPulse(f.layers.includes('ll'));
      const showBiz = f.layers.includes('biz');
      for (const id of BIZ_LAYERS) map.setLayoutProperty(id, 'visibility', showBiz ? 'visible' : 'none');
      if (showBiz) map.getSource('biz').setData(bizGeoJson(bizAll.filter(a => matches(a, f))));
    }
  };
}

async function main() {
  const get = (f, fallback) => fetch(`../data/${f}`).then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).catch(() => fallback);
  let bizLoadError = false;
  const loadBiz = () => fetch('../data/businesses.json').then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
  const [data, dev, flood, cityRaw, around, strData, bizDataInit] = await Promise.all([
    get('live-local.json', { applications: [], parcels: { features: [] }, generatedAt: new Date().toISOString() }),
    get('development.json', { projects: [], parcels: { features: [] } }),
    get('flood.json', null),
    get('city-projects.json', { items: [] }),
    get('around.json', null),
    get('str.json', null),
    loadBiz().catch(() => { bizLoadError = true; return null; })
  ]);
  let bizData = bizDataInit;
  const ll = data.applications.map(a => ({ ...a, layer: 'll' }));
  const devApps = dev.projects.map(p => ({ ...p, layer: 'dev', number: p.id }));
  const seenCity = new Set();
  const city = cityRaw.items.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && !seenCity.has(p.projectNumber + p.title) && seenCity.add(p.projectNumber + p.title))
    .map(p => ({ ...p, layer: 'city', id: 'CIP-' + p.id, number: p.projectNumber, location: p.title, stage: phaseOf(p.phase), center: [p.lng, p.lat], sites: [] }));
  const mid = g => { const c = g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' ? g.coordinates.flat() : g.type === 'Point' ? [g.coordinates] : (g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0]); return c[Math.floor(c.length / 2)]; };
  const seenPermit = new Set();
  const roads = (around?.closures.features || []).filter(f => !seenPermit.has(f.properties.permit) && seenPermit.add(f.properties.permit)).map((f, i) => ({ ...f.properties, layer: 'road', id: 'ROW-' + (f.properties.permit || i), number: f.properties.permit, location: f.properties.address || f.properties.permit, stage: (f.properties.expires || '') >= TODAY ? 'open' : 'past', center: mid(f.geometry), sites: [] }))
    .sort((a, b) => (a.stage === b.stage ? (b.expires || '').localeCompare(a.expires || '') : a.stage === 'open' ? -1 : 1));
  const parks = (around?.parks.features || []).map((f, i) => ({ ...f.properties, layer: 'park', id: 'PARK-' + i, location: f.properties.name, stage: 'park', sites: [] })).sort((a, b) => (b.acres || 0) - (a.acres || 0));
  const rentals = (strData?.buildings || []).map(b => ({ ...b, layer: 'str', location: b.address, stage: 'str', sites: [] }));
  const businesses = (bizData?.businesses || []).map(b => ({ ...b, layer: 'biz', location: b.name, stage: b.featured ? 'featured' : b.isNew ? 'new' : b.isStaple ? 'staple' : 'open', sites: [] }));
  // Group co-located storefronts by canonical street address (never mixing neighboring street numbers).
  const bizByAddr = new Map();
  const baseAddrKey = addr => String(addr || '').toUpperCase()
    .replace(/#.*$/, '')
    .replace(/\b(STE|SUITE|UNIT|APT|APARTMENT|PH|FL|FLOOR|RM|ROOM|CU|LBBY|LOBBY|BLDG|PMB)\b.*$/i, '')
    .replace(/\b(\d+)(?:ST|ND|RD|TH)\b/g, '$1')
    .replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const b of businesses) {
    const k = baseAddrKey(b.address);
    if (!k) continue;
    if (!bizByAddr.has(k)) bizByAddr.set(k, []);
    bizByAddr.get(k).push(b);
  }
  const apps = [...ll, ...devApps, ...city, ...roads, ...parks, ...rentals, ...businesses];
  for (const a of apps) SEARCH.set(a.id, searchText(a));
  // Only the flood view and individual detail panels need spatial lookups.
  function risk(a) {
    if (a.flood === undefined) a.flood = floodFor(a, flood);
    return a.flood;
  }
  data.parcels = { type: 'FeatureCollection', features: [
    ...data.parcels.features.map(f => ({ ...f, properties: { ...f.properties, layer: 'll' } })),
    ...dev.parcels.features.map(f => ({ ...f, properties: { ...f.properties, layer: 'dev', stories: f.properties.stage === 'approved' ? f.properties.stories : null } }))
  ] };
  const byId = new Map(apps.map(a => [a.id, a]));

  // Numbers used across views
  const llApproved = ll.filter(a => a.stage === 'approved');
  const devApproved = devApps.filter(a => a.stage === 'approved');
  const tallestLL = Math.max(0, ...llApproved.map(a => a.stories || 0));
  const tallestDev = Math.max(0, ...devApproved.map(a => a.stories || 0));
  const bizNewCount = businesses.filter(b => b.isNew).length;
  const bizStapleCount = businesses.filter(b => b.isStaple).length;
  const bizFeaturedCount = businesses.filter(b => b.featured).length;
  const nearFrequent = () => apps.filter(a => a.layer !== 'city' && a.layer !== 'biz' && risk(a)?.spot?.freq === 'Frequently').length;
  const tidal = flood?.tidal.features || [];
  const freqCount = q => tidal.filter(f => f.properties.freq === q).length;
  const byPhase = ph => city.filter(a => a.stage === ph).length;

  const stat = (k, n, unit = '') => `<div><dt>${esc(k)}</dt><dd>${n}${unit ? `<small> ${esc(unit)}</small>` : ''}</dd></div>`;
  const VIEWS = {
    overview: {
      layers: ['ll', 'dev', 'city'], flood: false,
      head: () => `<h1><span class="accent-mint">${L('Miami Beach,', 'Miami Beach,')}</span> ${L('mapped.', 'en un mapa.')}</h1>
        <p class="lead">${L("What developers are building, what the City is building, and where it floods. Every point comes from public City and County records. Pick a view, or click anything on the map.", 'Lo que construyen los desarrolladores, lo que construye la Ciudad y dónde se inunda. Cada punto viene de registros públicos de la Ciudad y el Condado. Elige una vista o haz clic en el mapa.')}</p>
        <dl class="stats">${stat(L('Development projects', 'Proyectos de desarrollo'), ll.length + devApps.length)}${stat(L('City projects', 'Proyectos de la Ciudad'), city.length)}${stat(L('Tidal flooding spots', 'Puntos de inundación'), tidal.length)}</dl>`
    },
    businesses: {
      layers: ['biz'], flood: false,
      head: () => `<h1>${esc(bizLoadError ? L('Local businesses.', 'Negocios locales.') : `${num(businesses.length) || '0'} ${L('local businesses.', 'negocios locales.')}`)} <span class="accent-gold">${L('In Miami Beach.', 'En Miami Beach.')}</span></h1>
        <p class="lead">${L("Active Miami Beach storefronts from public license records. Home businesses, residential units and owner contacts are excluded.", 'Locales activos en Miami Beach según licencias públicas. Se excluyen negocios en casa, unidades residenciales y datos personales.')}</p>
        <dl class="stats">${stat(L('Storefronts', 'Locales'), bizLoadError ? '—' : (num(businesses.length) || 0))}${stat(L('Last 12 mo', 'Últimos 12 m'), bizLoadError ? '—' : (num(bizNewCount) || 0))}${stat(L('10+ yr staples', '10+ años'), bizLoadError ? '—' : (num(bizStapleCount) || 0))}</dl>`
    },
    development: {
      layers: ['ll', 'dev'], flood: false,
      head: () => `<h1>${ll.length + devApps.length} ${L('development projects.', 'proyectos de desarrollo.')} <span class="accent-warm">${L('Since 2023.', 'Desde 2023.')}</span></h1>
        <p class="lead">${L("New buildings, major renovations and rezonings before the City's Design Review, Historic Preservation and Planning boards, plus every Live Local Act application. Approved projects with a known height rise in 3D.", 'Edificios nuevos, grandes renovaciones y cambios de zonificación ante las juntas de la Ciudad, más cada solicitud de la Ley Live Local. Los proyectos aprobados con altura conocida se elevan en 3D.')}</p>
        <dl class="stats">${stat(L('Approved', 'Aprobados'), llApproved.length + devApproved.length)}${stat(L('Under review', 'En revisión'), ll.length + devApps.length - llApproved.length - devApproved.length)}${stat(L('Tallest approved', 'Más alto aprobado'), Math.max(tallestLL, tallestDev), L('stories', 'pisos'))}</dl>`
    },
    livelocal: {
      layers: ['ll'], flood: false,
      head: () => `<h1>${ll.length} ${L('Live Local projects.', 'proyectos Live Local.')} <span class="accent">${L('No public hearing required.', 'Sin audiencia pública.')}</span></h1>
        <p class="lead">${L("Florida's Live Local Act lets developers build apartments on commercial land at the city's highest allowed density and up to the tallest height allowed within a mile, if at least 40% of the rental units are affordable. In Miami Beach, the Planning Director approves these plans administratively, without a public hearing or Commission vote.", 'La Ley Live Local de Florida permite construir apartamentos en terrenos comerciales con la mayor densidad permitida en la ciudad y hasta la altura máxima permitida en un radio de una milla, si al menos el 40% de las unidades de alquiler son asequibles. En Miami Beach, el Director de Planificación aprueba estos planes de forma administrativa, sin audiencia pública ni votación de la Comisión.')}</p>
        <dl class="stats">${stat(L('Approved', 'Aprobados'), llApproved.length)}${stat(L('Under review', 'En revisión'), ll.length - llApproved.length)}${stat(L('Tallest approved', 'Más alto aprobado'), tallestLL, L('stories', 'pisos'))}</dl>`
    },
    city: {
      layers: ['city'], flood: false,
      head: () => `<h1>${city.length} ${L('City projects.', 'proyectos de la Ciudad.')} <span class="accent-blue">${L('Your tax dollars at work.', 'Tus impuestos en acción.')}</span></h1>
        <p class="lead">${L("Streets, drainage, parks and buildings the City itself is planning, designing or building, from the City's capital project map.", 'Calles, drenaje, parques y edificios que la propia Ciudad planifica, diseña o construye, según el mapa de proyectos de capital de la Ciudad.')}</p>
        <dl class="stats">${stat(L('Planning', 'Planificación'), byPhase('plan'))}${stat(L('Design', 'Diseño'), byPhase('design'))}${stat(L('Construction', 'Construcción'), byPhase('build'))}</dl>`
    },
    around: {
      layers: ['road'], flood: false, overlays: ['trolley', 'bikeways', 'closures'],
      head: () => `<h1>${L('Getting around.', 'Cómo moverse.')} <span class="accent-orange">${L('Closures, trolley & bike lanes.', 'Cierres, trolley y ciclovías.')}</span></h1>
        <p class="lead">${L("Street and lane closure permits the City lists as active, plus the free trolley routes and stops and the City's bike lanes.", 'Permisos de cierre de calles y carriles que la Ciudad lista como activos, más las rutas y paradas del trolley gratuito y los carriles de bicicleta.')}</p>
        <dl class="stats">${stat(L('Closure permits listed active', 'Permisos de cierre activos'), roads.length)}${stat(L('Trolley stops', 'Paradas de trolley'), around?.trolleyStops.features.length || 0)}${stat(L('Bike lane segments', 'Tramos de ciclovía'), around?.bikeways.features.length || 0)}</dl>`
    },
    parks: {
      layers: ['park'], flood: false, overlays: ['parks', 'beaches', 'trolley'],
      head: () => `<h1>${L('Parks & beaches.', 'Parques y playas.')}</h1>
        <p class="lead">${L("Every City park, with the beach, and the trolley that gets you there. For today's flags, surf and water temperature, see the City's Ocean Rescue page linked in any park.", 'Cada parque de la Ciudad, la playa y el trolley para llegar. Para las banderas, el oleaje y la temperatura del agua de hoy, ve la página de Ocean Rescue de la Ciudad en cualquier parque.')}</p>
        <dl class="stats">${stat(L('Parks', 'Parques'), parks.length)}${stat(L('Acres of parks', 'Acres de parques'), Math.round(parks.reduce((n, p) => n + (p.acres || 0), 0)))}${stat(L('Trolley routes', 'Rutas de trolley'), around?.trolleyRoutes.features.length || 0)}</dl>`
    },
    str: {
      layers: ['str'], flood: false, overlays: ['str'],
      head: () => `<h1>${L('Short-term rentals.', 'Alquileres a corto plazo.')} <span class="accent-purple">${L('Building by building.', 'Edificio por edificio.')}</span></h1>
        <p class="lead">${L("Units the City has approved for short-term rental with a Certificate of Use, counted by building. A certificate doesn't prove a unit is being rented, and units and owners aren't shown.", 'Unidades que la Ciudad aprobó para alquiler a corto plazo con un Certificado de Uso, contadas por edificio. Un certificado no prueba que la unidad se esté alquilando, y no se muestran unidades ni propietarios.')}</p>
        <dl class="stats">${stat(L('Licensed units', 'Unidades con licencia'), strData?.counts.licensed || 0)}${stat(L('Pending', 'Pendientes'), strData?.counts.pending || 0)}${stat(L('Buildings', 'Edificios'), rentals.length)}</dl>`
    },
    flood: {
      layers: ['ll', 'dev'], flood: true,
      head: () => `<h1>${L('Where Miami Beach floods.', 'Dónde se inunda Miami Beach.')} <span class="accent-tide">${L("And what's going up there.", 'Y qué se construye allí.')}</span></h1>
        <p class="lead">${L("FEMA flood zones and the City's own map of tidal flooding spots, with every development project on top. Open any project to see its flood zone and the nearest flooding spot.", 'Las zonas de inundación de FEMA y el mapa de la Ciudad de puntos de inundación por marea, con cada proyecto de desarrollo encima. Abre cualquier proyecto para ver su zona y el punto de inundación más cercano.')}</p>
        <dl class="stats">${stat(L('Flood often', 'Se inundan a menudo'), freqCount('Frequently'))}${stat(L('Sometimes', 'A veces'), freqCount('Occasionally'))}${stat(L('Projects near frequent flooding', 'Proyectos cerca de inundación frecuente'), nearFrequent())}</dl>`
    }
  };
  const LEGEND = {
    ll: () => `<span><i class="sw approved"></i>${L('Live Local approved', 'Live Local aprobado')}</span><span><i class="sw review"></i>${L('Live Local under review', 'Live Local en revisión')}</span>`,
    dev: () => `<span><i class="sw dev"></i>${L('Other development', 'Otros proyectos')}</span>`,
    city: () => `<span><i class="sw city"></i>${L('City projects', 'Proyectos de la Ciudad')}</span>`,
    road: () => `<span><i class="sw road"></i>${L('Closure permits', 'Permisos de cierre')}</span><span><i class="sw trolley"></i>${L('Trolley', 'Trolley')}</span><span><i class="sw bike"></i>${L('Bike lanes', 'Ciclovías')}</span>`,
    park: () => `<span><i class="sw park"></i>${L('Parks', 'Parques')}</span><span><i class="sw beach"></i>${L('Beach', 'Playa')}</span><span><i class="sw trolley"></i>${L('Trolley', 'Trolley')}</span>`,
    str: () => `<span><i class="sw str"></i>${L('Buildings with licensed short-term rentals', 'Edificios con alquileres con licencia')}</span>`,
    biz: () => `<span><i class="sw biz"></i>${L('Storefronts', 'Locales')}</span><span><i class="sw biz-new"></i>${L('Last 12 mo', 'Últimos 12 meses')}</span>${bizFeaturedCount ? `<span><i class="sw biz-featured"></i>${L('Spotlight', 'Destacado')}</span>` : ''}`
  };

  const state = { view: 'overview', layers: VIEWS.overview.layers, review: false, flood: false, q: '', tokens: [], query: '', bizFilter: 'all', bizCat: 'all', bizArea: 'all', bizLimit: 80 };
  const params = new URLSearchParams(location.search);
  const pView = params.get('view');
  if (pView && Object.hasOwn(VIEWS, pView)) state.view = pView;
  const pFilter = params.get('filter');
  if (pFilter === 'new' || pFilter === 'staple' || (pFilter === 'featured' && bizFeaturedCount > 0)) state.bizFilter = pFilter;
  const pCat = params.get('cat');
  if (pCat && Object.hasOwn(BIZ_CATS, pCat)) state.bizCat = pCat;
  const pArea = params.get('area');
  if (pArea && Object.hasOwn(BIZ_AREAS, pArea)) state.bizArea = pArea;
  const searchBox = document.querySelector('[data-search]');
  const bizFilterBar = document.querySelector('[data-biz-filters]');
  const setQuery = text => { state.query = text; state.q = fold(text); state.tokens = state.q ? state.q.split(' ') : []; };
  const searchLabel = () => {
    const t = state.view === 'businesses'
      ? L('Search business, street or area', 'Buscar negocio, calle o zona')
      : L('Search address, owner or case number', 'Buscar dirección, propietario o número de caso');
    searchBox.placeholder = t; searchBox.setAttribute('aria-label', t);
    document.querySelector('[data-filters-group]')?.setAttribute('aria-label', L('Options', 'Opciones'));
  };
  if (params.get('q')) { searchBox.value = params.get('q'); setQuery(params.get('q')); }

  let bizChipsLang = null;
  function renderBizFilters() {
    const show = state.layers.includes('biz');
    bizFilterBar.hidden = !show;
    if (!show) return;
    const langNow = es() ? 'es' : 'en';
    // Build chips only on first show or language change; otherwise toggle pressed state in place so keyboard focus stays intact.
    if (bizChipsLang !== langNow || !bizFilterBar.children.length) {
      bizChipsLang = langNow;
      const highlightChips = [
        ...(bizFeaturedCount ? [['featured', `<span class="dot biz-featured" aria-hidden="true"></span>${esc(L('Spotlights', 'Destacados'))} (${bizFeaturedCount})`]] : []),
        ['new', `<span class="dot biz-new" aria-hidden="true"></span>${esc(L('New', 'Nuevos'))} (${bizNewCount})`],
        ['staple', `<span class="dot biz" aria-hidden="true"></span>${esc(L('10+ yrs', '10+ años'))} (${bizStapleCount})`]
      ];
      const areaChips = Object.entries(BIZ_AREAS).map(([k, [en, sp]]) => [k, L(en, sp)]);
      const catChips = [['all', L('All', 'Todos')], ...Object.entries(BIZ_CATS).map(([k, [en, sp, enShort, spShort]]) => [k, L(enShort || en, spShort || sp)])];
      bizFilterBar.innerHTML = `<div class="biz-row">${
        highlightChips.map(([k, label]) => `<button type="button" class="chip" data-biz-filter="${k}" aria-pressed="false">${label}</button>`).join('')
      }${
        areaChips.map(([k, label]) => `<button type="button" class="chip" data-biz-area="${k}" aria-pressed="false">${esc(label)}</button>`).join('')
      }</div><div class="biz-row">${
        catChips.map(([k, label]) => `<button type="button" class="chip" data-biz-cat="${k}" aria-pressed="false">${esc(label)}</button>`).join('')
      }</div>`;
    }
    bizFilterBar.querySelectorAll('[data-biz-filter]').forEach(el => {
      const on = state.bizFilter === el.dataset.bizFilter;
      el.classList.toggle('is-on', on); el.setAttribute('aria-pressed', String(on));
    });
    bizFilterBar.querySelectorAll('[data-biz-area]').forEach(el => {
      const on = state.bizArea === el.dataset.bizArea;
      el.classList.toggle('is-on', on); el.setAttribute('aria-pressed', String(on));
    });
    bizFilterBar.querySelectorAll('[data-biz-cat]').forEach(el => {
      const on = state.bizCat === el.dataset.bizCat;
      el.classList.toggle('is-on', on); el.setAttribute('aria-pressed', String(on));
    });
  }

  const llOrder = [...ll].sort((a, b) => (a.stage === b.stage ? (b.stories || 0) - (a.stories || 0) || (b.filed || '').localeCompare(a.filed || '') : a.stage === 'approved' ? -1 : 1));
  const cityOrder = [...city].sort((a, b) => ['build', 'design', 'plan'].indexOf(a.stage) - ['build', 'design', 'plan'].indexOf(b.stage) || a.location.localeCompare(b.location));
  const head = (layer, title, sub) => `<li class="list-head" data-layer="${layer}"><span>${esc(title)}</span><small>${esc(sub)}</small></li>`;
  function renderList() {
    const f = state;
    const parts = [];
    const vis = xs => xs.filter(a => matches(a, f));
    if (f.layers.includes('ll') && vis(llOrder).length) parts.push(head('ll', L('Live Local Act', 'Ley Live Local'), L(`${vis(llOrder).length} application${vis(llOrder).length === 1 ? '' : 's'}`, `${vis(llOrder).length} solicitud${vis(llOrder).length === 1 ? '' : 'es'}`)), ...vis(llOrder).map(card));
    if (f.layers.includes('dev') && vis(devApps).length) parts.push(head('dev', L('Development since 2023', 'Desarrollo desde 2023'), L(`${vis(devApps).length} project${vis(devApps).length === 1 ? '' : 's'} from the land use boards`, `${vis(devApps).length} proyecto${vis(devApps).length === 1 ? '' : 's'} de las juntas de uso de suelo`)), ...vis(devApps).map(card));
    if (f.layers.includes('city') && vis(cityOrder).length) parts.push(head('city', L('City projects', 'Proyectos de la Ciudad'), L(`${vis(cityOrder).length} in planning, design or construction`, `${vis(cityOrder).length} en planificación, diseño o construcción`)), ...vis(cityOrder).map(card));
    if (f.layers.includes('road') && vis(roads).length) parts.push(head('road', L('Street & lane closures', 'Cierres de calles y carriles'), L(`${vis(roads).length} permit${vis(roads).length === 1 ? '' : 's'} the City lists as active`, `${vis(roads).length} permiso${vis(roads).length === 1 ? '' : 's'} que la Ciudad lista como activo${vis(roads).length === 1 ? '' : 's'}`)), ...vis(roads).map(card));
    if (f.layers.includes('park') && vis(parks).length) parts.push(head('park', L('Parks', 'Parques'), L(`${vis(parks).length} park${vis(parks).length === 1 ? '' : 's'}, largest first`, `${vis(parks).length} parque${vis(parks).length === 1 ? '' : 's'}, de mayor a menor`)), ...vis(parks).map(card));
    if (f.layers.includes('str') && vis(rentals).length) parts.push(head('str', L('Buildings', 'Edificios'), L('Most licensed units first', 'Más unidades con licencia primero')), ...vis(rentals).map(card));
    if (f.layers.includes('biz')) {
      if (bizLoadError) {
        parts.push(`<li class="biz-error"><p>${esc(L('Local business records could not load right now. Other map views still work.', 'Los registros de negocios locales no pudieron cargar ahora. Las demás vistas del mapa siguen funcionando.'))}</p><button type="button" class="chip" data-biz-retry>${esc(L('Try again', 'Intentar de nuevo'))}</button></li>`);
      } else {
        const bizVis = vis(businesses).sort((a, b) => {
          if (a.featured !== b.featured) return a.featured ? -1 : 1;
          if (f.bizFilter === 'staple') return (a.since || '9').localeCompare(b.since || '9') || a.name.localeCompare(b.name);
          if (f.bizFilter === 'new') return (b.since || '').localeCompare(a.since || '') || a.name.localeCompare(b.name);
          if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
          return (b.since || '').localeCompare(a.since || '') || a.name.localeCompare(b.name);
        });
        if (bizVis.length) {
          const n = bizVis.length;
          const sub = f.bizFilter === 'staple' ? L(`${num(n)} storefront${n === 1 ? '' : 's'} · oldest first`, `${num(n)} local${n === 1 ? '' : 'es'} · más antiguos primero`)
            : f.bizFilter === 'new' ? L(`${num(n)} licensed in the last 12 months`, `${num(n)} con licencia en los últimos 12 meses`)
            : L(`${num(n)} active storefront${n === 1 ? '' : 's'}`, `${num(n)} local${n === 1 ? '' : 'es'} activo${n === 1 ? '' : 's'}`);
          const shown = bizVis.slice(0, f.bizLimit);
          parts.push(head('biz', L('Local businesses', 'Negocios locales'), sub), ...shown.map(card));
          if (bizVis.length > shown.length) {
            parts.push(`<li class="biz-more"><button type="button" data-biz-more>${esc(L(`Show more (${num(shown.length)} of ${num(bizVis.length)})`, `Mostrar más (${num(shown.length)} de ${num(bizVis.length)})`))}</button></li>`);
          }
          parts.push(`<li class="biz-cta"><p><strong>${esc(L('Own a local business?', '¿Tienes un negocio local?'))}</strong> ${esc(L('Ask to be spotlighted or update a listing.', 'Pide destacarlo o actualizar tus datos.'))}</p><a href="${esc(BIZ_MAIL())}">${esc(L('Get featured →', 'Destacar →'))}</a></li>`);
        }
      }
    }
    if (!parts.length && (state.q || state.layers.includes('biz'))) parts.push(`<li class="empty"><p>${esc(state.q ? L(`Nothing in this view matches “${state.query.trim()}”.`, `Nada en esta vista coincide con “${state.query.trim()}”.`) : L('No local businesses match these filters.', 'Ningún negocio local coincide con estos filtros.'))}</p><button type="button" class="chip" data-clear-search>${esc(state.q ? L('Clear search', 'Borrar búsqueda') : L('Reset filters', 'Restablecer filtros'))}</button></li>`);
    listEl.innerHTML = parts.join('');
    if (active) listEl.querySelector(`.card[data-id="${CSS.escape(active)}"]`)?.classList.add('is-active');
  }
  const viewHead = document.querySelector('.view-head');
  const legend = document.querySelector('.legend');
  function renderFooterLang() {
    const srcEl = document.querySelector('[data-sources-copy]');
    const wrongEl = document.querySelector('[data-wrong-copy]');
    if (srcEl) {
      srcEl.innerHTML = es()
        ? `<strong>Fuentes.</strong> Todos registros públicos: las listas <a href="https://www.miamibeachfl.gov/city-hall/planning/approved-live-local-act-applications/">aprobadas</a> y <a href="https://www.miamibeachfl.gov/city-hall/planning/live-local-act-applications-under-review/">en revisión</a> de Live Local de la Ciudad de Miami Beach; expedientes desde 2023 en <a href="https://energovcss.miamibeachfl.gov/EnerGovProd/SelfService">Civic Access</a>; proyectos de capital, parcelas, zonas FEMA y mapa de mareas; alturas LiDAR y parques del Condado Miami-Dade; cierres viales, trolley, ciclovías y alquileres a corto plazo por edificio; y el <a href="https://gisweb.miamidade.gov/businesstracker/">Business Tracker del Condado</a> y el <a href="https://apps.miamibeachfl.gov/businessdirectory/">Directorio de Negocios de Miami Beach</a> (solo locales comerciales activos; se excluyen negocios en casa, unidades residenciales y datos personales).`
        : `<strong>Sources.</strong> All public records: the City of Miami Beach's <a href="https://www.miamibeachfl.gov/city-hall/planning/approved-live-local-act-applications/">approved</a> and <a href="https://www.miamibeachfl.gov/city-hall/planning/live-local-act-applications-under-review/">under review</a> Live Local lists and signed orders; Design Review, Historic Preservation and Planning Board cases filed since 2023 in <a href="https://energovcss.miamibeachfl.gov/EnerGovProd/SelfService">Civic Access</a> (new buildings, major renovations and rezonings; single-family homes left out); the City's capital project map, parcel map, FEMA flood zones and tidal flooding map; Miami-Dade County LiDAR building heights; the City's lane closure, trolley and bike lane maps; Miami-Dade County park and beach boundaries; the City's short-term rental Certificates of Use (counted by building only); and the <a href="https://gisweb.miamidade.gov/businesstracker/">Miami-Dade County Business Tracker</a> and <a href="https://apps.miamibeachfl.gov/businessdirectory/">City of Miami Beach Business Directory</a> (active public storefronts only; home businesses, residential units and personal contact details are excluded).`;
    }
    if (wrongEl) {
      wrongEl.innerHTML = es()
        ? `¿Ves algo incorrecto? <a href="../about/">Avisa a la oficina de David</a>.`
        : `See something wrong? <a href="../about/">Tell David's office</a>.`;
    }
    const keysEl = document.querySelector('.keys-hint');
    if (keysEl) {
      keysEl.innerHTML = es()
        ? `<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> mover · <kbd>Q</kbd><kbd>E</kbd> girar · <kbd>R</kbd><kbd>F</kbd> subir / bajar · <kbd>Shift</kbd> más rápido`
        : `<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Q</kbd><kbd>E</kbd> turn · <kbd>R</kbd><kbd>F</kbd> up / down · <kbd>Shift</kbd> faster`;
    }
  }
  function renderHead() {
    app.dataset.view = state.view;
    viewHead.classList.remove('is-in'); void viewHead.offsetWidth;
    viewHead.innerHTML = VIEWS[state.view].head();
    viewHead.classList.add('is-in');
    legend.innerHTML = state.layers.map(l => LEGEND[l]()).join('');
    document.querySelector('[data-review]').hidden = !state.layers.some(l => l === 'll' || l === 'dev');
    if (state.view === 'city' && state.review) document.querySelector('[data-review]').click();
    renderBizFilters();
    searchLabel();
    renderFooterLang();
    updated();
  }
  const updated = () => {
    const iso = (state.view === 'businesses' && bizData?.generatedAt ? bizData.generatedAt : data.generatedAt).slice(0, 10);
    document.querySelector('[data-updated]').textContent = L(`Updated ${date(iso)}.`, `Actualizado: ${date(iso)}.`);
  };

  let active = null;
  const cb = { pick: id => select(id), hover: (id, on) => hover(id, on), tip: a => a.layer === 'city'
      ? `<div class="tip">${esc(a.location)}<small>${esc(L('City project', 'Proyecto de la Ciudad'))} · ${esc(L(...PHASE[a.stage]))}</small></div>`
      : a.layer === 'road' ? `<div class="tip">${esc(a.location)}<small>${esc(a.kind)}</small></div>`
      : a.layer === 'park' ? `<div class="tip">${esc(a.location)}<small>${esc(L('Park', 'Parque'))}</small></div>`
      : a.layer === 'str' ? `<div class="tip">${esc(a.location)}<small>${esc(L(`${a.licensed} licensed short-term rental units`, `${a.licensed} unidades con licencia`))}</small></div>`
      : a.layer === 'biz' ? `<div class="tip">${esc(a.name)}<small>${esc([a.neighborhood || a.area, a.isNew ? L('Last 12 mo', 'Últimos 12 m') : a.years >= 10 ? L(`${a.years} yrs in MB`, `${a.years} años en MB`) : bizSubLabel(a)].filter(Boolean).join(' · '))}</small></div>`
      : `<div class="tip">${esc(title(a.location))}<small>${a.stories ? a.stories + L(' stories · ', ' pisos · ') : ''}${a.stage === 'approved' ? L('Approved', 'Aprobado') : L('Under review', 'En revisión')}${a.layer === 'dev' ? ' · ' + L(...KIND[a.kind]) : ' · Live Local'}</small></div>`,
    L, title, esc, reduced, phone, matches, flood, cover: () => coverPx(),
    overlays: around ? { parks: around.parks, beaches: around.beaches, bikeways: around.bikeways, trolleyRoutes: around.trolleyRoutes, closures: around.closures, str: strData?.parcels } : {} };

  // Phones: the map fills the screen and the panel peeks up from the bottom (title + view tabs).
  // Swipe up anywhere on it to open the list over the whole page; swipe down (from the top of the list) to put it back.
  const panel = document.querySelector('.panel');
  const panelScroll = panel.querySelector('.panel-scroll');
  const handle = panel.querySelector('.sheet-handle');
  const sheet = { snap: 'peek', before: null };
  const probe = Object.assign(document.createElement('div'), { style: 'position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom)' });
  document.body.appendChild(probe);
  const safeBottom = () => parseFloat(getComputedStyle(probe).paddingBottom) || 0;
  const snapPx = name => {
    if (name === 'full') return app.clientHeight;
    const tabs = panel.querySelector('.views');
    return Math.round(tabs.offsetTop + tabs.offsetHeight + 12 + safeBottom());
  };
  function coverPx() {
    if (!phone()) return 0;
    if (active && !detail.hidden) return Math.max(detail.offsetHeight, snapPx('peek'));
    return snapPx(sheet.snap);
  }
  const setCover = () => app.style.setProperty('--cover', coverPx() + 'px');
  const topbar = document.querySelector('.topbar');
  const mapEl = document.getElementById('map');
  function setSheet(name) {
    sheet.snap = name;
    if (!phone()) { panel.style.removeProperty('--sheet-h'); panel.classList.remove('is-peek'); delete app.dataset.sheet; app.style.removeProperty('--cover'); if (topbar) topbar.inert = false; if (mapEl) mapEl.inert = false; return; }
    if (name === 'peek') panelScroll.scrollTop = 0;
    panel.classList.toggle('is-peek', name === 'peek');
    app.dataset.sheet = name;
    if (topbar) topbar.inert = name === 'full';
    if (mapEl) mapEl.inert = name === 'full';
    panel.style.setProperty('--sheet-h', snapPx(name) + 'px');
    handle.setAttribute('aria-expanded', String(name === 'full'));
    handle.setAttribute('aria-label', name === 'full' ? L('Back to the map', 'Volver al mapa') : L('Open the list', 'Abrir la lista'));
    setCover();
  }
  // One drag model for touch and mouse. A drag starts once a gesture is clearly vertical:
  // on the peeking sheet any vertical swipe drags it; on the open sheet the list scrolls, unless you pull down from its top.
  let drag = null, justDragged = false;
  const begin = (x, y) => { drag = { x, y, h: panel.offsetHeight, lastY: y, lastT: performance.now(), v: 0, mode: null }; };
  function move(x, y, ev) {
    if (!drag) return;
    const dx = x - drag.x, dy = drag.y - y; // dy > 0: finger moving up
    if (!drag.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy)) { drag.mode = 'x'; return; }
      drag.mode = sheet.snap !== 'full' || (dy < 0 && panelScroll.scrollTop <= 0) ? 'drag' : 'scroll';
      if (drag.mode === 'drag') { panel.classList.add('is-dragging'); panel.classList.remove('is-peek'); drag.y = y; drag.lastY = y; }
    }
    if (drag.mode !== 'drag') return;
    if (ev.cancelable) ev.preventDefault();
    const now = performance.now();
    drag.v = (drag.lastY - y) / Math.max(1, now - drag.lastT); drag.lastY = y; drag.lastT = now;
    panel.style.setProperty('--sheet-h', Math.max(snapPx('peek') - 24, Math.min(snapPx('full'), drag.h + (drag.y - y))) + 'px');
  }
  function end() {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.mode !== 'drag') return;
    panel.classList.remove('is-dragging');
    justDragged = true; setTimeout(() => (justDragged = false), 350);
    const h = panel.offsetHeight + d.v * 220; // a flick carries it the rest of the way
    setSheet(h > (snapPx('peek') + snapPx('full')) / 2 ? 'full' : 'peek');
  }
  panel.addEventListener('touchstart', e => { if (phone() && e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  panel.addEventListener('touchmove', e => move(e.touches[0].clientX, e.touches[0].clientY, e), { passive: false });
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', end);
  panel.addEventListener('pointerdown', e => { if (phone() && e.pointerType === 'mouse' && e.button === 0) begin(e.clientX, e.clientY); });
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') move(e.clientX, e.clientY, e); });
  addEventListener('pointerup', e => { if (e.pointerType === 'mouse') end(); });
  panel.addEventListener('click', e => { if (justDragged) { e.preventDefault(); e.stopPropagation(); } }, true);
  handle.addEventListener('click', () => {
    if (active) close();
    setSheet(sheet.snap === 'full' ? 'peek' : 'full');
  });
  addEventListener('resize', () => setSheet(sheet.snap));
  setSheet('peek');

  // Engine: Google photorealistic 3D (Cesium) when a key is set and it loads; otherwise the stylized map.
  let engine = null;
  if (photoModule) {
    try { engine = await (await photoModule).create({ data, apps, byId, cb, key: KEY }); document.documentElement.dataset.engine = 'photo'; }
    catch (error) { console.warn('Photorealistic 3D unavailable, using the stylized map.', error); document.getElementById('map').innerHTML = ''; }
  }
  if (!engine) { engine = await flatEngine({ data, apps, byId, cb }); document.documentElement.dataset.engine = 'flat'; }

  function applyView(id, { push = true } = {}) {
    if (!Object.hasOwn(VIEWS, id)) return;
    state.view = id;
    state.layers = VIEWS[id].layers;
    if (active) {
      const cur = byId.get(active);
      if (!cur || !matches(cur, state)) close({ flyHome: false });
    }
    setFlood(VIEWS[id].flood);
    document.querySelectorAll('.view-tab').forEach(t => t.setAttribute('aria-pressed', t.dataset.view === id));
    renderHead(); renderList();
    engine.filter(state);
    engine.overlays?.(VIEWS[id].overlays || []);
    if (push) {
      const u = new URL(location.href);
      id === 'overview' ? u.searchParams.delete('view') : u.searchParams.set('view', id);
      if (id === 'businesses') {
        state.bizFilter !== 'all' ? u.searchParams.set('filter', state.bizFilter) : u.searchParams.delete('filter');
        state.bizCat !== 'all' ? u.searchParams.set('cat', state.bizCat) : u.searchParams.delete('cat');
        state.bizArea !== 'all' ? u.searchParams.set('area', state.bizArea) : u.searchParams.delete('area');
      } else {
        u.searchParams.delete('filter'); u.searchParams.delete('cat'); u.searchParams.delete('area');
      }
      history.replaceState(null, '', u);
    }
  }
  function setFlood(on) {
    state.flood = on;
    const b = document.querySelector('[data-flood]');
    b.setAttribute('aria-pressed', on); b.classList.toggle('is-on', on);
    document.querySelector('.flood-key').hidden = !on;
    engine.flood?.(on);
  }

  app.dataset.state = 'ready';
  applyView(state.view, { push: false });
  updated();
  engine.intro();

  function hover(id, on) {
    listEl.querySelectorAll('.card.is-hover').forEach(el => el.classList.remove('is-hover'));
    if (on && id) listEl.querySelector(`.card[data-id="${CSS.escape(id)}"]`)?.classList.add('is-hover');
    engine?.hover(on ? id : null);
  }
  let lastFocus = null;
  function select(id, { fly = true, focusHeading = false } = {}) {
    const a = byId.get(id); if (!a) return;
    if (!active && document.activeElement instanceof HTMLElement && document.activeElement !== document.body && !detail.contains(document.activeElement)) lastFocus = document.activeElement;
    if (!state.layers.includes(a.layer)) {
      applyView({ city: 'city', ll: 'livelocal', dev: 'development', road: 'around', park: 'parks', str: 'str', biz: 'businesses' }[a.layer]);
    }
    if (a.layer === 'biz' && !matches(a, state)) {
      state.bizFilter = 'all'; state.bizCat = 'all'; state.bizArea = 'all';
      if (state.q && !found(a.id, state)) {
        searchBox.value = ''; setQuery('');
        const u = new URL(location.href); u.searchParams.delete('q'); history.replaceState(null, '', u);
      }
      renderBizFilters(); renderList(); engine.filter(state); syncBizUrl();
    }
    active = id;
    listEl.querySelectorAll('.card').forEach(el => el.classList.toggle('is-active', el.dataset.id === id));
    risk(a);
    const coloc = a.layer === 'biz' ? (bizByAddr.get(baseAddrKey(a.address)) || []) : [];
    detailBody.innerHTML = detailHtml(a, coloc);
    detail.hidden = false; requestAnimationFrame(() => detail.classList.add('is-open'));
    detail.scrollTop = 0;
    app.classList.add('is-detail');
    if (phone()) { if (sheet.before === null) sheet.before = sheet.snap; setSheet('peek'); }
    if (!phone()) listEl.querySelector(`.card[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    history.replaceState(null, '', location.pathname + location.search + '#' + id);
    engine.select(a, { fly, detailWidth: detail.offsetWidth });
    if (focusHeading) detailBody.querySelector('#detail-title')?.focus({ preventScroll: true });
  }
  function close({ flyHome = true, restoreFocus = false } = {}) {
    active = null;
    detail.classList.remove('is-open');
    setTimeout(() => { if (!active) detail.hidden = true; }, 450);
    document.querySelectorAll('.card.is-active').forEach(el => el.classList.remove('is-active'));
    history.replaceState(null, '', location.pathname + location.search);
    app.classList.remove('is-detail');
    if (phone()) { setSheet(sheet.before || 'peek'); sheet.before = null; }
    engine.clear({ fly: flyHome });
    if (restoreFocus) {
      const fallback = phone() && sheet.snap === 'peek' ? handle : searchBox;
      const target = (lastFocus && lastFocus.isConnected && !lastFocus.closest('[hidden]')) ? lastFocus : fallback;
      target?.focus({ preventScroll: true });
    }
    lastFocus = null;
  }
  detail.querySelector('[data-close]').addEventListener('click', () => close({ restoreFocus: true }));
  detailBody.addEventListener('click', e => {
    const pick = e.target.closest('[data-pick-id]');
    if (pick) select(pick.dataset.pickId, { focusHeading: true });
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && active && document.activeElement !== searchBox) close({ restoreFocus: true }); });

  function pruneActiveAfterFilter() {
    if (!active) return;
    const cur = byId.get(active);
    if (cur && !matches(cur, state)) close({ flyHome: false });
  }
  listEl.addEventListener('click', e => {
    if (e.target.closest('[data-biz-retry]')) {
      location.reload();
      return;
    }
    if (e.target.closest('[data-clear-search]')) {
      searchBox.value = ''; state.bizFilter = 'all'; state.bizCat = 'all'; state.bizArea = 'all'; state.bizLimit = 80;
      renderBizFilters(); runSearch(); syncBizUrl(); searchBox.focus(); return;
    }
    if (e.target.closest('[data-biz-more]')) {
      const prevCount = listEl.querySelectorAll('.card').length;
      state.bizLimit += 80;
      renderList();
      const nextCard = listEl.querySelectorAll('.card')[prevCount];
      if (nextCard) nextCard.focus({ preventScroll: false });
      return;
    }
    const c = e.target.closest('.card'); if (c) select(c.dataset.id);
  });
  function syncBizUrl() {
    const u = new URL(location.href);
    state.view === 'businesses' && state.bizFilter !== 'all' ? u.searchParams.set('filter', state.bizFilter) : u.searchParams.delete('filter');
    state.view === 'businesses' && state.bizCat !== 'all' ? u.searchParams.set('cat', state.bizCat) : u.searchParams.delete('cat');
    state.view === 'businesses' && state.bizArea !== 'all' ? u.searchParams.set('area', state.bizArea) : u.searchParams.delete('area');
    history.replaceState(null, '', u);
  }
  bizFilterBar.addEventListener('click', e => {
    const fb = e.target.closest('[data-biz-filter]');
    if (fb) {
      state.bizFilter = state.bizFilter === fb.dataset.bizFilter ? 'all' : fb.dataset.bizFilter;
      state.bizLimit = 80;
      renderBizFilters(); renderList(); engine.filter(state); pruneActiveAfterFilter(); syncBizUrl(); return;
    }
    const ab = e.target.closest('[data-biz-area]');
    if (ab) {
      state.bizArea = state.bizArea === ab.dataset.bizArea ? 'all' : ab.dataset.bizArea;
      state.bizLimit = 80;
      renderBizFilters(); renderList(); engine.filter(state); pruneActiveAfterFilter(); syncBizUrl(); return;
    }
    const cbBtn = e.target.closest('[data-biz-cat]');
    if (cbBtn) {
      state.bizCat = cbBtn.dataset.bizCat; state.bizLimit = 80;
      renderBizFilters(); renderList(); engine.filter(state); pruneActiveAfterFilter(); syncBizUrl();
    }
  });
  // Search narrows the list and the map in every view; the text is kept in the URL (?q=) so a search can be shared.
  let searchTimer = 0;
  function runSearch() {
    setQuery(searchBox.value);
    state.bizLimit = 80;
    renderList(); engine.filter(state); pruneActiveAfterFilter();
    const u = new URL(location.href); state.q ? u.searchParams.set('q', state.query.trim()) : u.searchParams.delete('q'); history.replaceState(null, '', u);
  }
  searchBox.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 120); });
  searchBox.addEventListener('keydown', e => { if (e.key === 'Escape' && searchBox.value) { e.stopPropagation(); searchBox.value = ''; runSearch(); } });
  searchBox.addEventListener('focus', () => { if (phone() && sheet.snap !== 'full') setSheet('full'); });
  searchLabel();
  listEl.addEventListener('mouseover', e => { const c = e.target.closest('.card'); if (c) hover(c.dataset.id, true); });
  listEl.addEventListener('mouseleave', () => hover(null, false));

  document.querySelectorAll('.view-tab').forEach(t => t.addEventListener('click', () => {
    applyView(t.dataset.view);
    if (phone()) t.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }));
  const reviewBtn = document.querySelector('[data-review]');
  reviewBtn.addEventListener('click', () => {
    state.review = reviewBtn.getAttribute('aria-pressed') !== 'true';
    reviewBtn.setAttribute('aria-pressed', state.review); reviewBtn.classList.toggle('is-on', state.review);
    renderList(); engine.filter(state);
  });
  document.querySelector('[data-flood]').addEventListener('click', () => setFlood(!state.flood));

  // WASD move · Q/E turn (left/right) · R/F up and down · Shift faster. Ignored while typing.
  // Keys are read by physical position (e.code), so they work on any keyboard layout and with Shift held. Motion eases in
  // and out over about a tenth of a second instead of jumping to full speed, and diagonals aren't faster than straight.
  const held = new Set();
  const CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  const vel = { forward: 0, right: 0, turn: 0, up: 0 };
  let last = 0, looping = false, fast = false;
  const typing = () => /input|textarea|select/i.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
  const release = () => { held.clear(); fast = false; };
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    if (typing()) release();
    const has = k => held.has(k);
    const want = {
      forward: (has('KeyW') || has('ArrowUp') ? 1 : 0) - (has('KeyS') || has('ArrowDown') ? 1 : 0),
      right: (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0),
      turn: (has('KeyE') || has('ArrowRight') ? 1 : 0) - (has('KeyQ') || has('ArrowLeft') ? 1 : 0),
      up: (has('KeyR') ? 1 : 0) - (has('KeyF') ? 1 : 0)
    };
    const k = reduced ? 1 : 1 - Math.exp(-dt / 0.09);
    let moving = false;
    for (const axis in vel) {
      vel[axis] += (want[axis] - vel[axis]) * k;
      if (Math.abs(vel[axis]) < 0.01 && !want[axis]) vel[axis] = 0;
      if (vel[axis]) moving = true;
    }
    if (!moving && !held.size) { looping = false; document.documentElement.classList.remove('is-flying'); return; }
    if (dt > 0 && moving) engine.move?.(vel, dt, fast);
    requestAnimationFrame(loop);
  }
  addEventListener('keydown', e => {
    fast = e.shiftKey;
    // macOS never sends keyup for keys let go while Cmd is down, so a shortcut drops every held key instead of leaving one stuck.
    if (e.metaKey || e.ctrlKey || e.altKey) { release(); return; }
    if (typing() || !CODES.has(e.code)) return;
    if (e.code.startsWith('Arrow') && document.activeElement?.closest?.('.panel')) return;
    e.preventDefault();
    held.add(e.code);
    document.documentElement.classList.add('is-flying');
    if (!looping) { looping = true; last = performance.now(); requestAnimationFrame(loop); }
  });
  addEventListener('keyup', e => { fast = e.shiftKey; held.delete(e.code); if (e.key === 'Meta') release(); });
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  document.addEventListener('language:change', () => {
    renderHead(); renderList(); setSheet(sheet.snap); searchLabel();
    if (active) {
      const a = byId.get(active);
      const coloc = a?.layer === 'biz' ? (bizByAddr.get(baseAddrKey(a.address)) || []) : [];
      detailBody.innerHTML = detailHtml(a, coloc);
    }
    updated();
    engine.relabel?.();
  });

  const decodeHash = () => { try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; } };
  const start = decodeHash();
  if (byId.has(start)) select(start);
  addEventListener('hashchange', () => {
    const id = decodeHash();
    if (id && byId.has(id) && id !== active) select(id);
    else if (active && (!id || !byId.has(id))) close({ flyHome: false });
  });
}

main().catch(error => {
  console.error(error);
  app.dataset.state = 'error';
  listEl.innerHTML = '<li class="fine">The map could not load. The sources are linked below.</li>';
});

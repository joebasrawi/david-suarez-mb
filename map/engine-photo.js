// Photorealistic engine: Google Photorealistic 3D Tiles in CesiumJS, with the Live Local overlays on top.
// Loaded only when the page has a Google Maps key; any failure falls back to the stylized MapLibre engine.
const BASE = 'https://cdn.jsdelivr.net/npm/cesium@1.123.0/Build/Cesium/';
const CORAL = '#ff6a45', MINT = '#78d6c8', AMBER = '#edbd79', TALLER = '#bfefff';

const loadScript = src => new Promise((resolve, reject) => { const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load ' + src)); document.head.appendChild(s); });
const loadCss = href => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); };
// Start downloading Cesium as soon as the page knows it will use it, while the map data is still on its way.
let tilesetPromise;
export function preload(key) {
  return tilesetPromise ??= loadTileset(key);
}
async function loadTileset(key) {
  window.CESIUM_BASE_URL = BASE;
  loadCss(BASE + 'Widgets/widgets.css');
  await loadScript(BASE + 'Cesium.js');
  window.Cesium.GoogleMaps.defaultApiKey = key;
  return window.Cesium.createGooglePhotorealistic3DTileset(undefined, {
    showCreditsOnScreen: true,
    // Keep coarse coverage while jumping over intermediate meshes to the same final detail.
    skipLevelOfDetail: true
  });
}
const ring = g => (g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0]);

export async function create({ data, apps, byId, cb, key }) {
  const tileset = await preload(key);
  const C = window.Cesium;

  const state = { active: null };
  const container = document.getElementById('map');
  const viewer = new C.Viewer(container, {
    globe: false, baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
    navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: false,
    selectionIndicator: false,
    // Draw only when something changes (camera, tiles, overlays), not 60 times a second while the map sits still.
    requestRenderMode: true, maximumRenderTimeChange: Infinity
  });
  const scene = viewer.scene;
  // Keep drawing for a moment after a change, so geometry that Cesium builds in the background shows up when it's ready.
  let kickUntil = 0;
  const kick = (ms = 1200) => {
    const was = kickUntil > performance.now(); kickUntil = Math.max(kickUntil, performance.now() + ms); scene.requestRender();
    if (!was) (function tick() { if (performance.now() < kickUntil) { scene.requestRender(); requestAnimationFrame(tick); } })();
  };
  scene.screenSpaceCameraController.minimumZoomDistance = 60;
  scene.screenSpaceCameraController.maximumZoomDistance = 40000;

  scene.primitives.add(tileset);
  container.classList.add('is-photo');

  // Street level in ellipsoid height (Miami Beach sits about 25 m below the WGS84 ellipsoid). A fixed value: sampling the
  // tiles for it never resolved over open water and held the whole map back for its 6-second timeout.
  const ground = -24.5;

  const feet = ft => ft * 0.3048;
  const projM = a => (a.heightFt ? feet(a.heightFt) : 0);
  const fromRing = r => C.Cartesian3.fromDegreesArray(r.flat());

  // Static heights let Cesium batch the polygons from the first frame.
  const color = (css, alpha) => C.Color.fromCssColorString(css).withAlpha(alpha);
  const drapeColor = (a, on) => a.layer === 'dev' ? color(AMBER, on ? .7 : a.stage === 'approved' ? .38 : .26)
    : a.stage === 'approved' ? color(CORAL, on ? .6 : .35) : color(MINT, on ? .7 : .45);
  const volColor = (a, on) => color(a.layer === 'dev' ? AMBER : CORAL, on ? .72 : a.layer === 'dev' ? .42 : .5);
  const entities = [], byApp = new Map();
  const seen = new Set();
  viewer.entities.suspendEvents();
  for (const f of data.parcels.features) {
    const a = byId.get(f.properties.id); if (!a) continue;
    const k = JSON.stringify(ring(f.geometry)[0]); if (seen.has(k)) continue; seen.add(k);
    const dev = a.layer === 'dev';
    const hierarchy = new C.PolygonHierarchy(fromRing(ring(f.geometry)));
    const mine = byApp.get(a.id) || []; byApp.set(a.id, mine);
    if (a.stage === 'approved' && projM(a) > 0) {
      const top = ground + Math.max(0.5, projM(a));
      const e = viewer.entities.add({ id: `ll:${a.id}:vol:${entities.length}`, polygon: {
        hierarchy, height: ground, extrudedHeight: top,
        material: volColor(a, false),
        outline: true, outlineColor: C.Color.fromCssColorString(dev ? '#f8e4bd' : '#ffd2c4'), outlineWidth: 1 }, properties: { app: a.id, stage: a.stage, layer: a.layer } });
      entities.push(e); mine.push({ e, a, vol: true });
    }
    const e = viewer.entities.add({ id: `ll:${a.id}:drape:${entities.length}`, polygon: {
      hierarchy, classificationType: C.ClassificationType.CESIUM_3D_TILE, material: drapeColor(a, false) }, properties: { app: a.id, stage: a.stage, layer: a.layer } });
    entities.push(e); mine.push({ e, a, vol: false });
  }
  viewer.entities.resumeEvents();
  const highlight = (id, on) => { for (const { e, a, vol } of byApp.get(id) || []) e.polygon.material = vol ? volColor(a, on) : drapeColor(a, on); };

  // HTML pins that ride on top of each site (local businesses use GPU PointPrimitives instead of 1,600 DOM pins).
  const layer = document.createElement('div'); layer.className = 'pin-layer'; container.appendChild(layer);
  const pins = new Map();
  const pinTop = a => C.Cartesian3.fromDegrees(a.center[0], a.center[1], ground + (a.stage === 'approved' ? projM(a) : 0) + 12);
  for (const a of apps) {
    if (!a.center || a.layer === 'biz') continue;
    const el = document.createElement('button');
    el.type = 'button'; el.className = `pin ${a.stage} ${a.layer}`; el.dataset.id = a.id; el.dataset.layer = a.layer;
    el.setAttribute('aria-label', `${cb.title(a.location)}, ${a.stage === 'approved' ? 'approved' : 'under review'}`);
    el.innerHTML = a.layer === 'str' ? `<b>${a.licensed}</b>` : ['city', 'road', 'park'].includes(a.layer) ? '<i></i>' : a.layer === 'dev' ? (a.stories >= 5 ? `<b>${a.stories}</b>` : '<i></i>') : a.stories ? `<b>${a.stories}</b>` : '<i></i>';
    const wrap = document.createElement('div'); wrap.className = 'pin-wrap pin-abs'; wrap.appendChild(el); layer.appendChild(wrap);
    el.addEventListener('click', ev => { ev.stopPropagation(); cb.pick(a.id); });
    el.addEventListener('mouseenter', () => cb.hover(a.id, true));
    el.addEventListener('mouseleave', () => cb.hover(a.id, false));
    pins.set(a.id, { el, wrap, a, top: pinTop(a), shown: null, x: NaN, y: NaN });
  }

  // GPU PointPrimitives for local businesses (1,500+ storefronts at 60fps with zero DOM overhead); built on first use.
  // scaleByDistance & translucencyByDistance keep citywide 3D overview airy and legible instead of a dense dark smudge.
  let bizPoints = null, bizHoverId = null, bizActiveId = null;
  const bizById = new Map();
  const BIZ_OUTLINE = C.Color.fromCssColorString('#071a22').withAlpha(0.42);
  const BIZ_HI_OUTLINE = C.Color.WHITE;
  const BIZ_SCALE = new C.NearFarScalar(350, 1.35, 11000, 0.44);
  const BIZ_ALPHA = new C.NearFarScalar(800, 1.0, 14000, 0.72);
  function buildBizPoints() {
    bizPoints = scene.primitives.add(new C.PointPrimitiveCollection());
    for (const a of apps) {
      if (a.layer !== 'biz' || !a.center) continue;
      const css = a.featured ? CORAL : a.isNew ? MINT : '#f5b963';
      const baseSize = a.featured ? 11 : a.isNew ? 8.5 : 6.5;
      const pt = bizPoints.add({
        position: C.Cartesian3.fromDegrees(a.center[0], a.center[1], ground + 10),
        pixelSize: baseSize,
        color: C.Color.fromCssColorString(css),
        outlineColor: BIZ_OUTLINE,
        outlineWidth: 1,
        scaleByDistance: BIZ_SCALE,
        translucencyByDistance: BIZ_ALPHA,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        id: `biz:${a.id}`,
        show: false
      });
      bizById.set(a.id, { pt, a, baseSize });
    }
  }
  function styleBizPoint(id) {
    const rec = bizById.get(id);
    if (!rec) return;
    const isAct = id === bizActiveId, isHov = id === bizHoverId;
    rec.pt.pixelSize = isAct ? 14 : isHov ? rec.baseSize + 4 : rec.baseSize;
    rec.pt.outlineColor = (isAct || isHov) ? BIZ_HI_OUTLINE : BIZ_OUTLINE;
    rec.pt.outlineWidth = (isAct || isHov) ? 3 : 1;
    rec.pt.scaleByDistance = (isAct || isHov) ? undefined : BIZ_SCALE;
    rec.pt.translucencyByDistance = (isAct || isHov) ? undefined : BIZ_ALPHA;
  }
  // Pins follow the camera after each draw (which, in request-render mode, only happens when something moved).
  // Hidden pins are skipped, the anchor points are computed once, and the DOM is
  // written only when a pin actually moves or appears.
  const toWindow = C.SceneTransforms.worldToWindowCoordinates || C.SceneTransforms.wgs84ToWindowCoordinates;
  const scratch = new C.Cartesian2(), toPin = new C.Cartesian3();
  scene.postRender.addEventListener(() => {
    const cam = scene.camera, camPos = cam.positionWC, w = scene.canvas.clientWidth, h = scene.canvas.clientHeight;
    for (const pin of pins.values()) {
      if (pin.hidden) continue;
      const p = C.Cartesian3.dot(C.Cartesian3.subtract(pin.top, camPos, toPin), cam.directionWC) > 0 ? toWindow(scene, pin.top, scratch) : null;
      const show = !!p && p.x > -60 && p.y > -20 && p.x < w + 60 && p.y < h + 80;
      if (show !== pin.shown) { pin.shown = show; pin.wrap.style.visibility = show ? '' : 'hidden'; }
      if (!show) continue;
      const x = Math.round(p.x), y = Math.round(p.y);
      if (x !== pin.x || y !== pin.y) { pin.x = x; pin.y = y; pin.wrap.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`; }
    }
  });

  // Flood risk overlay (FEMA zones + City tidal flooding spots), draped on the 3D tiles; built on first use.
  let floodEntities = null;
  function buildFlood() {
    floodEntities = [];
    if (!cb.flood) return;
    viewer.entities.suspendEvents();
    const colors = { VE: ['#3d7bff', .4], AE: ['#43a6e8', .28], X: ['#8fd0ef', .12] };
    const polys = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
    const hier = rings => new C.PolygonHierarchy(fromRing(rings[0]), rings.slice(1).map(h => new C.PolygonHierarchy(fromRing(h))));
    for (const f of cb.flood.zones.features) {
      const [col, alpha] = colors[f.properties.zone] || colors.X;
      for (const rings of polys(f.geometry)) floodEntities.push(viewer.entities.add({ show: false, polygon: { hierarchy: hier(rings), classificationType: C.ClassificationType.CESIUM_3D_TILE, material: C.Color.fromCssColorString(col).withAlpha(alpha) } }));
    }
    const fa = { Frequently: .75, Occasionally: .5, Rarely: .3 };
    for (const f of cb.flood.tidal.features) for (const rings of polys(f.geometry))
      floodEntities.push(viewer.entities.add({ show: false, polygon: { hierarchy: hier(rings), classificationType: C.ClassificationType.CESIUM_3D_TILE, material: C.Color.fromCssColorString('#6fe3ff').withAlpha(fa[f.properties.freq] || .4) } }));
    viewer.entities.resumeEvents();
  }

  // Overlays for the extra views, built on first use and draped on the tiles.
  const ovEntities = {};
  function buildOverlay(name) {
    const OV = cb.overlays || {}; const list = (ovEntities[name] = []);
    const polys = g => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
    const lines = g => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
    const area = (fc, col, alpha) => { for (const f of fc?.features || []) for (const rings of polys(f.geometry)) list.push(viewer.entities.add({ polygon: { hierarchy: new C.PolygonHierarchy(fromRing(rings[0])), classificationType: C.ClassificationType.CESIUM_3D_TILE, material: C.Color.fromCssColorString(col).withAlpha(typeof alpha === 'function' ? alpha(f) : alpha) } })); };
    const line = (fc, col, width, alpha = .95) => { for (const f of fc?.features || []) for (const c of lines(f.geometry)) list.push(viewer.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(c.flat()), width: typeof width === 'function' ? width(f) : width, clampToGround: true, classificationType: C.ClassificationType.CESIUM_3D_TILE, material: C.Color.fromCssColorString(typeof col === 'function' ? col(f) : col).withAlpha(alpha) } })); };
    viewer.entities.suspendEvents();
    if (name === 'parks') area(OV.parks, '#5fd38a', .4);
    if (name === 'beaches') area(OV.beaches, '#f4dca0', .3);
    if (name === 'str') area(OV.str, '#c18cff', f => Math.min(.75, .3 + f.properties.licensed / 60));
    if (name === 'bikeways') line(OV.bikeways, '#9be564', f => (f.properties.protected ? 5 : 3.5));
    if (name === 'trolley') line(OV.trolleyRoutes, '#ffd166', 5);
    if (name === 'closures') line(OV.closures, f => ((f.properties.expires || '') >= new Date().toISOString().slice(0, 10) ? '#ff8a3d' : '#a3654a'), 6);
    viewer.entities.resumeEvents();
  }

  // Rings (¼ mile, 1 mile) draped on the real ground, and tinted "taller than this project" buildings.
  const circle = (c, r, n = 160) => { const k = Math.PI / 180, out = []; for (let i = 0; i <= n; i++) { const t = (i / n) * 2 * Math.PI; out.push(c[0] + (r / (111320 * Math.cos(c[1] * k))) * Math.sin(t), c[1] + (r / 110540) * Math.cos(t)); } return out; };
  let ringEntities = [], tallerEntities = [], buildingsCache = null;
  const clearRings = () => { ringEntities.forEach(e => viewer.entities.remove(e)); ringEntities = []; };
  const clearTaller = () => { tallerEntities.forEach(e => viewer.entities.remove(e)); tallerEntities = []; };
  const ringLabel = r => (r === 402 ? cb.L('¼ mile', '¼ milla') : cb.L('1 mile', '1 milla'));
  function showRings(a) {
    clearRings();
    for (const r of [402, 1609]) {
      const pts = circle(a.center, r);
      ringEntities.push(viewer.entities.add({ polyline: { positions: C.Cartesian3.fromDegreesArray(pts), width: 2.5, clampToGround: true, classificationType: C.ClassificationType.BOTH,
        material: new C.PolylineDashMaterialProperty({ color: C.Color.fromCssColorString('#d6f5ec').withAlpha(.9), dashLength: 18 }) } }));
      ringEntities.push(viewer.entities.add({ position: C.Cartesian3.fromDegrees(pts[0], pts[1], ground + 25), label: {
        text: ringLabel(r), font: '700 13px Inter, system-ui, sans-serif', fillColor: C.Color.fromCssColorString('#d6f5ec'),
        outlineColor: C.Color.fromCssColorString('#071c25'), outlineWidth: 4, style: C.LabelStyle.FILL_AND_OUTLINE,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, pixelOffset: new C.Cartesian2(0, -6) }, properties: { ring: r } }));
    }
  }
  async function showTaller(a) {
    clearTaller();
    if (!a.heightFt) return;
    buildingsCache ||= await fetch('../data/mb-buildings.json').then(r => r.json()).catch(() => null);
    if (!buildingsCache) return;
    const k = Math.PI / 180, R = 6371000;
    const near = buildingsCache.features.filter(f => f.properties.h > a.heightFt).filter(f => {
      const c = ring(f.geometry)[0], dLat = (c[1] - a.center[1]) * k, dLng = (c[0] - a.center[0]) * k;
      return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(a.center[1] * k) * Math.cos(c[1] * k) * Math.sin(dLng / 2) ** 2)) <= 1609;
    }).slice(0, 400);
    if (state.active !== a.id) return;
    viewer.entities.suspendEvents();
    for (const f of near) {
      tallerEntities.push(viewer.entities.add({ polygon: {
        hierarchy: new C.PolygonHierarchy(fromRing(ring(f.geometry))), height: ground - 3, extrudedHeight: ground + feet(f.properties.h) + 4,
        classificationType: C.ClassificationType.CESIUM_3D_TILE, material: C.Color.fromCssColorString(TALLER).withAlpha(.42) } }));
    }
    viewer.entities.resumeEvents();
    kick(2500);
  }

  // Camera
  const H = C.Math.toRadians;
  const home = () => cb.phone()
    ? { destination: C.Cartesian3.fromDegrees(-80.1345, 25.755, 16500), orientation: { heading: H(0), pitch: H(-74), roll: 0 } }
    : { destination: C.Cartesian3.fromDegrees(-80.1985, 25.7385, 3900), orientation: { heading: H(36), pitch: H(-22), roll: 0 } };
  const fly = (view, duration) => (cb.reduced ? scene.camera.setView(view) : scene.camera.flyTo({ ...view, duration, easingFunction: C.EasingFunction.CUBIC_IN_OUT }));

  // Picking + hover tooltip
  const tip = document.createElement('div'); tip.className = 'tip tip-float'; tip.hidden = true; container.appendChild(tip);
  const handler = new C.ScreenSpaceEventHandler(scene.canvas);
  const appAt = pos => {
    const picked = scene.pick(pos);
    if (!picked) return null;
    if (typeof picked.id === 'string' && picked.id.startsWith('biz:')) return byId.get(picked.id.slice(4));
    const id = picked?.id?.id;
    return typeof id === 'string' && id.startsWith('ll:') ? byId.get(id.split(':')[1]) : null;
  };
  handler.setInputAction(e => { const a = appAt(e.position); if (a) cb.pick(a.id); }, C.ScreenSpaceEventType.LEFT_CLICK);
  // Hover picking costs a render pass, so it runs at most every 80 ms and not while a mouse button is down (dragging).
  let lastHover = null, lastPick = 0, buttons = 0;
  scene.canvas.addEventListener('pointerdown', e => { buttons = e.buttons; });
  addEventListener('pointerup', () => { buttons = 0; });
  handler.setInputAction(e => {
    const now = performance.now();
    if (buttons || now - lastPick < 80) return; lastPick = now;
    const a = appAt(e.endPosition);
    scene.canvas.style.cursor = a ? 'pointer' : '';
    if (a) { tip.innerHTML = cb.tip(a); tip.hidden = false; tip.style.transform = `translate(${e.endPosition.x + 14}px, ${e.endPosition.y + 14}px)`; }
    else tip.hidden = true;
    if ((a?.id || null) !== lastHover) { lastHover = a?.id || null; cb.hover(lastHover, !!lastHover); }
  }, C.ScreenSpaceEventType.MOUSE_MOVE);

  return {
    intro() { scene.camera.setView(home()); },
    hover(id) {
      pins.forEach(({ el }, k) => el.classList.toggle('is-hover', k === id));
      const prev = bizHoverId;
      bizHoverId = bizById.has(id) ? id : null;
      if (prev !== bizHoverId) {
        if (prev) styleBizPoint(prev);
        if (bizHoverId) styleBizPoint(bizHoverId);
        scene.requestRender();
      }
    },
    select(a, { fly: go = true } = {}) {
      if (state.active && state.active !== a.id) highlight(state.active, false);
      const prevBiz = bizActiveId;
      state.active = a.id; highlight(a.id, true);
      bizActiveId = a.layer === 'biz' ? a.id : null;
      if (prevBiz && prevBiz !== bizActiveId) styleBizPoint(prevBiz);
      if (bizActiveId) { if (!bizPoints) buildBizPoints(); styleBizPoint(bizActiveId); }
      kick();
      pins.forEach(({ el }, k) => el.classList.toggle('is-active', k === a.id));
      if (a.center && a.layer !== 'biz') { showRings(a); showTaller(a); }
      else { clearRings(); clearTaller(); }
      if (go && a.center) {
        const isBiz = a.layer === 'biz';
        const h = isBiz ? 14 : Math.max(projM(a), 30);
        // On phones the drawer covers the bottom of the screen, so aim the camera south of the site to push it up into the open part.
        const covered = cb.phone() ? Math.min(.75, cb.cover() / innerHeight) : 0;
        const aim = cb.phone() ? [a.center[0], a.center[1] - (isBiz ? 0.0038 : 0.0097) * covered] : a.center;
        const target = new C.BoundingSphere(C.Cartesian3.fromDegrees(aim[0], aim[1], ground + h * .45), isBiz ? 30 : Math.max(h * .7, 50));
        const heading = scene.camera.heading + H(cb.phone() ? 0 : -14);
        const range = isBiz ? (cb.phone() ? 420 : 340) : (cb.phone() ? Math.max(900, h * 6.5) : Math.max(760, h * 4.6));
        const offset = new C.HeadingPitchRange(heading, H(cb.phone() ? -40 : -34), range);
        cb.reduced ? scene.camera.viewBoundingSphere(target, offset) : scene.camera.flyToBoundingSphere(target, { offset, duration: 2.2, easingFunction: C.EasingFunction.CUBIC_IN_OUT });
        if (cb.reduced) scene.camera.lookAtTransform(C.Matrix4.IDENTITY);
      }
    },
    clear({ fly: goHome = true } = {}) {
      if (state.active) highlight(state.active, false);
      const prevBiz = bizActiveId;
      state.active = null; bizActiveId = null;
      if (prevBiz) styleBizPoint(prevBiz);
      kick();
      pins.forEach(({ el }) => el.classList.remove('is-active'));
      clearRings(); clearTaller();
      if (goHome) fly(home(), 2.4);
    },
    filter(f) {
      for (const e of entities) e.show = cb.matches({ id: e.properties.app.getValue(), layer: e.properties.layer.getValue(), stage: e.properties.stage.getValue() }, f);
      pins.forEach(pin => {
        const hide = !cb.matches(pin.a, f);
        pin.el.classList.toggle('is-dim', hide);
        if (hide !== pin.hidden) { pin.hidden = hide; pin.wrap.style.display = hide ? 'none' : ''; pin.shown = null; pin.x = NaN; }
      });
      const showBiz = f.layers.includes('biz');
      if (showBiz && !bizPoints) buildBizPoints();
      if (bizPoints) {
        bizPoints.show = showBiz;
        if (showBiz) for (const { pt, a } of bizById.values()) pt.show = cb.matches(a, f);
      }
      kick();
    },
    // Keyboard flying. forward/right/turn/up are -1..1 (already eased by the caller). Moves follow the compass heading,
    // so W goes where the view faces even when looking straight down, and the camera holds its height while it moves.
    // Speed scales with height above the street. Q turns left, E turns right, both in place.
    move({ forward, right, turn, up }, dt, fast) {
      const cam = scene.camera; cam.cancelFlight();
      const carto = cam.positionCartographic, height = carto.height;
      const speed = Math.min(2500, Math.max(35, Math.max(40, height - ground) * 0.32)) * (fast ? 3 : 1) * dt;
      if (forward || right) {
        const len = Math.hypot(forward, right), k = len > 1 ? 1 / len : 1;
        const enu = C.Transforms.eastNorthUpToFixedFrame(cam.positionWC);
        const east = C.Cartesian3.fromCartesian4(C.Matrix4.getColumn(enu, 0, new C.Cartesian4())), north = C.Cartesian3.fromCartesian4(C.Matrix4.getColumn(enu, 1, new C.Cartesian4()));
        const h = cam.heading, f = forward * k, r = right * k;
        // forward = north·cos h + east·sin h; right = east·cos h − north·sin h
        const dx = f * Math.sin(h) + r * Math.cos(h), dy = f * Math.cos(h) - r * Math.sin(h);
        const step = C.Cartesian3.add(C.Cartesian3.multiplyByScalar(east, dx, east), C.Cartesian3.multiplyByScalar(north, dy, north), new C.Cartesian3());
        const target = C.Cartographic.fromCartesian(C.Cartesian3.add(cam.positionWC, C.Cartesian3.multiplyByScalar(step, speed, step), step));
        cam.setView({ destination: C.Cartesian3.fromRadians(target.longitude, target.latitude, height), orientation: { heading: cam.heading, pitch: cam.pitch, roll: cam.roll } });
      }
      if (up) {
        const floor = ground + 45, next = Math.max(floor, cam.positionCartographic.height + up * speed * 0.8);
        const c = cam.positionCartographic;
        cam.setView({ destination: C.Cartesian3.fromRadians(c.longitude, c.latitude, next), orientation: { heading: cam.heading, pitch: cam.pitch, roll: cam.roll } });
      }
      if (turn) cam.setView({ orientation: { heading: cam.heading + turn * C.Math.toRadians(60) * (fast ? 2 : 1) * dt, pitch: cam.pitch, roll: cam.roll } });
      scene.requestRender();
    },
    overlays(on) { for (const name of ['parks', 'beaches', 'str', 'bikeways', 'trolley', 'closures']) { if (on.includes(name) && !ovEntities[name]) buildOverlay(name); for (const e of ovEntities[name] || []) e.show = on.includes(name); } kick(2500); },
    flood(on) { if (!on && !floodEntities) return; if (!floodEntities) buildFlood(); for (const e of floodEntities) e.show = on; kick(2500); },
    relabel() { for (const e of ringEntities) if (e.label) e.label.text = ringLabel(e.properties.ring.getValue()); kick(); }
  };
}

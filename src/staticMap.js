// A static map of the selection for the PDF report: CARTO Positron tiles (Esri light gray if there is no key or CARTO fails) with the selection area and
// the collisions drawn on top. It is drawn here (not copied from the live map) so it looks the same whatever
// the screen size or zoom, and the pieces that are pure maths are tested without a browser.
import { bandShapes, segmentBboxes, clampWidth } from "./corridor.js";
import { SEVERITY_COLORS, SEVERITY_ORDER, collisionSeverity, getLatLng, OTTAWA_CENTER } from "./utils.js";
import { featureKey } from "./utils.js";
import { cartoTileUrls, cleanKey, CARTO_NATIVE_ZOOM } from "./basemap.js";
import { drawHeat, heatPoints, gradientLut, heatBasisOf, heatRadiiPx } from "./heat.js";
import { locationCircles, circleRadius, sizeLegendCounts, labelFits, REPORT_CIRCLE_PX } from "./circles.js";

export const TILE = 256, MAX_TILE_Z = 16, MAX_VIEW_Z = 17;
const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
export const BASE_URL = (z, x, y) => `${ESRI}/World_Light_Gray_Base/MapServer/tile/${z}/${y}/${x}`;
export const LABEL_URL = (z, x, y) => `${ESRI}/World_Light_Gray_Reference/MapServer/tile/${z}/${y}/${x}`;

// Web Mercator: lat/lng -> pixel in the whole-world image at integer zoom z (256 px tiles)
export function worldPx(lat, lng, z) {
  const size = TILE * 2 ** z;
  const s = Math.sin(rad(Math.max(-85.0511, Math.min(85.0511, lat))));
  return [((lng + 180) / 360) * size, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size];
}

export const metersPerPixel = (lat, z) => (2 * Math.PI * 6378137 * Math.cos(rad(lat))) / (TILE * 2 ** z);

// Lat/lng box that the map must show: the drawn selection area, or failing that the records themselves
export function boundaryBounds(boundary, features = []) {
  const box = (minLat, maxLat, minLng, maxLng) => ({ minLat, maxLat, minLng, maxLng });
  if (boundary?.type === "radius") {
    const dLat = (boundary.radiusKm * 1000) / (R * rad(1));
    const dLng = dLat / Math.cos(rad(boundary.lat));
    return box(boundary.lat - dLat, boundary.lat + dLat, boundary.lng - dLng, boundary.lng + dLng);
  }
  if (boundary?.type === "polygon" && boundary.vertices.length) {
    const la = boundary.vertices.map(v => v[0]), ln = boundary.vertices.map(v => v[1]);
    return box(Math.min(...la), Math.max(...la), Math.min(...ln), Math.max(...ln));
  }
  if (boundary?.type === "corridor" && boundary.corridors.length) {
    const boxes = boundary.corridors.flatMap(v => segmentBboxes(v, clampWidth(boundary.widthM) / 2));
    if (boxes.length) return box(
      Math.min(...boxes.map(b => b.minLat)), Math.max(...boxes.map(b => b.maxLat)),
      Math.min(...boxes.map(b => b.minLng)), Math.max(...boxes.map(b => b.maxLng)));
  }
  const pts = features.map(getLatLng).filter(Boolean);
  if (pts.length) return box(Math.min(...pts.map(p => p.lat)), Math.max(...pts.map(p => p.lat)),
    Math.min(...pts.map(p => p.lng)), Math.max(...pts.map(p => p.lng)));
  const d = 0.004;
  return box(OTTAWA_CENTER.lat - d, OTTAWA_CENTER.lat + d, OTTAWA_CENTER.lng - d, OTTAWA_CENTER.lng + d);
}

// Pick the height (follows the shape of the area, within limits) and the largest zoom at which the whole box fits.
// Returns the pixel position of the map's top-left corner in the world image, so lat/lng can be projected.
export function chooseView(bounds, width, { pad = 28, maxZoom = MAX_VIEW_Z, minAspect = 0.4, maxAspect = 0.55 } = {}) {
  const refZ = 10;
  const [x1, y1] = worldPx(bounds.maxLat, bounds.minLng, refZ);
  const [x2, y2] = worldPx(bounds.minLat, bounds.maxLng, refZ);
  const aspect = Math.abs(x2 - x1) > 0 ? Math.abs(y2 - y1) / Math.abs(x2 - x1) : 0.5;
  const height = Math.round(width * Math.min(maxAspect, Math.max(minAspect, aspect)));
  let zoom = 1;
  for (let z = maxZoom; z >= 1; z--) {
    const [a, b] = worldPx(bounds.maxLat, bounds.minLng, z), [c, d] = worldPx(bounds.minLat, bounds.maxLng, z);
    if (Math.abs(c - a) <= width - 2 * pad && Math.abs(d - b) <= height - 2 * pad) { zoom = z; break; }
  }
  const [ax, ay] = worldPx(bounds.maxLat, bounds.minLng, zoom), [bx, by] = worldPx(bounds.minLat, bounds.maxLng, zoom);
  return { zoom, width, height, centerLat: (bounds.minLat + bounds.maxLat) / 2, originX: (ax + bx) / 2 - width / 2, originY: (ay + by) / 2 - height / 2 };
}

export const project = (lat, lng, view) => {
  const [x, y] = worldPx(lat, lng, view.zoom);
  return [x - view.originX, y - view.originY];
};

// Tiles needed to cover the view. Esri tiles exist to zoom 16 (CARTO's to 19); beyond that they are enlarged.
export function tilesFor(view, maxTileZ = MAX_TILE_Z) {
  const tz = Math.min(view.zoom, maxTileZ), scale = 2 ** (view.zoom - tz), size = TILE * scale, n = 2 ** tz;
  const out = [];
  for (let ty = Math.floor(view.originY / size); ty <= Math.floor((view.originY + view.height - 1) / size); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(view.originX / size); tx <= Math.floor((view.originX + view.width - 1) / size); tx++) {
      out.push({ z: tz, x: ((tx % n) + n) % n, y: ty, dx: tx * size - view.originX, dy: ty * size - view.originY, size });
    }
  }
  return out;
}

const NICE = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000];
export function niceScale(mpp, maxPx = 120) {
  let best = NICE[0];
  for (const m of NICE) if (m / mpp <= maxPx) best = m;
  return { metres: best, px: best / mpp, label: best >= 1000 ? `${best / 1000} km` : `${best} m` };
}

const SEV_KEYS = SEVERITY_ORDER;

function defaultDeps() {
  return {
    createCanvas: (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; },
    loadImage: (url) => new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const t = setTimeout(() => resolve(null), 8000);
      img.onload = () => { clearTimeout(t); resolve(img); };
      img.onerror = () => { clearTimeout(t); resolve(null); };
      img.src = url;
    }),
  };
}

// Small key for the heatmap: the colour ramp from low to high
export const HEAT_LEGEND_TITLE = "Collision density";
export const HEAT_LEGEND_NOTES = { frequency: "by collision frequency (count)", severity: "weighted by severity (EPDO)" };
export const HEAT_LEGEND_NOTE = HEAT_LEGEND_NOTES.frequency;
function drawHeatLegend(ctx, W, H, basis) {
  const note = HEAT_LEGEND_NOTES[basis] || HEAT_LEGEND_NOTE;
  const lut = gradientLut();
  const lx = 8, bw = 96, bh = 8;
  ctx.font = "9px Arial, sans-serif";
  const w = Math.max(bw, ctx.measureText(`${HEAT_LEGEND_TITLE}, ${note}`).width) + 12, h = 44;
  const ly = H - h - 8;
  ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.fillRect(lx, ly, w, h);
  ctx.lineWidth = 0.5; ctx.strokeStyle = "#bbbbbb"; ctx.strokeRect(lx, ly, w, h);
  ctx.fillStyle = "#222222"; ctx.textAlign = "left";
  ctx.fillText(HEAT_LEGEND_TITLE, lx + 6, ly + 11);
  ctx.font = "8px Arial, sans-serif"; ctx.fillStyle = "#555555";
  ctx.fillText(note, lx + 6, ly + 21);
  const steps = 48;
  for (let i = 0; i < steps; i++) {
    const k = Math.round((i / (steps - 1)) * 255) * 4;
    ctx.fillStyle = `rgb(${lut[k]},${lut[k + 1]},${lut[k + 2]})`;
    ctx.fillRect(lx + 6 + (i * bw) / steps, ly + 26, bw / steps + 0.5, bh);
  }
  ctx.fillStyle = "#222222"; ctx.font = "8px Arial, sans-serif";
  ctx.textAlign = "left"; ctx.fillText("Low", lx + 6, ly + 41);
  ctx.textAlign = "right"; ctx.fillText("High", lx + 6 + bw, ly + 41);
  ctx.textAlign = "left";
}

export const CIRCLES_LEGEND_TITLE = "Collisions per location";
const CIRCLE_PX = REPORT_CIRCLE_PX;
function drawCircles(ctx, features, view, W, H) {
  const { circles } = locationCircles(features);
  const maxCount = circles.length ? circles[0].count : 0;
  // all the circles first (big ones underneath), then every count on top, so a small circle never hides a big one's number
  const placed = circles.map(c => {
    const [x, y] = project(c.lat, c.lng, view);
    return { c, x, y, r: circleRadius(c.count, maxCount, CIRCLE_PX) };
  }).filter(({ x, y, r }) => !(x < -r || y < -r || x > W + r || y > H + r));
  placed.forEach(({ c, x, y, r }) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.globalAlpha = 0.78; ctx.fillStyle = c.color; ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 1.5; ctx.strokeStyle = "#ffffff"; ctx.stroke();
  });
  placed.forEach(({ c, x, y, r }) => {
    if (!labelFits(r, c.count)) return;
    ctx.font = `bold ${r > 14 ? 11 : 9}px Arial, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.strokeText(String(c.count), x, y + 0.5);
    ctx.fillStyle = "#111111"; ctx.fillText(String(c.count), x, y + 0.5);
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  });
  drawCirclesLegend(ctx, W, H, circles, maxCount);
}
function drawCirclesLegend(ctx, W, H, circles, maxCount) {
  if (!circles.length) return;
  const sizes = sizeLegendCounts(maxCount).map(n => ({ n, r: circleRadius(n, maxCount, CIRCLE_PX) }));
  const sevs = SEV_KEYS.filter(k => circles.some(c => c.sev === k));
  ctx.font = "9px Arial, sans-serif";
  const note1 = "Circle area = collisions at the location", note2 = "Colour = most serious collision there";
  const sizesW = sizes.reduce((s, z) => s + z.r * 2 + 8, 0);
  const textW = Math.max(ctx.measureText(CIRCLES_LEGEND_TITLE).width, ctx.measureText(note1).width, ctx.measureText(note2).width, ...sevs.map(k => ctx.measureText(k).width + 14), sizesW);
  const w = textW + 12;
  const rowH = Math.max(...sizes.map(z => z.r)) * 2 + 11;
  const h = 14 + rowH + 11 + sevs.length * 11 + 14;
  const lx = 8, ly = H - h - 8;
  ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.fillRect(lx, ly, w, h);
  ctx.lineWidth = 0.5; ctx.strokeStyle = "#bbbbbb"; ctx.strokeRect(lx, ly, w, h);
  ctx.fillStyle = "#222222"; ctx.textAlign = "left"; ctx.font = "9px Arial, sans-serif";
  ctx.fillText(CIRCLES_LEGEND_TITLE, lx + 6, ly + 11);
  let x = lx + 6;
  const baseY = ly + 14 + rowH - 11;           // bottom of the circles
  sizes.forEach(z => {
    ctx.beginPath(); ctx.arc(x + z.r, baseY - z.r, z.r, 0, 2 * Math.PI);
    ctx.lineWidth = 1; ctx.strokeStyle = "#555555"; ctx.stroke();
    ctx.fillStyle = "#222222"; ctx.font = "8px Arial, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(String(z.n), x + z.r, baseY + 9);
    ctx.textAlign = "left";
    x += z.r * 2 + 8;
  });
  let y = ly + 14 + rowH + 6;
  ctx.font = "8px Arial, sans-serif"; ctx.fillStyle = "#555555"; ctx.fillText(note1, lx + 6, y);
  y += 11;
  ctx.font = "9px Arial, sans-serif";
  sevs.forEach(k => {
    ctx.beginPath(); ctx.arc(lx + 10, y - 3, 3.2, 0, 2 * Math.PI); ctx.fillStyle = SEVERITY_COLORS[k] || "#95a5a6"; ctx.fill();
    ctx.fillStyle = "#222222"; ctx.fillText(k, lx + 18, y); y += 11;
  });
  ctx.font = "8px Arial, sans-serif"; ctx.fillStyle = "#555555"; ctx.fillText(note2, lx + 6, y + 2);
}

function drawScene(ctx, deps, { view, features, boundary, outOfAreaKeys, tiles, dpr, mode = "points", heatBasis = "frequency" }) {
  const { width: W, height: H } = view;
  ctx.fillStyle = "#eceef0";
  ctx.fillRect(0, 0, W, H);

  tiles.base.forEach(({ img, t }) => { if (img) ctx.drawImage(img, t.dx, t.dy, t.size, t.size); });
  ctx.globalAlpha = 0.75;
  tiles.labels.forEach(({ img, t }) => { if (img) ctx.drawImage(img, t.dx, t.dy, t.size, t.size); });
  ctx.globalAlpha = 1;

  // ── selection area ── (outline only under a heatmap: a yellow tint would read as low heat)
  const heat = mode === "heat";
  const edge = "#b58900", fill = "#f1c40f";
  if (boundary?.type === "radius") {
    const [cx, cy] = project(boundary.lat, boundary.lng, view);
    const r = (boundary.radiusKm * 1000) / metersPerPixel(boundary.lat, view.zoom);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    if (!heat) { ctx.globalAlpha = 0.14; ctx.fillStyle = fill; ctx.fill(); ctx.globalAlpha = 1; }
    ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = edge; ctx.stroke(); ctx.setLineDash([]);
  } else if (boundary?.type === "polygon") {
    ctx.beginPath();
    boundary.vertices.forEach(([la, ln], i) => { const [x, y] = project(la, ln, view); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath();
    if (!heat) { ctx.globalAlpha = 0.14; ctx.fillStyle = fill; ctx.fill(); ctx.globalAlpha = 1; }
    ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = edge; ctx.stroke(); ctx.setLineDash([]);
  } else if (boundary?.type === "corridor") {
    // Each band shape is painted solid on its own layer, then the layer is laid on the map once, so
    // overlapping parts (bends, crossing lines) don't get darker.
    const layer = deps.createCanvas(Math.round(W * dpr), Math.round(H * dpr));
    const lc = layer.getContext("2d");
    lc.scale(dpr, dpr);
    lc.fillStyle = fill;
    const half = clampWidth(boundary.widthM) / 2;
    boundary.corridors.forEach(v => {
      const { rects, circles } = bandShapes(v, half);
      rects.forEach(rc => { lc.beginPath(); rc.forEach(([la, ln], i) => { const [x, y] = project(la, ln, view); i ? lc.lineTo(x, y) : lc.moveTo(x, y); }); lc.closePath(); lc.fill(); });
      circles.forEach(([la, ln]) => { const [x, y] = project(la, ln, view); lc.beginPath(); lc.arc(x, y, half / metersPerPixel(la, view.zoom), 0, 2 * Math.PI); lc.fill(); });
    });
    if (!heat) { ctx.globalAlpha = 0.3; ctx.drawImage(layer, 0, 0, W, H); ctx.globalAlpha = 1; }
    ctx.setLineDash([6, 4]); ctx.lineWidth = 1.3; ctx.strokeStyle = edge;
    boundary.corridors.forEach(v => {
      ctx.beginPath();
      v.forEach(([la, ln], i) => { const [x, y] = project(la, ln, view); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
    });
    ctx.setLineDash([]);
  }

  // ── heatmap: density of collisions (fatal counts most), instead of dots ──
  if (mode === "heat") {
    const { radius, blur } = heatRadiiPx(metersPerPixel(view.centerLat ?? OTTAWA_CENTER.lat, view.zoom));
    drawHeat(ctx, deps, { points: heatPoints(features, view, project, { basis: heatBasis, margin: radius + blur }), W, H, dpr, radius, blur });
    drawHeatLegend(ctx, W, H, heatBasisOf(heatBasis));
  }

  // ── circles: one per location, sized by its collisions ──
  if (mode === "circles") drawCircles(ctx, features, view, W, H);

  // ── collisions (the most serious last so they sit on top) ──
  const present = new Set();
  const dots = mode === "heat" || mode === "circles" ? [] : features.map(f => {
    const pos = getLatLng(f);
    if (!pos) return null;
    const sev = collisionSeverity(f.properties || {});
    present.add(sev);
    const [x, y] = project(pos.lat, pos.lng, view);
    return { x, y, sev, out: outOfAreaKeys?.has(featureKey(f)) };
  }).filter(Boolean).sort((a, b) => SEV_KEYS.indexOf(b.sev) - SEV_KEYS.indexOf(a.sev));
  dots.forEach(d => {
    if (d.x < -8 || d.y < -8 || d.x > W + 8 || d.y > H + 8) return;
    const r = d.sev === "Fatal" ? 5 : d.sev === "Major Injury" ? 4 : 3.2;
    ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = SEVERITY_COLORS[d.sev] || "#95a5a6"; ctx.fill();
    ctx.lineWidth = 0.9; ctx.strokeStyle = "#ffffff"; ctx.stroke();
    if (d.out) { ctx.beginPath(); ctx.arc(d.x, d.y, r + 2.5, 0, 2 * Math.PI); ctx.setLineDash([2, 2]); ctx.lineWidth = 1; ctx.strokeStyle = edge; ctx.stroke(); ctx.setLineDash([]); }
  });

  // ── legend (only the severities that appear) ──
  const items = mode === "heat" || mode === "circles" ? [] : SEV_KEYS.filter(k => present.has(k));
  if (items.length) {
    ctx.font = "9px Arial, sans-serif";
    const w = 6 + Math.max(...items.map(k => ctx.measureText(k).width)) + 22, h = 8 + items.length * 12;
    const lx = 8, ly = H - h - 8;
    ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.fillRect(lx, ly, w, h);
    ctx.lineWidth = 0.5; ctx.strokeStyle = "#bbbbbb"; ctx.strokeRect(lx, ly, w, h);
    items.forEach((k, i) => {
      const y = ly + 10 + i * 12;
      ctx.beginPath(); ctx.arc(lx + 10, y - 3, 3.2, 0, 2 * Math.PI); ctx.fillStyle = SEVERITY_COLORS[k] || "#95a5a6"; ctx.fill();
      ctx.fillStyle = "#222222"; ctx.textAlign = "left"; ctx.fillText(k, lx + 18, y);
    });
  }

  // ── north arrow, scale bar, attribution ──
  ctx.fillStyle = "#333333";
  ctx.beginPath(); ctx.moveTo(W - 20, 10); ctx.lineTo(W - 15, 28); ctx.lineTo(W - 20, 24); ctx.lineTo(W - 25, 28); ctx.closePath(); ctx.fill();
  ctx.font = "bold 9px Arial, sans-serif"; ctx.textAlign = "center"; ctx.fillText("N", W - 20, 40);
  const sc = niceScale(metersPerPixel(view.centerLat ?? OTTAWA_CENTER.lat, view.zoom));
  ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.fillRect(W - sc.px - 16, H - 38, sc.px + 10, 24);
  ctx.fillStyle = "#333333"; ctx.fillRect(W - sc.px - 11, H - 24, sc.px, 3);
  ctx.font = "9px Arial, sans-serif"; ctx.textAlign = "left"; ctx.fillText(sc.label, W - sc.px - 11, H - 28);
  ctx.font = "7px Arial, sans-serif"; ctx.textAlign = "right"; ctx.fillStyle = "rgba(255,255,255,0.85)";
  const att = "© Esri, HERE, Garmin, OpenStreetMap contributors";
  ctx.fillRect(W - ctx.measureText(att).width - 8, H - 11, ctx.measureText(att).width + 8, 11);
  ctx.fillStyle = "#555555"; ctx.fillText(att, W - 4, H - 3);

  ctx.lineWidth = 1; ctx.strokeStyle = "#999999"; ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
}

// Draws the map and returns a PNG data URL. If the basemap tiles can't be fetched (offline, blocked, or the
// browser refuses to export an image that used them) the map is drawn again without them, so the report still
// shows where the collisions are.
export async function renderStaticMap({ features, boundary, outOfAreaKeys, mode = "points", heatBasis = "frequency", width = 520, dpr = 2, deps = defaultDeps(), cartoKey = import.meta.env?.VITE_CARTO_KEY }) {
  const view = chooseView(boundaryBounds(boundary, features), width);
  const key = cleanKey(cartoKey);
  const fetchTiles = async (list, urlFn) => Promise.all(list.map(async t => ({ t, img: await deps.loadImage(urlFn(t.z, t.x, t.y)) })));

  // CARTO first (its labels are part of the tile). Esri gray + its labels if there is no key or nothing loaded.
  let list = key ? tilesFor(view, CARTO_NATIVE_ZOOM) : tilesFor(view);
  let base = [];
  let labels = [];
  let source = "carto";
  if (key) {
    for (const urlFn of cartoTileUrls(key, { dark: false, retina: dpr > 1 })) {      // each CARTO address in turn
      base = await fetchTiles(list, urlFn);
      if (base.some(b => b.img)) break;
    }
  }
  if (!key || !base.some(b => b.img)) {
    source = "esri";
    list = tilesFor(view);
    [base, labels] = await Promise.all([fetchTiles(list, BASE_URL), fetchTiles(list, LABEL_URL)]);
  }
  const loaded = base.filter(b => b.img).length;

  const paint = (tiles) => {
    const canvas = deps.createCanvas(Math.round(view.width * dpr), Math.round(view.height * dpr));
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    drawScene(ctx, deps, { view, features, boundary, outOfAreaKeys, tiles, dpr, mode, heatBasis: heatBasisOf(heatBasis) });
    return canvas;
  };

  let tilesUsed = loaded > 0;
  let canvas = paint(tilesUsed ? { base, labels } : { base: [], labels: [] });
  let dataUrl;
  try { dataUrl = canvas.toDataURL("image/png"); }
  catch { tilesUsed = false; canvas = paint({ base: [], labels: [] }); dataUrl = canvas.toDataURL("image/png"); }
  return { dataUrl, mode, circles: mode === "circles" ? (({ placed, unplaced, total, circles }) => ({ placed, unplaced, total, locations: circles.length }))(locationCircles(features)) : null, heatBasis: heatBasisOf(heatBasis), width: view.width, height: view.height, zoom: view.zoom, tilesUsed, source: tilesUsed ? source : null, tilesTotal: list.length, tilesLoaded: loaded };
}

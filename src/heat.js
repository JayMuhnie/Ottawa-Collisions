// Heatmap pieces shared by the live map and the report map.
//
// What the heat is made of (the "basis"):
//   frequency: every collision counts the same, so the map shows where collisions are concentrated (the default);
//   severity:  each collision counts by an equivalent-property-damage-only (EPDO) factor, so serious ones count more.
// The report map draws the heat on a canvas itself (the same method leaflet-heat uses): every collision stamps a
// soft blob, the blobs add up, and the total is turned into colour with the gradient below.

import { collisionSeverity } from "./utils.js";

// Pale yellow to deep red (ColorBrewer YlOrRd): one warm ramp, so every coloured spot reads as "collisions here" and more
// is darker and redder. (The earlier blue low end looked like "nothing" and blended into the blue-grey roads.)
export const HEAT_GRADIENT = { 0: "#ffffb2", 0.25: "#fed976", 0.5: "#fd8d3c", 0.75: "#e31a1c", 1.0: "#b10026" };
export const heatGradientCss = (stops = HEAT_GRADIENT) => `linear-gradient(to right, ${Object.keys(stops).map(Number).sort((a, b) => a - b).map((k) => stops[k]).join(", ")})`;
export const HEAT_RADIUS = 16;     // px, report map
export const HEAT_BLUR = 14;       // px, report map

export const HEAT_BASES = ["frequency", "severity"];
export const DEFAULT_HEAT_BASIS = "frequency";
export const heatBasisOf = (b) => (b === "severity" ? "severity" : "frequency");       // anything unknown means frequency

// EPDO factors: how many property-damage-only collisions one collision of each severity counts as.
// Fatal 100, major injury 100, minor injury 10, property damage only 1: the weights TAC's 2010 "National Guidelines for the
// Network Screening of Collision-Prone Locations" give, as quoted in an Alberta Transportation paper (Duckworth et al., 2011,
// TAC Annual Conference); the guideline itself was not available to check. Minimal injuries share the minor factor (the City's
// minimal and minor are grouped), and so do injuries whose level is unknown (our choice: they are known to be injuries but
// not how serious). Non-reportable and unclassified collisions count as property damage only.
export const EPDO_FACTORS = {
  "Fatal": 100, "Major Injury": 100, "Minor/Minimal Injury": 10, "Injury (level unknown)": 10,
  "Property Damage Only": 1, "Non-Reportable": 1, "Unknown": 1,
};
export const epdoFactor = (sev) => EPDO_FACTORS[sev] ?? 1;

// Strength of one collision's blob, 0 to 1 (this is the opacity it is stamped with).
export const FREQUENCY_STRENGTH = 0.3;     // every collision the same
export const MIN_STRENGTH = 0.01;          // the lightest a blob can be, so 100 property-damage collisions equal one fatal
export function heatWeight(sev, basis) {
  if (heatBasisOf(basis) === "frequency") return FREQUENCY_STRENGTH;
  return Math.min(1, Math.max(MIN_STRENGTH, epdoFactor(sev) / 100));
}
export const featureHeatWeight = (f, basis) => heatWeight(collisionSeverity((f && f.properties) || {}), basis);
// leaflet-heat's floor for a blob's opacity: low in severity mode, so light collisions stay light
// The heat library paints solid red wherever the summed weights reach its `max` (1 by default), so with every collision at
// a fraction of that, any spot with a few collisions went red and busy and quiet intersections looked alike. This finds the
// largest total weight within one ~25 m cell, to use as `max`, so red means the busiest spot of the area shown.
export function heatPeak(points, cellM = 25) {
  const cells = new Map();
  let peak = 0;
  for (const [lat, lng, w] of points) {
    const dLat = cellM / 111320, dLng = cellM / (111320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
    const k = `${Math.floor(lat / dLat)}:${Math.floor(lng / dLng)}`;
    const v = (cells.get(k) || 0) + w;
    cells.set(k, v);
    if (v > peak) peak = v;
  }
  return peak;
}
export const heatMinOpacity = (basis) => (heatBasisOf(basis) === "severity" ? MIN_STRENGTH : 0.05);

const hexToRgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// 256 colours (r,g,b,a each) for density 0..255, blended between the gradient stops; below the first stop and above
// the last it holds the end colour.
export function gradientLut(stops = HEAT_GRADIENT) {
  const keys = Object.keys(stops).map(Number).sort((a, b) => a - b);
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let lo = keys[0], hi = keys[keys.length - 1];
    for (let k = 0; k < keys.length - 1; k++) if (t >= keys[k] && t <= keys[k + 1]) { lo = keys[k]; hi = keys[k + 1]; break; }
    const a = hexToRgb(stops[lo]), b = hexToRgb(stops[hi]);
    const f = t <= keys[0] ? 0 : t >= keys[keys.length - 1] ? 1 : (t - lo) / (hi - lo);
    for (let c = 0; c < 3; c++) lut[i * 4 + c] = Math.round(a[c] + (b[c] - a[c]) * f);
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

// The collisions to stamp: pixel position and weight, leaving out any that are well off the map.
export function heatPoints(features, view, project, { margin = HEAT_RADIUS + HEAT_BLUR, basis } = {}) {
  const out = [];
  features.forEach(f => {
    const c = f?.geometry?.coordinates;
    if (!c || c.length < 2) return;
    const [x, y] = project(c[1], c[0], view);
    if (x < -margin || y < -margin || x > view.width + margin || y > view.height + margin) return;
    out.push({ x, y, w: featureHeatWeight(f, basis) });
  });
  return out;
}

// Turn summed blob opacity (the alpha channel of rgba) into heat colours, in place. The busiest spot is always the
// hottest colour, so the map reads the same for 5 collisions or 500: colours are relative to this area.
// Returns the peak opacity that was found (0 = nothing to draw).
export function colorize(rgba, lut) {
  let peak = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > peak) peak = rgba[i];
  if (!peak) return 0;
  const scale = 255 / peak;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (!a) continue;
    const idx = Math.min(255, Math.round(a * scale)) * 4;
    rgba[i] = lut[idx]; rgba[i + 1] = lut[idx + 1]; rgba[i + 2] = lut[idx + 2];
    rgba[i + 3] = Math.min(230, Math.round(Math.min(1, (a * scale) / 255 * 1.6) * 255));     // soft edges, never fully opaque
  }
  return peak;
}

// Blobs add up where they overlap, and opacity stops at 1, so a few collisions at one spot used to reach the top colour and
// every busier spot looked identical. This is the factor to shrink every blob by so that even the busiest pile-up stays
// under 1 and busier spots stay visibly hotter. A pile-up is estimated as the weights inside one blob's reach.
export function heatScale(points, reach) {
  const cells = new Map();
  let peak = 0;
  for (const p of points) {
    const k = `${Math.floor(p.x / reach)}:${Math.floor(p.y / reach)}`;
    const v = (cells.get(k) || 0) + Math.max(MIN_STRENGTH, Math.min(1, p.w));
    cells.set(k, v);
    if (v > peak) peak = v;
  }
  return peak > 1 ? 1 / peak : 1;
}

// Paint the heat onto ctx (W x H in css px). Done on its own canvas, so the main canvas is not read back and
// stays exportable even though map tiles from other sites are drawn on it.
export function drawHeat(ctx, deps, { points, W, H, dpr = 2, radius = HEAT_RADIUS, blur = HEAT_BLUR }) {
  if (!points.length) return false;
  const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
  const layer = deps.createCanvas(pw, ph);
  const lc = layer.getContext("2d");

  // one soft blob, drawn once and stamped for every collision
  const r = (radius + blur) * dpr;
  const stamp = deps.createCanvas(Math.ceil(r * 2), Math.ceil(r * 2));
  const sc = stamp.getContext("2d");
  const far = Math.ceil(r * 2) + 20;
  sc.shadowOffsetX = far; sc.shadowOffsetY = far;
  sc.shadowBlur = blur * dpr; sc.shadowColor = "black";
  sc.beginPath(); sc.arc(r - far, r - far, radius * dpr, 0, 2 * Math.PI); sc.closePath(); sc.fill();

  const scale = heatScale(points, radius + blur);
  points.forEach(p => {
    lc.globalAlpha = Math.max(MIN_STRENGTH * scale, Math.min(1, p.w) * scale);
    lc.drawImage(stamp, p.x * dpr - r, p.y * dpr - r);
  });
  lc.globalAlpha = 1;

  const img = lc.getImageData(0, 0, pw, ph);
  if (!colorize(img.data, gradientLut())) return false;
  lc.putImageData(img, 0, 0);
  ctx.drawImage(layer, 0, 0, W, H);
  return true;
}

// Heatmap pieces shared by the live map and the report map.
//
// Weight: how much each collision adds to the heat, by severity (fatal counts most).
// The report map draws the heat on a canvas itself (the same method leaflet-heat uses): every collision stamps a
// soft blob, the blobs add up, and the total is turned into colour with the gradient below.

import { collisionSeverity } from "./utils.js";

export const HEAT_GRADIENT = { 0.2: "#023e8a", 0.4: "#0077b6", 0.6: "#f1c40f", 0.8: "#e67e22", 1.0: "#e74c3c" };
export const HEAT_RADIUS = 16;     // px, report map
export const HEAT_BLUR = 14;       // px, report map

export function heatWeight(sev) {
  if (sev === "Fatal") return 1.0;
  if (sev === "Major Injury") return 0.8;
  if (sev === "Minor/Minimal Injury" || sev === "Injury (level unknown)") return 0.5;
  return 0.3;
}
export const featureHeatWeight = (f) => heatWeight(collisionSeverity((f && f.properties) || {}));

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
export function heatPoints(features, view, project, margin = HEAT_RADIUS + HEAT_BLUR) {
  const out = [];
  features.forEach(f => {
    const c = f?.geometry?.coordinates;
    if (!c || c.length < 2) return;
    const [x, y] = project(c[1], c[0], view);
    if (x < -margin || y < -margin || x > view.width + margin || y > view.height + margin) return;
    out.push({ x, y, w: featureHeatWeight(f) });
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

  points.forEach(p => {
    lc.globalAlpha = Math.max(0.05, Math.min(1, p.w));
    lc.drawImage(stamp, p.x * dpr - r, p.y * dpr - r);
  });
  lc.globalAlpha = 1;

  const img = lc.getImageData(0, 0, pw, ph);
  if (!colorize(img.data, gradientLut())) return false;
  lc.putImageData(img, 0, 0);
  ctx.drawImage(layer, 0, 0, W, H);
  return true;
}

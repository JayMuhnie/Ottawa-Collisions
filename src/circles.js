// Proportional circles: one circle per location, sized by how many collisions happened there, coloured by the
// worst severity at that location. It shows frequency exactly (a number you can read off) where a heatmap only
// shows "more or less", and it does not stack dots on top of each other like the Points style does.
// Used by both the live map and the report map.
import { getAllLocations, collisionSeverity, getLatLng, SEVERITY_ORDER, SEVERITY_COLORS } from "./utils.js";

// The most serious severity among a list of features (SEVERITY_ORDER runs from most to least serious)
export function worstSeverity(features) {
  let best = SEVERITY_ORDER.length;
  features.forEach(f => {
    const i = SEVERITY_ORDER.indexOf(collisionSeverity((f && f.properties) || {}));
    if (i >= 0 && i < best) best = i;
  });
  return best < SEVERITY_ORDER.length ? SEVERITY_ORDER[best] : "Unknown";
}

// One circle per located group of collisions, biggest first (so small ones are drawn on top and stay visible).
// Collisions that belong to no named location and are not near one (see getAllLocations) cannot be placed: `unplaced`
// says how many, so a caption can say so rather than silently showing fewer collisions than the total.
export function locationCircles(features) {
  const circles = [];
  let placed = 0;
  getAllLocations(features || []).forEach(loc => {
    const pts = loc.features.map(getLatLng).filter(Boolean);
    if (!pts.length) return;
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
    const lng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
    const sev = worstSeverity(loc.features);
    placed += loc.features.length;
    circles.push({ key: loc.key, name: loc.name.replace(/\s*\([^)]*\)\s*$/, ""), count: loc.features.length, lat, lng, sev, color: SEVERITY_COLORS[sev] || "#95a5a6" });
  });
  circles.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1));
  const total = (features || []).length;
  return { circles, placed, unplaced: Math.max(0, total - placed), total };
}

// Radius in pixels: the AREA of a circle is proportional to its count (so 4 collisions look 4x as big as 1, not 16x),
// with a floor so a single collision is still visible.
export function circleRadius(count, maxCount, { min = 5, max = 24 } = {}) {
  if (!(count > 0) || !(maxCount > 0)) return min;
  return Math.max(min, max * Math.sqrt(count / maxCount));
}

// Sizes to show in the key: the biggest circle, and one or two smaller ones, as whole numbers
export function sizeLegendCounts(maxCount) {
  const m = Math.max(1, Math.round(maxCount));
  if (m <= 2) return [m];
  const mid = Math.max(1, Math.round(m / 2)), low = Math.max(1, Math.round(m / 5));
  return [...new Set([m, mid, low])].sort((a, b) => b - a);
}

// Circle sizes in pixels, shared by each map and its key so the key always shows the sizes on the map
export const LIVE_CIRCLE_PX = { min: 6, max: 30 };
export const REPORT_CIRCLE_PX = { min: 4, max: 22 };

// Whether a circle of this radius is big enough to hold its count as a label
export const labelFits = (radius, count) => radius >= 6 + String(count).length * 2.2;

export const CIRCLES_NOTE = "Circle area is proportional to the number of collisions at the location. Colour is the most serious collision there.";

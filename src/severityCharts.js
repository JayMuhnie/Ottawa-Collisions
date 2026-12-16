// Severity patterns for the Stats tab and the Excel export:
//   1. severity by collision type (a 100% stacked bar per type), and
//   2. the serious-injury rate by lighting and weather (a grid).
// Both can be limited to intersections or to mid-block locations. Everything here is a pure calculation.
import { collisionSeverity, collisionTypeLabel, environmentCondition, SEVERITY_COLORS } from "./utils.js";
import { isMidblock } from "./reportTables.js";

// ── Location type ────────────────────────────────────────────────────
export const LOCATION_TYPES = [
  { id: "all", label: "All" },
  { id: "intersection", label: "Intersections" },
  { id: "midblock", label: "Mid-Block" },
];

// "intersection" | "midblock" | null (no location name or ID, so it can't be told apart; these count only under All)
export function locationTypeOf(props) {
  const name = props?.Location, geoId = props?.Geo_ID;
  if (!name && !geoId) return null;
  return isMidblock({ name, geoId }) ? "midblock" : "intersection";
}

export function byLocationType(features, type) {
  if (type === "intersection" || type === "midblock") return features.filter(f => locationTypeOf(f.properties) === type);
  return features;
}

// ── 1. Severity by collision type ────────────────────────────────────
// Segments, bottom to top of the stack's meaning (worst first). The colours are the map's severity colours.
export const SEVERITY_SEGMENTS = [
  { id: "fatal",   label: "Fatal",                  color: SEVERITY_COLORS["Fatal"],                  of: ["Fatal"] },
  { id: "major",   label: "Major injury",           color: SEVERITY_COLORS["Major Injury"],           of: ["Major Injury"] },
  { id: "minor",   label: "Minor/minimal injury",   color: SEVERITY_COLORS["Minor/Minimal Injury"],   of: ["Minor/Minimal Injury"] },
  { id: "injury",  label: "Injury, level unknown",  color: SEVERITY_COLORS["Injury (level unknown)"], of: ["Injury (level unknown)"] },
  { id: "pdo",     label: "Property damage only",   color: SEVERITY_COLORS["Property Damage Only"],   of: ["Property Damage Only"] },
  { id: "other",   label: "Non-reportable/unknown", color: SEVERITY_COLORS["Unknown"],                of: ["Non-Reportable", "Unknown"] },
];
const SEGMENT_OF = Object.fromEntries(SEVERITY_SEGMENTS.flatMap(s => s.of.map(sev => [sev, s.id])));
export const segmentOf = (props) => SEGMENT_OF[collisionSeverity(props)] || "other";

// "Serious" = fatal or major injury (the paper's "severe or fatal"). Injuries of unknown level are not counted as serious.
export const SERIOUS_SEGMENTS = ["fatal", "major"];
export const SERIOUS_NOTE = "Serious = fatal or major injury. Injuries recorded without a level are not counted as serious.";

// One row per collision type, most collisions first: { type, n, counts: {segment: n}, serious, seriousRate }
export function severityByType(features) {
  const rows = new Map();
  for (const f of features) {
    const p = f.properties || {};
    const type = collisionTypeLabel(p.Initial_Impact_Type);
    if (!rows.has(type)) rows.set(type, { type, n: 0, counts: Object.fromEntries(SEVERITY_SEGMENTS.map(s => [s.id, 0])) });
    const row = rows.get(type);
    row.n++;
    row.counts[segmentOf(p)]++;
  }
  return [...rows.values()]
    .map(r => {
      const serious = SERIOUS_SEGMENTS.reduce((a, id) => a + r.counts[id], 0);
      return { ...r, serious, seriousRate: r.n ? serious / r.n : 0 };
    })
    .sort((a, b) => b.n - a.n || a.type.localeCompare(b.type));
}

// ── 2. Serious-injury rate by lighting and weather ───────────────────
// The City's codes (Ontario collision report). Its data has no "artificial" (street-lit) light codes, so dark is one row.
const code = (v) => { const m = String(v ?? "").match(/^\s*(\d+)/); return m ? Number(m[1]) : null; };

export const LIGHT_ROWS = [
  { id: "daylight", label: "Daylight" },
  { id: "dawndusk", label: "Dawn or dusk" },
  { id: "dark",     label: "Dark" },
];
export function lightGroup(v) {
  const c = code(v);
  if (c === 1 || c === 2) return "daylight";
  if (c >= 3 && c <= 6) return "dawndusk";
  if (c === 7 || c === 8) return "dark";
  return null;                                       // 00 Unknown, 99 Other, blank
}

export const WEATHER_COLS = [
  { id: "clear", label: "Clear" },
  { id: "rain",  label: "Rain" },
  { id: "snow",  label: "Snow or ice" },
  { id: "other", label: "Other" },
];
export function weatherGroup(v) {
  const c = code(v);
  if (c === 1) return "clear";
  if (c === 2) return "rain";
  if (c === 3 || c === 4 || c === 5) return "snow";  // snow, freezing rain, drifting snow
  if (c === 6 || c === 7 || c === 99) return "other"; // strong wind, fog/mist/smoke/dust, other
  return null;                                       // 00 Unknown, blank
}

// Fewer collisions than this and a cell shows no rate (a percentage of a handful of collisions means little)
export const MIN_CELL_N = 10;

// { cells: {light: {weather: {n, serious, rate|null}}}, left: collisions with unknown/other light or unknown weather, maxRate }
export function lightWeatherGrid(features) {
  const cells = Object.fromEntries(LIGHT_ROWS.map(r => [r.id, Object.fromEntries(WEATHER_COLS.map(c => [c.id, { n: 0, serious: 0, rate: null }]))]));
  let left = 0;
  for (const f of features) {
    const p = f.properties || {};
    const l = lightGroup(p.Light), w = weatherGroup(environmentCondition(p));
    if (!l || !w) { left++; continue; }
    const cell = cells[l][w];
    cell.n++;
    if (SERIOUS_SEGMENTS.includes(segmentOf(p))) cell.serious++;
  }
  let maxRate = 0;
  for (const r of LIGHT_ROWS) for (const c of WEATHER_COLS) {
    const cell = cells[r.id][c.id];
    cell.rate = cell.n >= MIN_CELL_N ? cell.serious / cell.n : null;
    if (cell.rate != null) maxRate = Math.max(maxRate, cell.rate);
  }
  return { cells, left, maxRate };
}

// ── Colours for the grid: the heatmap's yellow → deep red ramp ───────
const RAMP = [[0, "#ffffb2"], [0.25, "#fed976"], [0.5, "#fd8d3c"], [0.75, "#e31a1c"], [1, "#b10026"]];
const hex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export function rampColor(t) {
  const x = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  let i = 0;
  while (i < RAMP.length - 2 && x > RAMP[i + 1][0]) i++;
  const [t0, c0] = RAMP[i], [t1, c1] = RAMP[i + 1];
  const k = (x - t0) / (t1 - t0);
  const a = hex(c0), b = hex(c1);
  return "#" + a.map((v, j) => Math.round(v + (b[j] - v) * k).toString(16).padStart(2, "0")).join("");
}
// Dark text on the pale end, white on the deep end (whichever reads better)
export function textOn(bg) {
  const lum = hex(bg).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const L = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2];
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? "#1a1a1a" : "#ffffff";
}
export const RAMP_STOPS = RAMP;

export const pct = (x, digits = 1) => (x == null ? "–" : `${(x * 100).toFixed(digits)}%`);

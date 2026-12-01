// Shareable-link / "last session" state: the selected area, filters and excluded locations,
// written as plain URL parameters so a link can be read by eye and pasted anywhere.
//
//   ?m=radius&c=45.421500,-75.697200&r=250
//   ?m=polygon&p=45.42,-75.70;45.42,-75.69;45.43,-75.69
//   ?m=corridor&w=50&l=45.42,-75.70;45.43,-75.69&l=45.41,-75.71;45.42,-75.72   (w = total width in m; one l= per line;
//                                                                              add n=0 to leave out whole intersections)
//   &y=2019&y=2020          years      &t=Angle           types
//   &s=Fatal                severity   &i=pedestrian      involvement
//   &x=gid:0002250          excluded locations
//   &v=45.42150,-75.69720,15   map view: centre latitude, longitude, zoom
//   &d=heat | &d=circles       how the map draws the collisions (left out for the usual dots and icons)
//   &b=severity                heat map basis (left out for "by frequency"); only written with &d=heat
//
// The colour theme is deliberately NOT part of a link: it is a personal choice kept in the browser, so a
// shared link opens in the reader's own theme.
//
// decodeState() treats the URL as untrusted input: anything malformed is ignored.

import { clampWidth, MAX_CORRIDORS, MAX_VERTICES as MAX_LINE_VERTICES } from "./corridor.js";
import { heatBasisOf } from "./heat.js";

const MIN_RADIUS_M = 50, MAX_RADIUS_M = 20000, MAX_VERTICES = 200;
const FILTER_KEYS = { years: "y", types: "t", severity: "s", involvement: "i" };
const num = (v) => (v == null || v === "" ? NaN : Number(v));
const validLat = (x) => Number.isFinite(x) && x >= -90 && x <= 90;
const validLng = (x) => Number.isFinite(x) && x >= -180 && x <= 180;
const fix = (x) => x.toFixed(6);                       // 0.1 m precision
const MAX_ZOOM = 22;
const validZoom = (z) => Number.isFinite(z) && z >= 0 && z <= MAX_ZOOM;

export const emptyFilters = () => ({ years: [], types: [], severity: [], involvement: [] });

// state: { boundary: {type:"radius",lat,lng,radiusKm} | {type:"polygon",vertices} | null, filters, excluded:[keys],
//          view?: {lat,lng,zoom}, display?: {mode:"heat",basis} | {mode:"circles"} | null }
// Returns "" when there is no area selected (nothing worth sharing).
export function encodeState({ boundary, filters, excluded, view, display }) {
  if (!boundary) return "";
  const q = new URLSearchParams();
  if (boundary.type === "radius") {
    q.set("m", "radius");
    q.set("c", `${fix(boundary.lat)},${fix(boundary.lng)}`);
    q.set("r", String(Math.round(boundary.radiusKm * 1000)));
  } else if (boundary.type === "polygon") {
    q.set("m", "polygon");
    q.set("p", boundary.vertices.map(([la, ln]) => `${fix(la)},${fix(ln)}`).join(";"));
  } else if (boundary.type === "corridor") {
    q.set("m", "corridor");
    q.set("w", String(Math.round(clampWidth(boundary.widthM))));
    boundary.corridors.forEach(v => q.append("l", v.map(([la, ln]) => `${fix(la)},${fix(ln)}`).join(";")));
    if (boundary.wholeIntersections === false) q.set("n", "0");
  } else return "";
  const f = filters || emptyFilters();
  Object.entries(FILTER_KEYS).forEach(([k, param]) => (f[k] || []).forEach(v => q.append(param, String(v))));
  [...(excluded || [])].forEach(k => q.append("x", String(k)));
  if (view && validLat(view.lat) && validLng(view.lng) && validZoom(view.zoom)) {
    q.set("v", `${view.lat.toFixed(5)},${view.lng.toFixed(5)},${Math.round(view.zoom * 100) / 100}`);
  }
  if (display?.mode === "heat") {
    q.set("d", "heat");
    if (heatBasisOf(display.basis) === "severity") q.set("b", "severity");
  } else if (display?.mode === "circles") q.set("d", "circles");
  // keep commas, semicolons and colons readable (they are legal in a query string)
  return `?${q.toString().replace(/%2C/gi, ",").replace(/%3B/gi, ";").replace(/%3A/gi, ":")}`;
}

// search: "?m=radius&..." (or without the "?"). Returns the same shape as encodeState takes, or null.
export function decodeState(search) {
  let q;
  try { q = new URLSearchParams(search); } catch { return null; }
  const mode = q.get("m");
  let boundary = null;
  if (mode === "radius") {
    const [la, ln] = String(q.get("c") || "").split(",").map(num);
    const rM = num(q.get("r"));
    if (!validLat(la) || !validLng(ln) || !Number.isFinite(rM)) return null;
    boundary = { type: "radius", lat: la, lng: ln, radiusKm: Math.min(Math.max(rM, MIN_RADIUS_M), MAX_RADIUS_M) / 1000 };
  } else if (mode === "polygon") {
    const parts = String(q.get("p") || "").split(";").filter(Boolean);
    if (parts.length < 3 || parts.length > MAX_VERTICES) return null;
    const vertices = [];
    for (const part of parts) {
      const [la, ln] = part.split(",").map(num);
      if (!validLat(la) || !validLng(ln)) return null;
      vertices.push([la, ln]);
    }
    boundary = { type: "polygon", vertices };
  } else if (mode === "corridor") {
    const lines = q.getAll("l");
    if (lines.length < 1 || lines.length > MAX_CORRIDORS) return null;
    const corridors = [];
    for (const line of lines) {
      const parts = line.split(";").filter(Boolean);
      if (parts.length < 2 || parts.length > MAX_LINE_VERTICES) return null;
      const vs = [];
      for (const part of parts) {
        const [la, ln] = part.split(",").map(num);
        if (!validLat(la) || !validLng(ln)) return null;
        vs.push([la, ln]);
      }
      corridors.push(vs);
    }
    const w = num(q.get("w"));
    if (!Number.isFinite(w)) return null;
    boundary = { type: "corridor", corridors, widthM: clampWidth(w), wholeIntersections: q.get("n") !== "0" };
  } else return null;

  const filters = emptyFilters();
  Object.entries(FILTER_KEYS).forEach(([k, param]) => { filters[k] = q.getAll(param).slice(0, 200); });
  // Links made before injury levels existed used "Non-fatal Injury", which is now Major + Minor/Minimal (+ level unknown)
  if (filters.severity.includes("Non-fatal Injury")) {
    const rest = filters.severity.filter(v => v !== "Non-fatal Injury");
    ["Major Injury", "Minor/Minimal Injury", "Injury (level unknown)"].forEach(v => { if (!rest.includes(v)) rest.push(v); });
    filters.severity = rest;
  }
  const excluded = q.getAll("x").slice(0, 2000);
  const state = { boundary, filters, excluded };
  // The view and the map style are optional: links made before they existed simply don't have them.
  const [vLa, vLn, vZ] = String(q.get("v") || "").split(",").map(num);
  if (validLat(vLa) && validLng(vLn) && validZoom(vZ)) state.view = { lat: vLa, lng: vLn, zoom: vZ };
  const d = q.get("d");
  if (d === "heat") state.display = { mode: "heat", basis: heatBasisOf(q.get("b")) };
  else if (d === "circles") state.display = { mode: "circles" };
  return state;
}

// "250 m around 45.42150, -75.69720" / "Polygon · 5 points"  (for the "Restore last session" prompt)
export function describeState(state) {
  const b = state?.boundary;
  if (!b) return "";
  if (b.type === "radius") return `${Math.round(b.radiusKm * 1000)} m around ${b.lat.toFixed(5)}, ${b.lng.toFixed(5)}`;
  if (b.type === "corridor") return `${b.corridors.length} corridor${b.corridors.length === 1 ? "" : "s"}, ${Math.round(b.widthM)} m wide`;
  return `Polygon · ${b.vertices.length} points`;
}

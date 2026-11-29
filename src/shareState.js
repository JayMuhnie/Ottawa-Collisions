// Shareable-link / "last session" state: the selected area, filters and excluded locations,
// written as plain URL parameters so a link can be read by eye and pasted anywhere.
//
//   ?m=radius&c=45.421500,-75.697200&r=250
//   ?m=polygon&p=45.42,-75.70;45.42,-75.69;45.43,-75.69
//   &y=2019&y=2020          years      &t=Angle           types
//   &s=Fatal                severity   &i=pedestrian      involvement
//   &x=gid:0002250          excluded locations
//
// decodeState() treats the URL as untrusted input: anything malformed is ignored.

const MIN_RADIUS_M = 50, MAX_RADIUS_M = 20000, MAX_VERTICES = 200;
const FILTER_KEYS = { years: "y", types: "t", severity: "s", involvement: "i" };
const num = (v) => (v == null || v === "" ? NaN : Number(v));
const validLat = (x) => Number.isFinite(x) && x >= -90 && x <= 90;
const validLng = (x) => Number.isFinite(x) && x >= -180 && x <= 180;
const fix = (x) => x.toFixed(6);                       // 0.1 m precision

export const emptyFilters = () => ({ years: [], types: [], severity: [], involvement: [] });

// state: { boundary: {type:"radius",lat,lng,radiusKm} | {type:"polygon",vertices} | null, filters, excluded:[keys] }
// Returns "" when there is no area selected (nothing worth sharing).
export function encodeState({ boundary, filters, excluded }) {
  if (!boundary) return "";
  const q = new URLSearchParams();
  if (boundary.type === "radius") {
    q.set("m", "radius");
    q.set("c", `${fix(boundary.lat)},${fix(boundary.lng)}`);
    q.set("r", String(Math.round(boundary.radiusKm * 1000)));
  } else if (boundary.type === "polygon") {
    q.set("m", "polygon");
    q.set("p", boundary.vertices.map(([la, ln]) => `${fix(la)},${fix(ln)}`).join(";"));
  } else return "";
  const f = filters || emptyFilters();
  Object.entries(FILTER_KEYS).forEach(([k, param]) => (f[k] || []).forEach(v => q.append(param, String(v))));
  [...(excluded || [])].forEach(k => q.append("x", String(k)));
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
  } else return null;

  const filters = emptyFilters();
  Object.entries(FILTER_KEYS).forEach(([k, param]) => { filters[k] = q.getAll(param).slice(0, 200); });
  const excluded = q.getAll("x").slice(0, 2000);
  return { boundary, filters, excluded };
}

// "250 m around 45.42150, -75.69720" / "Polygon · 5 points"  (for the "Restore last session" prompt)
export function describeState(state) {
  const b = state?.boundary;
  if (!b) return "";
  if (b.type === "radius") return `${Math.round(b.radiusKm * 1000)} m around ${b.lat.toFixed(5)}, ${b.lng.toFixed(5)}`;
  return `Polygon · ${b.vertices.length} points`;
}

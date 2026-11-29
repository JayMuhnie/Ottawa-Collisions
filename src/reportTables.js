// Pure calculations for the report's location summary tables (kept out of the React file so they can be tested).
import { severityLabel, collisionTypeLabel, involvementFlags } from "./utils.js";

// The City's naming: intersections are "A @ B (0002250)", mid-block locations are "A btwn B & C (__3Z094A)".
// Mid-block Geo_IDs start with "__" , so either clue marks a mid-block location.
export function isMidblock(loc) {
  const name = String(loc?.name ?? "");
  const gid = String(loc?.geoId ?? "");
  return /\sbtwn\s/i.test(name) || gid.startsWith("__");
}

// ── Clean, short names for mid-block locations ──────────────────────
// "GLADSTONE AVE btwn KENT ST & BANK ST (__3Z0001)"  ->  "Gladstone - Kent to Bank"
const STREET_TYPES = new Set(["ST", "AVE", "RD", "DR", "BLVD", "PL", "CRES", "LANE", "LN", "WAY", "PKWY", "CT", "CRT",
  "CIR", "TERR", "PRIV", "SQ", "GATE", "GR", "HTS", "PATH", "TRAIL", "WALK", "ROW"]);
const DIRECTIONS = new Set(["N", "S", "E", "W", "NB", "SB", "EB", "WB", "NE", "NW", "SE", "SW"]);
const SMALL_WORDS = new Set(["OF", "TO", "AND", "THE", "AT"]);

function titleToken(tok) {
  if (/\d/.test(tok) || DIRECTIONS.has(tok)) return tok;                  // codes like IC119B and directions stay upper-case
  if (SMALL_WORDS.has(tok)) return tok.toLowerCase();
  return tok.split(/([-'])/).map(part => {
    if (part === "-" || part === "'" || !part) return part;
    const mc = /^MC([A-Z])(.*)$/.exec(part);
    if (mc) return "Mc" + mc[1] + mc[2].toLowerCase();
    return part.charAt(0) + part.slice(1).toLowerCase();
  }).join("");
}

// "KENT ST" -> "Kent",  "KING EDWARD AVE NB" -> "King Edward NB",  "ST. LAURENT BLVD" -> "St. Laurent"
function cleanStreet(raw) {
  const toks = String(raw).trim().split(/\s+/).filter(Boolean);
  let i = toks.length - 1;
  while (i > 0 && DIRECTIONS.has(toks[i])) i--;                              // skip trailing direction (NB, SB ...)
  if (i > 0 && STREET_TYPES.has(toks[i])) toks.splice(i, 1);                 // drop one trailing street type
  return toks.map(titleToken).join(" ");
}

export function simplifyMidblockName(fullName) {
  const name = displayName({ name: fullName });
  const m = /^(.+?)\s+btwn\s+(.+?)\s+&\s+(.+)$/i.exec(name);
  if (!m) return name;
  const cross = (x) => x.split("/").map(cleanStreet).join(" / ");
  return `${cleanStreet(m[1])} - ${cross(m[2])} to ${cross(m[3])}`;
}

export function displayName(loc) {
  return String(loc?.name ?? "").replace(/\s*\([^)]*\)\s*$/, "");
}

// One summary row for a location (loc.features includes nearby-matched records, same as the rest of the report)
export function locationSummary(loc) {
  const features = loc.features || [];
  const total = features.length;
  let injury = 0, ped = 0, cyc = 0;
  const typeCounts = {};

  features.forEach(f => {
    const p = f.properties || {};
    const sev = severityLabel(p.Classification_Of_Accident);
    if (sev === "Fatal" || sev === "Non-fatal Injury") injury++;
    const flags = involvementFlags(p);
    if (flags.ped) ped++;
    if (flags.cyc) cyc++;
    const t = collisionTypeLabel(p.Initial_Impact_Type);
    typeCounts[t] = (typeCounts[t] || 0) + 1;
  });

  // Most frequent type(s). "Unknown" is only reported if nothing else is known. Ties are all listed.
  const known = Object.entries(typeCounts).filter(([t]) => t !== "Unknown");
  const pool = known.length ? known : Object.entries(typeCounts);
  const max = pool.reduce((m, [, n]) => Math.max(m, n), 0);
  const topTypes = pool.filter(([, n]) => n === max).map(([t]) => t).sort();

  return {
    key: loc.key,
    name: isMidblock(loc) ? simplifyMidblockName(loc.name) : displayName(loc),
    total,
    injury,
    injuryPct: total ? Math.round((injury / total) * 100) : 0,
    ped, cyc,
    topTypes,
    topPct: total ? Math.round((max / total) * 100) : 0,
  };
}

// Rows for the two tables, in the same order as the locations list (most collisions first)
export function summaryTables(locations) {
  const rows = locations.map(l => ({ ...locationSummary(l), midblock: isMidblock(l) }));
  return {
    intersections: rows.filter(r => !r.midblock),
    midblocks: rows.filter(r => r.midblock),
  };
}

export function mostFrequentLabel(row) {
  if (!row.total) return "—";
  return `${row.topTypes.join(", ")} (${row.topPct}%)`;
}

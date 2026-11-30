// Pure calculations for the report's location summary tables (kept out of the React file so they can be tested).
import { collisionSeverity, isInjurySeverity, collisionTypeLabel, involvementFlags, extractYear } from "./utils.js";

// The City's naming: intersections are "A @ B (0002250)", mid-block locations are "A btwn B & C (__3Z094A)".
// Mid-block Geo_IDs start with "__" , so either clue marks a mid-block location.
export function isMidblock(loc) {
  const name = String(loc?.name ?? "");
  const gid = String(loc?.geoId ?? "");
  return /\sbtwn\s/i.test(name) || gid.startsWith("__");
}

export function displayName(loc) {
  return String(loc?.name ?? "").replace(/\s*\([^)]*\)\s*$/, "");
}

// Footnote for the location summary tables (report and Excel). The pedestrian and cyclist columns are counts of
// collisions that are already in "Collisions"; nothing is added to the total, and a collision involving both
// is counted once in the total and once in each of the two columns.
export const PED_CYC_NOTE = "The Pedestrians and Cyclists columns count collisions already included in the Collisions total. They are not added to it. A collision involving both is counted in each column.";

// One summary row for a location (loc.features includes nearby-matched records, same as the rest of the report)
export function locationSummary(loc) {
  const features = loc.features || [];
  const total = features.length;
  let injury = 0, ped = 0, cyc = 0;
  const typeCounts = {};

  features.forEach(f => {
    const p = f.properties || {};
    if (isInjurySeverity(collisionSeverity(p))) injury++;       // anyone hurt, fatal included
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
    name: displayName(loc),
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

// One "data period" label for the whole report, e.g. "2017–2024 (excluding 2023)".
// The City's layer has no 2023 data, so a missing 2023 is described as an exclusion, not as a user filter.
export function dataPeriodLabel(features) {
  const years = [...new Set(features.map(f => extractYear(f.properties || {})).filter(Boolean))].sort();
  if (years.length === 0) return "All years";
  if (years.length === 1) return years[0];
  const first = parseInt(years[0]), last = parseInt(years[years.length - 1]);
  const missing = [];
  for (let y = first; y <= last; y++) if (!years.includes(String(y))) missing.push(y);
  const range = `${first}–${last}`;
  if (missing.length === 0) return range;
  if (missing.length === 1 && missing[0] === 2023) return `${range} (excluding 2023)`;
  return `${range} (filtered: ${years.join(", ")})`;
}

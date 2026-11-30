// Collision screening: flag intersections and mid-block segments that meet any of four criteria
// within the most recent years of data. Pure functions (no React) so they can be tested.
//
// The criteria (per location, "any of the following"):
//   1. Any collision involving a vulnerable road user (pedestrian or cyclist)
//   2. Any fatal collision (the City's data has no "major injury" class, so fatal is the only part of
//      "fatal and major injury" that can be identified; non-fatal injuries are shown but do not flag)
//   3. Head-on, angle or turning-movement collisions: 5 or more of any single type
//   4. Rear-end or sideswipe collisions: 10 or more of any single type
// "Each" counting (default) tests every impact type on its own; "combined" adds the types in a group.
import { severityLabel, collisionTypeLabel, involvementFlags, extractYear, getAllLocations } from "./utils.js";
import { isMidblock, displayName } from "./reportTables.js";

export const DEFAULT_WINDOW_YEARS = 5;
export const WINDOW_CHOICES = [3, 5, 10];

// Years the City's layer is known not to contain. A window year in this list is reported as "missing"
// (not as a quiet year) as long as the selection has no records for it either.
export const KNOWN_MISSING_YEARS = [2023];

export const IMPACT_GROUP = ["Head-On", "Angle", "Turning Movement"];   // criterion 3
export const IMPACT_THRESHOLD = 5;
export const REAR_GROUP = ["Rear-End", "Sideswipe"];                    // criterion 4
export const REAR_THRESHOLD = 10;

export const SHORT_TYPE = { "Head-On": "Head-on", "Angle": "Angle", "Turning Movement": "Turning", "Rear-End": "Rear-end", "Sideswipe": "Sideswipe" };

// The window is the `nYears` calendar years ending at the latest year of data, e.g. 2020–2024.
export function windowFor(latestYear, nYears = DEFAULT_WINDOW_YEARS) {
  const to = latestYear;
  const from = latestYear - nYears + 1;
  const years = [];
  for (let y = from; y <= to; y++) years.push(y);
  return { from, to, years, nYears };
}

function groupResult(counts, group, threshold, counting) {
  const parts = group.map(type => ({ type, count: counts[type] || 0 }));
  const sum = parts.reduce((s, p) => s + p.count, 0);
  if (counting === "combined") {
    const met = sum >= threshold;
    return { met, count: sum, parts, label: null, triggered: met ? parts.filter(p => p.count > 0) : [] };
  }
  const top = parts.reduce((best, p) => (p.count > best.count ? p : best), parts[0]);
  const triggered = parts.filter(p => p.count >= threshold);
  return { met: triggered.length > 0, count: top.count, parts, label: top.type, triggered };
}

// features: every collision of the selection (do NOT pre-filter by year, severity or type)
// options: { latestYear, windowYears = 5, counting = "each" | "combined" }
export function screenLocations(features, { latestYear, windowYears = DEFAULT_WINDOW_YEARS, counting = "each" } = {}) {
  const locations = getAllLocations(features);
  const win = windowFor(latestYear, windowYears);

  const yearsWithData = new Set();
  features.forEach(f => {
    const y = parseInt(extractYear(f.properties || {}), 10);
    if (Number.isInteger(y)) yearsWithData.add(y);
  });
  const missing = win.years.filter(y => KNOWN_MISSING_YEARS.includes(y) && !yearsWithData.has(y));

  let undated = 0;
  const results = [];
  let collisionsInWindow = 0, outsideWindow = 0;

  locations.forEach(loc => {
    const counts = { total: 0, ped: 0, cyc: 0, vru: 0, fatal: 0, injury: 0, types: {} };
    let outside = 0;
    loc.features.forEach(f => {
      const p = f.properties || {};
      const y = parseInt(extractYear(p), 10);
      if (!Number.isInteger(y)) { undated++; return; }
      if (y < win.from || y > win.to) { outside++; return; }
      counts.total++;
      const flags = involvementFlags(p);
      if (flags.ped) counts.ped++;
      if (flags.cyc) counts.cyc++;
      if (flags.ped || flags.cyc) counts.vru++;
      const sev = severityLabel(p.Classification_Of_Accident);
      if (sev === "Fatal") counts.fatal++;
      else if (sev === "Non-fatal Injury") counts.injury++;
      const t = collisionTypeLabel(p.Initial_Impact_Type);
      counts.types[t] = (counts.types[t] || 0) + 1;
    });
    outsideWindow += outside;
    collisionsInWindow += counts.total;
    if (counts.total === 0) return;   // nothing in the window: not screened

    const criteria = {
      vru: { met: counts.vru >= 1, count: counts.vru },
      fatal: { met: counts.fatal >= 1, count: counts.fatal },
      impact: groupResult(counts.types, IMPACT_GROUP, IMPACT_THRESHOLD, counting),
      rear: groupResult(counts.types, REAR_GROUP, REAR_THRESHOLD, counting),
    };
    const metCount = Object.values(criteria).filter(c => c.met).length;
    results.push({
      key: loc.key,
      name: displayName(loc),
      midblock: isMidblock(loc),
      counts, criteria, metCount, flagged: metCount > 0, outside,
    });
  });

  results.sort((a, b) =>
    b.metCount - a.metCount || b.counts.total - a.counts.total || a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1));

  return {
    window: { ...win, missing, latestYear },
    counting,
    locations: results,
    totals: {
      locations: results.length,
      flagged: results.filter(r => r.flagged).length,
      collisionsInWindow,
      outsideWindow,
      undated,
    },
  };
}

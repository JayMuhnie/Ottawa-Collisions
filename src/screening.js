// Collision screening: flag intersections and mid-block segments that meet any of four criteria
// within the most recent years of data. Pure functions (no React) so they can be tested.
//
// The criteria (per location, "any of the following"):
//   1. Any collision involving a vulnerable road user (pedestrian or cyclist)
//   2. Any fatal collision (the City's data has no "major injury" class, so fatal is the only part of
//      "fatal and major injury" that can be identified; non-fatal injuries are shown but do not flag)
//   3. Head-on, angle or turning-movement collisions: 5 or more of any single type
//   4. Rear-end or sideswipe collisions: 10 or more of any single type
// Every impact type is counted on its own (5 angle collisions, not 5 of angle + turning + head-on).
// The window is the last N years that HAVE DATA, so a year the City's layer lacks (2023) is skipped over
// and the window still holds N years of collisions.
import { collisionSeverity, collisionTypeLabel, involvementFlags, extractYear, getAllLocations } from "./utils.js";
import { isMidblock, displayName } from "./reportTables.js";

export const DEFAULT_WINDOW_YEARS = 5;
export const WINDOW_CHOICES = [3, 5, 10];

// Years the City's layer is known not to contain. Only used when the list of years in the layer could not be
// read from the service: the window then skips these years unless the selection itself has records for them.
export const KNOWN_MISSING_YEARS = [2023];

export const IMPACT_GROUP = ["Head-On", "Angle", "Turning Movement"];   // criterion 3
export const IMPACT_THRESHOLD = 5;
export const REAR_GROUP = ["Rear-End", "Sideswipe"];                    // criterion 4
export const REAR_THRESHOLD = 10;

export const SHORT_TYPE = { "Head-On": "Head-on", "Angle": "Angle", "Turning Movement": "Turning", "Rear-End": "Rear-end", "Sideswipe": "Sideswipe" };

// The window is the last `nYears` years that have data, e.g. 2019–2022 and 2024 when 2023 does not exist.
// availableYears: every year that has data in the layer (any order). Fewer than nYears may exist: `short`.
export function windowFor(availableYears, nYears = DEFAULT_WINDOW_YEARS) {
  const sorted = [...new Set(availableYears)].filter(Number.isInteger).sort((a, b) => a - b);
  const years = sorted.slice(-nYears);
  const from = years.length ? years[0] : null;
  const to = years.length ? years[years.length - 1] : null;
  const skipped = [];
  if (years.length) for (let y = from; y <= to; y++) if (!years.includes(y)) skipped.push(y);
  return { years, from, to, nYears, skipped, short: years.length < nYears };
}

// Fallback when the layer's years are unknown: the years of this selection up to its newest, with the known
// gap years left out. (A small selection can miss a year by chance, so this is only the fallback.)
export function yearsFromSelection(features) {
  const have = new Set();
  features.forEach(f => {
    const y = parseInt(extractYear(f.properties || {}), 10);
    if (Number.isInteger(y)) have.add(y);
  });
  if (have.size === 0) return [];
  const newest = Math.max(...have);
  const out = [];
  for (let y = newest; y > newest - 25 && out.length < 25; y--) {
    if (KNOWN_MISSING_YEARS.includes(y) && !have.has(y)) continue;
    out.push(y);
  }
  return out;
}

// The Year filter that is applied to a fresh selection: the last `n` years of data, as the strings the
// filter uses, limited to years this selection actually has. [] (no year filter) if it has none of them.
export function defaultYearFilter(dataYears, features, n = DEFAULT_WINDOW_YEARS) {
  const known = Array.isArray(dataYears) && dataYears.length > 0;
  const win = windowFor(known ? dataYears : yearsFromSelection(features), n).years.map(String);
  const present = new Set();
  features.forEach(f => { const y = extractYear(f.properties || {}); if (y) present.add(String(y)); });
  return win.filter(y => present.has(y));
}

// Each type is tested on its own against the threshold.
function groupResult(counts, group, threshold) {
  const parts = group.map(type => ({ type, count: counts[type] || 0 }));
  const top = parts.reduce((best, p) => (p.count > best.count ? p : best), parts[0]);
  const triggered = parts.filter(p => p.count >= threshold);
  return { met: triggered.length > 0, count: top.count, parts, label: top.type, triggered };
}

// features: every collision of the selection (do NOT pre-filter by year, severity or type)
// options: { dataYears: years that have data in the layer, windowYears = 5 }
export function screenLocations(features, { dataYears, windowYears = DEFAULT_WINDOW_YEARS } = {}) {
  const locations = getAllLocations(features);
  const known = Array.isArray(dataYears) && dataYears.length > 0;
  const win = windowFor(known ? dataYears : yearsFromSelection(features), windowYears);
  const inWindow = new Set(win.years);

  let undated = 0;
  const results = [];
  let collisionsInWindow = 0, outsideWindow = 0;

  locations.forEach(loc => {
    const counts = { total: 0, ped: 0, cyc: 0, vru: 0, fatal: 0, major: 0, minor: 0, injuryUnknown: 0, types: {} };
    let outside = 0;
    loc.features.forEach(f => {
      const p = f.properties || {};
      const y = parseInt(extractYear(p), 10);
      if (!Number.isInteger(y)) { undated++; return; }
      if (!inWindow.has(y)) { outside++; return; }
      counts.total++;
      const flags = involvementFlags(p);
      if (flags.ped) counts.ped++;
      if (flags.cyc) counts.cyc++;
      if (flags.ped || flags.cyc) counts.vru++;
      const sev = collisionSeverity(p);
      if (sev === "Fatal") counts.fatal++;
      else if (sev === "Major Injury") counts.major++;
      else if (sev === "Minor/Minimal Injury") counts.minor++;
      else if (sev === "Injury (level unknown)") counts.injuryUnknown++;
      const t = collisionTypeLabel(p.Initial_Impact_Type);
      counts.types[t] = (counts.types[t] || 0) + 1;
    });
    outsideWindow += outside;
    collisionsInWindow += counts.total;
    if (counts.total === 0) return;   // nothing in the window: not screened

    const criteria = {
      vru: { met: counts.vru >= 1, count: counts.vru },
      // criterion 2: any fatal or major-injury collision (Max_Injury); minor/minimal injuries do not flag
      severe: { met: counts.fatal + counts.major >= 1, count: counts.fatal + counts.major },
      impact: groupResult(counts.types, IMPACT_GROUP, IMPACT_THRESHOLD),
      rear: groupResult(counts.types, REAR_GROUP, REAR_THRESHOLD),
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
    window: { ...win, fromLayer: known },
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

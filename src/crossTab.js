// The severity x collision-type table, as plain data. Used by the on-screen/print report AND the Excel
// export, so the two can never disagree.
import { collisionSeverity, SEVERITY_ORDER, collisionTypeLabel, involvementFlags } from "./utils.js";

// Fatal, Major Injury, Minor/Minimal Injury (the City's minimal + minor), then no-injury classes.
// "Injury (level unknown)" only gets a row if some collision has no readable Max_Injury.
export const SEV_ORDER = SEVERITY_ORDER;

// Sorted list of collision types present (Unknown last)
export function getTypes(features) {
  const s = new Set();
  features.forEach(f => s.add(collisionTypeLabel((f.properties || {}).Initial_Impact_Type)));
  return [...s].filter(t => t !== "Unknown").sort().concat([...s].filter(t => t === "Unknown"));
}

// types: fixed column list (so every table in a report has the same columns); defaults to the types present.
export function buildCrossTab(features, types) {
  const cols = types || getTypes(features);
  const grand = features.length;
  const bySev = {};
  features.forEach(f => {
    const p = f.properties || {};
    const sev = collisionSeverity(p);
    const typ = collisionTypeLabel(p.Initial_Impact_Type);
    const { ped, cyc } = involvementFlags(p);
    const r = bySev[sev] || (bySev[sev] = { sev, counts: {}, ped: 0, cyc: 0, total: 0 });
    r.counts[typ] = (r.counts[typ] || 0) + 1;
    if (ped) r.ped++;
    if (cyc) r.cyc++;
    r.total++;
  });

  const rows = SEV_ORDER.filter(s => bySev[s]).map(s => bySev[s]);
  // any severity label not in SEV_ORDER would otherwise vanish from the table
  Object.keys(bySev).filter(s => !SEV_ORDER.includes(s)).forEach(s => rows.push(bySev[s]));

  const totals = { counts: {}, ped: 0, cyc: 0, total: grand };
  cols.forEach(t => { totals.counts[t] = rows.reduce((n, r) => n + (r.counts[t] || 0), 0); });
  rows.forEach(r => { totals.ped += r.ped; totals.cyc += r.cyc; });

  return { types: cols, rows, totals, grand };
}

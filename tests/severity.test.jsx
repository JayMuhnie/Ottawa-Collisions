import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { makeFeature } from "./helpers/dataset.js";
import {
  injuryLevel, collisionSeverity, injuryDataStatus, maxInjuryRaw, applyFilters, getAllLocations,
  SEVERITY_ORDER, SEVERITY_COLORS, isInjurySeverity,
} from "../src/utils.js";
import { buildCrossTab } from "../src/crossTab.js";
import { locationSummary } from "../src/reportTables.js";
import { decodeState, encodeState } from "../src/shareState.js";
import ScreeningPanel from "../src/ScreeningPanel.jsx";
import FilterBar from "../src/FilterBar.jsx";

const FATAL = "01 - Fatal injury", INJ = "02 - Non-fatal injury", PDO = "03 - P.D. only", NR = "04 - Non-reportable";
const P = (cls, max, extra = {}) => ({ Classification_Of_Accident: cls, Max_Injury: max, ...extra });
const html = (el) => renderToString(el).replace(/<!-- -->/g, "");

describe("reading the Max_Injury value", () => {
  it.each([
    ["Major", "major"], ["MAJOR", "major"], ["  major ", "major"], ["03 - Major", "major"], ["Major injury", "major"],
    ["Minor", "minor"], ["2 - Minor injury", "minor"],
    ["Minimal", "minimal"], ["01 - Minimal", "minimal"],
    ["Fatal", "fatal"], ["04 - Fatal injury", "fatal"],
    ["None", "none"], ["No injury", "none"], ["Nil", "none"],
  ])("%j -> %s", (v, want) => expect(injuryLevel(v)).toBe(want));

  it.each([[""], ["   "], [null], [undefined], [3], ["3"], ["unknown"], ["Non-fatal"], ["Non fatal injury"], ["Nonfatal"]])(
    "%j is not guessed at", (v) => expect(injuryLevel(v)).toBeNull());

  it("finds the column whatever its capitalisation", () => {
    expect(maxInjuryRaw({ Max_Injury: "Major" })).toBe("Major");
    expect(maxInjuryRaw({ MAX_INJURY: "Minor" })).toBe("Minor");
    expect(maxInjuryRaw({ maxinjury: "Minor" })).toBe("Minor");
    expect(maxInjuryRaw({ num_of_major: 2 })).toBeUndefined();        // the per-level counts are not the max-injury column
  });
});

describe("collision severity", () => {
  it.each([
    [P(INJ, "Major"), "Major Injury"],
    [P(INJ, "Minor"), "Minor/Minimal Injury"],
    [P(INJ, "Minimal"), "Minor/Minimal Injury"],       // the City's minimal and minor are grouped
    [P(FATAL, "Fatal"), "Fatal"],
    [P(PDO, "None"), "Property Damage Only"],
    [P(NR, "None"), "Non-Reportable"],
    [P(INJ, null), "Injury (level unknown)"],
    [P(INJ, "???"), "Injury (level unknown)"],
    [P(INJ, 2), "Injury (level unknown)"],              // a bare number is not guessed at
    [{ Classification_Of_Accident: INJ }, "Injury (level unknown)"],     // no column at all
    [P(PDO, null), "Property Damage Only"],
    [{}, "Unknown"],
  ])("%j -> %s", (props, want) => expect(collisionSeverity(props)).toBe(want));

  it("the more serious of Max_Injury and the classification wins", () => {
    expect(collisionSeverity(P(INJ, "Fatal"))).toBe("Fatal");
    expect(collisionSeverity(P(FATAL, "Minor"))).toBe("Fatal");
    expect(collisionSeverity(P(PDO, "Major"))).toBe("Major Injury");       // a recorded injury is never hidden by a PDO classification
    expect(collisionSeverity(P(FATAL, null))).toBe("Fatal");
  });

  it("only Max_Injury counts, not the per-level counts", () => {
    expect(collisionSeverity(P(INJ, "Minor", { num_of_major: 3, num_of_minor: 1 }))).toBe("Minor/Minimal Injury");
  });

  it("every severity has a colour, an order slot, and is classed as injury or not", () => {
    SEVERITY_ORDER.forEach(s => expect(SEVERITY_COLORS[s]).toMatch(/^#[0-9a-f]{6}$/i));
    expect(SEVERITY_ORDER.filter(isInjurySeverity)).toEqual(["Fatal", "Major Injury", "Minor/Minimal Injury", "Injury (level unknown)"]);
  });
});

describe("data check", () => {
  const f = (max, extra) => {
    const x = makeFeature(1, 45.4, -75.7, { Classification_Of_Accident: INJ, Max_Injury: max, ...extra });
    if (max === undefined) delete x.properties.Max_Injury;           // no such column in the layer
    return x;
  };
  it("says when the column is missing", () => {
    const s = injuryDataStatus([f(undefined), f(undefined)]);
    expect(s.hasColumn).toBe(false);
  });
  it("lists values it cannot read, most common first", () => {
    const s = injuryDataStatus([f("Major"), f("4"), f("4"), f("Weird"), f(null), f("")]);
    expect(s.hasColumn).toBe(true);
    expect(s.unreadable).toEqual([{ value: "4", count: 2 }, { value: "Weird", count: 1 }]);
  });
  it("is clean for readable data, blanks included", () => {
    const s = injuryDataStatus([f("Major"), f("None"), f(null)]);
    expect(s.unreadable).toEqual([]);
  });
});

describe("filters, tables and locations use the new severity", () => {
  const mk = (id, cls, max, type = "02 - Angle") =>
    makeFeature(id, 45.4, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", Accident_Year: 2022, Initial_Impact_Type: type, ...P(cls, max) });
  const data = [mk(1, FATAL, "Fatal"), mk(2, INJ, "Major"), mk(3, INJ, "Major"), mk(4, INJ, "Minor"), mk(5, INJ, "Minimal"), mk(6, INJ, null), mk(7, PDO, "None"), mk(8, NR, "None")];
  const ids = (fs) => fs.map(f => f.properties.OBJECTID).sort((a, b) => a - b);

  it("the severity filter picks each level", () => {
    const run = (severity) => ids(applyFilters(data, { years: [], types: [], severity, involvement: [] }));
    expect(run(["Major Injury"])).toEqual([2, 3]);
    expect(run(["Minor/Minimal Injury"])).toEqual([4, 5]);
    expect(run(["Injury (level unknown)"])).toEqual([6]);
    expect(run(["Fatal", "Major Injury"])).toEqual([1, 2, 3]);
    expect(run(["Non-fatal Injury"])).toEqual([]);                // the old label no longer exists
  });

  it("the severity table has a row per level, in order, and adds up", () => {
    const ct = buildCrossTab(data);
    expect(ct.rows.map(r => [r.sev, r.total])).toEqual([
      ["Fatal", 1], ["Major Injury", 2], ["Minor/Minimal Injury", 2], ["Injury (level unknown)", 1], ["Property Damage Only", 1], ["Non-Reportable", 1]]);
    expect(ct.totals.total).toBe(8);
  });

  it("a location's injury share counts anyone hurt, fatal included", () => {
    const [loc] = getAllLocations(data);
    const r = locationSummary(loc);
    expect(r.injury).toBe(6);                                  // 1 fatal + 2 major + 2 minor/minimal + 1 level unknown
    expect(loc).toMatchObject({ fatal: 1, major: 2, minor: 2, injuryUnknown: 1, pdo: 2 });
  });
});

describe("old shared links", () => {
  const boundary = { type: "radius", lat: 45.42, lng: -75.69, radiusKm: 0.25 };
  it("'Non-fatal Injury' becomes the injury levels", () => {
    const s = decodeState("?m=radius&c=45.42,-75.69&r=250&s=Non-fatal+Injury&s=Fatal");
    expect(new Set(s.filters.severity)).toEqual(new Set(["Fatal", "Major Injury", "Minor/Minimal Injury", "Injury (level unknown)"]));
  });
  it("new links round-trip unchanged", () => {
    const filters = { years: [], types: [], severity: ["Major Injury", "Minor/Minimal Injury"], involvement: [] };
    const back = decodeState(encodeState({ boundary, filters, excluded: [] }));
    expect(back.filters.severity).toEqual(["Major Injury", "Minor/Minimal Injury"]);
  });
});

describe("severity chips and the Collision Patterns warning", () => {
  const base = { allYears: [2022], allTypes: [], filters: { years: [], types: [], severity: [], involvement: [] }, onFiltersChange() {}, defaultYears: [] };
  const bar = (extra) => html(<FilterBar {...base} {...extra} />);
  it("offers 'Injury (level unknown)' only when given", () => {
    expect(bar({})).not.toContain("Injury (level unknown)");
    expect(bar({ severityOptions: ["Fatal", "Major Injury", "Minor/Minimal Injury", "Injury (level unknown)", "Property Damage Only", "Non-Reportable"] })).toContain("Injury (level unknown)");
  });

  const feat = (max) => makeFeature(1, 45.4, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", Accident_Year: 2022, ...P(INJ, max) });
  const panel = (features) => html(<ScreeningPanel features={features} dataYears={[2022]} filtersActive={false} onHighlightLocation={() => {}} highlightGeoId={null} />);
  it("warns when Max_Injury is missing or unreadable, and stays quiet otherwise", () => {
    const missing = makeFeature(2, 45.4, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", Accident_Year: 2022, Classification_Of_Accident: INJ });
    delete missing.properties.Max_Injury;
    expect(panel([missing])).toContain("No Max_Injury column was found");
    const bad = panel([feat("Major"), feat("7")]);
    expect(bad).toContain("Max_Injury has values this app can&#x27;t read");
    expect(bad).toContain("&quot;7&quot; (1)");
    expect(panel([feat("Major"), feat("Minor"), feat(null)])).not.toContain("screening-injury-warning");
  });

  it("a major injury shows as Major in the badge, fatal and major together as F/M", () => {
    const h = panel([feat("Major"), feat("Major")]);
    expect(h).toContain("Major 2");
    const both = panel([feat("Major"), makeFeature(3, 45.4, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", Accident_Year: 2022, ...P(FATAL, "Fatal") })]);
    expect(both).toContain("F1 · M1");
  });
});

import { describe, it, expect } from "vitest";
import {
  locationTypeOf, byLocationType, severityByType, segmentOf, lightGroup, weatherGroup,
  lightWeatherGrid, MIN_CELL_N, rampColor, textOn, SEVERITY_SEGMENTS, pct,
} from "../src/severityCharts.js";
import { SEVERITY_COLORS } from "../src/utils.js";

const f = (props) => ({ properties: { Initial_Impact_Type: "02 - Angle", Max_Injury: "None", Classification_Of_Accident: "03 - P.D. only", Light: "01 - Daylight", Environment_Condition: "01 - Clear", Location: "A ST @ B ST (0001)", Geo_ID: "0001", ...props } });
const injury = (lvl) => ({ Max_Injury: lvl, Classification_Of_Accident: "02 - Non-fatal injury" });

describe("location type", () => {
  it("uses the City's naming: '@' is an intersection, 'btwn' or a __ Geo_ID is mid-block", () => {
    expect(locationTypeOf({ Location: "A @ B (0002250)", Geo_ID: "0002250" })).toBe("intersection");
    expect(locationTypeOf({ Location: "A btwn B & C (__3Z094A)", Geo_ID: "__3Z094A" })).toBe("midblock");
    expect(locationTypeOf({ Location: null, Geo_ID: "__X" })).toBe("midblock");
    expect(locationTypeOf({ Location: null, Geo_ID: null })).toBeNull();
  });
  it("collisions with no location count under All only", () => {
    const fs = [f({}), f({ Location: "A btwn B & C", Geo_ID: "__1" }), f({ Location: null, Geo_ID: null })];
    expect(byLocationType(fs, "all")).toHaveLength(3);
    expect(byLocationType(fs, "intersection")).toHaveLength(1);
    expect(byLocationType(fs, "midblock")).toHaveLength(1);
  });
});

describe("severity by collision type", () => {
  it("counts each severity per type, and the serious rate is fatal + major over all", () => {
    const fs = [
      ...Array(6).fill(f({})),
      f({ ...injury("03 - Major") }),
      f({ ...injury("04 - Fatal injury"), Classification_Of_Accident: "01 - Fatal injury" }),
      f({ ...injury("01 - Minimal") }),
      f({ ...injury("02 - Minor") }),
      f({ Initial_Impact_Type: "01 - Approaching", ...injury("03 - Major") }),
    ];
    const rows = severityByType(fs);
    expect(rows.map(r => r.type)).toEqual(["Angle", "Head-On"]);          // most collisions first
    const angle = rows[0];
    expect(angle.n).toBe(10);
    expect(angle.counts).toMatchObject({ pdo: 6, major: 1, fatal: 1, minor: 2, injury: 0, other: 0 });
    expect(angle.serious).toBe(2);
    expect(angle.seriousRate).toBeCloseTo(0.2);
    expect(Object.values(angle.counts).reduce((a, b) => a + b)).toBe(angle.n);   // the stack always adds to 100%
    expect(rows[1]).toMatchObject({ n: 1, serious: 1, seriousRate: 1 });
  });
  it("injury of unknown level is its own segment and is not serious", () => {
    const [row] = severityByType([f({ Max_Injury: null, Classification_Of_Accident: "02 - Non-fatal injury" })]);
    expect(row.counts.injury).toBe(1);
    expect(row.serious).toBe(0);
  });
  it("uses the map's severity colours", () => {
    const c = Object.fromEntries(SEVERITY_SEGMENTS.map(s => [s.id, s.color]));
    expect(c.fatal).toBe(SEVERITY_COLORS["Fatal"]);
    expect(c.major).toBe(SEVERITY_COLORS["Major Injury"]);
    expect(c.minor).toBe(SEVERITY_COLORS["Minor/Minimal Injury"]);
    expect(c.pdo).toBe(SEVERITY_COLORS["Property Damage Only"]);
  });
  it("every severity the app knows lands in exactly one segment", () => {
    for (const sev of Object.keys(SEVERITY_COLORS)) {
      expect(SEVERITY_SEGMENTS.filter(s => s.of.includes(sev))).toHaveLength(1);
    }
    expect(segmentOf(f({}).properties)).toBe("pdo");
  });
});

describe("lighting and weather groups (City codes)", () => {
  it.each([["01 - Daylight", "daylight"], ["03 - Dawn", "dawndusk"], ["05 - Dusk", "dawndusk"], ["07 - Dark", "dark"],
    ["02 - Daylight, artificial", "daylight"], ["08 - Dark, artificial", "dark"], ["00 - Unknown", null], ["99 - Other", null], [null, null], ["", null]])(
    "light %s → %s", (v, g) => expect(lightGroup(v)).toBe(g));
  it.each([["01 - Clear", "clear"], ["02 - Rain", "rain"], ["03 - Snow", "snow"], ["04 - Freezing Rain", "snow"], ["05 - Drifting Snow", "snow"],
    ["06 - Strong wind", "other"], ["07 - Fog, mist, smoke, dust", "other"], ["99 - Other", "other"], ["00 - Unknown", null], [undefined, null]])(
    "weather %s → %s", (v, g) => expect(weatherGroup(v)).toBe(g));
});

describe("lighting × weather grid", () => {
  it("rates each cell, hides cells under the minimum, and counts what was left out", () => {
    const fs = [
      ...Array(18).fill(f({})), f({ ...injury("03 - Major") }), f({ ...injury("03 - Major") }),          // daylight clear: 2 of 20
      ...Array(MIN_CELL_N - 1).fill(f({ Light: "07 - Dark", Environment_Condition: "02 - Rain", ...injury("03 - Major") })),   // too few
      f({ Light: "00 - Unknown" }), f({ Light: "99 - Other" }), f({ Environment_Condition: "00 - Unknown" }),
    ];
    const g = lightWeatherGrid(fs);
    expect(g.cells.daylight.clear).toMatchObject({ n: 20, serious: 2 });
    expect(g.cells.daylight.clear.rate).toBeCloseTo(0.1);
    expect(g.cells.dark.rain).toMatchObject({ n: MIN_CELL_N - 1, serious: MIN_CELL_N - 1, rate: null });
    expect(g.cells.dawndusk.snow).toMatchObject({ n: 0, rate: null });
    expect(g.left).toBe(3);
    expect(g.maxRate).toBeCloseTo(0.1);                  // the hidden 100% cell does not set the scale
  });
  it("a cell at exactly the minimum shows its rate", () => {
    const g = lightWeatherGrid(Array(MIN_CELL_N).fill(f({})));
    expect(g.cells.daylight.clear.rate).toBe(0);
  });
});

describe("grid colours", () => {
  it("run from the heatmap's pale yellow to its deep red", () => {
    expect(rampColor(0)).toBe("#ffffb2");
    expect(rampColor(1)).toBe("#b10026");
    expect(rampColor(0.5)).toBe("#fd8d3c");
    expect(rampColor(NaN)).toBe("#ffffb2");
    expect(rampColor(7)).toBe("#b10026");
  });
  it("text is dark on the pale end and white on the deep end", () => {
    expect(textOn("#ffffb2")).toBe("#1a1a1a");
    expect(textOn("#b10026")).toBe("#ffffff");
  });
  it("formats rates", () => {
    expect(pct(0.1234)).toBe("12.3%");
    expect(pct(null)).toBe("–");
  });
});

describe("no double counting between the location-type blocks", () => {
  it("Intersections + Mid-block + collisions with no location = All, with no overlap", () => {
    const fs = [f({}), f({ Location: "A btwn B & C", Geo_ID: "__1" }), f({ Location: null, Geo_ID: null }), f({ Location: "X @ Y", Geo_ID: null })];
    const i = byLocationType(fs, "intersection"), m = byLocationType(fs, "midblock");
    expect(i.filter(x => m.includes(x))).toEqual([]);
    expect(i.length + m.length + fs.filter(x => locationTypeOf(x.properties) === null).length).toBe(fs.length);
  });
});

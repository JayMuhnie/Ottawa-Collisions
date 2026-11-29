import { describe, it, expect } from "vitest";
import { makeFeature, makeDataset } from "./helpers/dataset.js";
import { getAllLocations } from "../src/utils.js";
import { isMidblock, locationSummary, summaryTables, mostFrequentLabel, displayName, dataPeriodLabel } from "../src/reportTables.js";

const mk = (id, extra) => makeFeature(id, 45.4, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", ...extra });

describe("location summary rows", () => {
  it("counts, % causing injury (fatal + non-fatal injury), peds, cyclists, top type", () => {
    const f = [
      mk(1, { Classification_Of_Accident: "02 - Non-fatal injury", Initial_Impact_Type: "03 - Rear end", num_of_pedestrians: 1 }),
      mk(2, { Classification_Of_Accident: "01 - Fatal injury", Initial_Impact_Type: "03 - Rear end", num_of_bicycles: 1 }),
      mk(3, { Classification_Of_Accident: "03 - P.D. only", Initial_Impact_Type: "03 - Rear end", num_of_pedestrians: 1, num_of_bicycles: 1 }),
      mk(4, { Classification_Of_Accident: "03 - P.D. only", Initial_Impact_Type: "02 - Angle" }),
    ];
    const [loc] = getAllLocations(f);
    const r = locationSummary(loc);
    expect(r.total).toBe(4);
    expect(r.injury).toBe(2);
    expect(r.injuryPct).toBe(50);
    expect(r.ped).toBe(2);
    expect(r.cyc).toBe(2);
    expect(r.topTypes).toEqual(["Rear-End"]);
    expect(r.topPct).toBe(75);
    expect(mostFrequentLabel(r)).toBe("Rear-End (75%)");
    expect(r.name).toBe("A ST @ B ST");
  });
  it("lists every type on a tie, like '(50%)'", () => {
    const f = [mk(1, { Initial_Impact_Type: "03 - Rear end" }), mk(2, { Initial_Impact_Type: "03 - Rear end" }),
      mk(3, { Initial_Impact_Type: "07 - SMV other" }), mk(4, { Initial_Impact_Type: "07 - SMV other" })];
    expect(mostFrequentLabel(locationSummary(getAllLocations(f)[0]))).toBe("Rear-End, Single Vehicle (50%)");
  });
  it("includes nearby-matched records in the totals, same as the rest of the report", () => {
    const f = [mk(1), mk(2), makeFeature(3, 45.4, -75.7)];   // third has no ID/name but sits on the location
    const loc = getAllLocations(f)[0];
    expect(loc.nearbyCount).toBe(1);
    expect(locationSummary(loc).total).toBe(3);
  });
});

describe("intersection vs mid-block split", () => {
  it("uses the City's naming: '@' = intersection, 'btwn' / '__' Geo_ID = mid-block", () => {
    expect(isMidblock({ name: "LYNDA LANE @ SMYTH RD (0002250)", geoId: "0002250" })).toBe(false);
    expect(isMidblock({ name: "MERIVALE RD btwn CALDWELL AVE & CENTRAL PARK DR (__3Z094A)", geoId: "__3Z094A" })).toBe(true);
    expect(isMidblock({ name: "Geo_ID: __3Z0800", geoId: "__3Z0800" })).toBe(true);
    expect(isMidblock({ name: "NAME ONLY RD", geoId: null })).toBe(false);
    expect(displayName({ name: "RIVER RD btwn LOWEN DR & MULLIGAN ST (__3Z09T6)" })).toBe("RIVER RD btwn LOWEN DR & MULLIGAN ST");
  });
  it("every location lands in exactly one table, order preserved, on a big dataset", () => {
    const locs = getAllLocations(makeDataset(5, 200).features);
    const { intersections, midblocks } = summaryTables(locs);
    expect(intersections.length + midblocks.length).toBe(locs.length);
    expect(new Set([...intersections, ...midblocks].map(r => r.key)).size).toBe(locs.length);
    expect(midblocks.every(r => r.key.includes("__") || /btwn/.test(locs.find(l => l.key === r.key).name))).toBe(true);
    const total = [...intersections, ...midblocks].reduce((s, r) => s + r.total, 0);
    expect(total).toBe(locs.reduce((s, l) => s + l.features.length, 0));
    [...intersections, ...midblocks].forEach(r => { expect(r.injuryPct).toBeGreaterThanOrEqual(0); expect(r.injuryPct).toBeLessThanOrEqual(100); });
  });
});

describe("tie label", () => {
  it("lists every tied type (the table cell wraps onto more lines if needed)", () => {
    const f = ["01 - Approaching", "02 - Angle", "03 - Rear end", "07 - SMV other"].map((t, i) => mk(i + 1, { Initial_Impact_Type: t }));
    expect(mostFrequentLabel(locationSummary(getAllLocations(f)[0]))).toBe("Angle, Head-On, Rear-End, Single Vehicle (25%)");
  });
});

describe("data period label", () => {
  const yr = (...ys) => ys.map((y, i) => makeFeature(i + 1, 45.4, -75.7, { Accident_Year: y }));
  it("plain range, single year, nothing", () => {
    expect(dataPeriodLabel(yr(2019, 2020, 2021))).toBe("2019–2021");
    expect(dataPeriodLabel(yr(2020, 2020))).toBe("2020");
    expect(dataPeriodLabel([])).toBe("All years");
  });
  it("the layer's missing 2023 is an exclusion, not a filter", () => {
    expect(dataPeriodLabel(yr(2017, 2018, 2019, 2020, 2021, 2022, 2024))).toBe("2017–2024 (excluding 2023)");
  });
  it("a real year filter is still reported as filtered", () => {
    expect(dataPeriodLabel(yr(2017, 2019, 2022))).toBe("2017–2022 (filtered: 2017, 2019, 2022)");
  });
});

import { describe, it, expect } from "vitest";
import { makeFeature, makeDataset, mulberry32 } from "./helpers/dataset.js";
import { buildCrossTab } from "../src/crossTab.js";
import { getAllLocations } from "../src/utils.js";
import { isMidblock, locationSummary, summaryTables, mostFrequentLabel, displayName, dataPeriodLabel, PED_CYC_NOTE } from "../src/reportTables.js";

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

describe("pedestrian and cyclist columns do not add to the total", () => {
  const withInvolvement = (id, ped, cyc, extra = {}) =>
    mk(id, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", num_of_pedestrians: ped, num_of_bicycles: cyc, ...extra });

  it("total is the number of collisions; a collision with both is counted once in the total and once in each column", () => {
    const f = [withInvolvement(1, 1, 0), withInvolvement(2, 0, 1), withInvolvement(3, 2, 1), withInvolvement(4, 0, 0), withInvolvement(5, 0, 0)];
    const r = locationSummary(getAllLocations(f)[0]);
    expect(r.total).toBe(5);              // not 5 + 2 + 2
    expect(r.ped).toBe(2);
    expect(r.cyc).toBe(2);
    expect(r.ped + r.cyc).toBeLessThanOrEqual(r.total + 1);
  });
  it("two people on foot in one collision is still one collision", () => {
    const r = locationSummary(getAllLocations([withInvolvement(1, 3, 0)])[0]);
    expect(r).toMatchObject({ total: 1, ped: 1, cyc: 0 });
  });
  it("removing every pedestrian and cyclist count leaves every total unchanged", () => {
    const rnd = mulberry32(11);
    const data = Array.from({ length: 150 }, (_, i) => withInvolvement(i + 1, rnd() < 0.2 ? 1 : 0, rnd() < 0.15 ? 1 : 0,
      i % 3 === 0 ? { Geo_ID: "__3Z0001", Location: "A ST btwn B ST & C ST (__3Z0001)" } : {}));
    const stripped = data.map(f => ({ ...f, properties: { ...f.properties, num_of_pedestrians: 0, num_of_bicycles: 0 } }));
    const totals = (fs) => { const t = summaryTables(getAllLocations(fs)); return [...t.intersections, ...t.midblocks].map(r => [r.key, r.total]); };
    expect(totals(data)).toEqual(totals(stripped));
    summaryTables(getAllLocations(data)).intersections.forEach(r => { expect(r.ped).toBeLessThanOrEqual(r.total); expect(r.cyc).toBeLessThanOrEqual(r.total); });
  });
  it("in the per-location tables the row totals are the type columns added up, with pedestrians and cyclists left out", () => {
    const f = [withInvolvement(1, 1, 0, { Initial_Impact_Type: "02 - Angle" }), withInvolvement(2, 1, 1, { Initial_Impact_Type: "03 - Rear end" }), withInvolvement(3, 0, 0, { Initial_Impact_Type: "03 - Rear end" })];
    const ct = buildCrossTab(f);
    ct.rows.forEach(r => expect(r.total).toBe(Object.values(r.counts).reduce((a, b) => a + b, 0)));
    expect(ct.totals.total).toBe(3);
    expect(ct.totals.ped).toBe(2);
    expect(ct.totals.cyc).toBe(1);
    expect(Object.values(ct.totals.counts).reduce((a, b) => a + b, 0)).toBe(3);
  });
});

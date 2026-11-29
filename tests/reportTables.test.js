import { describe, it, expect } from "vitest";
import { makeFeature, makeDataset } from "./helpers/dataset.js";
import { getAllLocations } from "../src/utils.js";
import { isMidblock, locationSummary, summaryTables, mostFrequentLabel, displayName, simplifyMidblockName } from "../src/reportTables.js";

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

describe("mid-block name simplification (real names from the City layer)", () => {
  const cases = [
    ["GLADSTONE AVE btwn KENT ST & BANK ST (__3Z0001)", "Gladstone - Kent to Bank"],
    ["MERIVALE RD btwn CALDWELL AVE & CENTRAL PARK DR (__3Z094A)", "Merivale - Caldwell to Central Park"],
    ["BANK ST btwn EVENING SHADOW AVE & SALE BARN RD (__3Z08QH)", "Bank - Evening Shadow to Sale Barn"],
    ["JOHN QUINN RD btwn STONE SCHOOL RD & BANK ST (__3Z0B25)", "John Quinn - Stone School to Bank"],
    ["FALLOWFIELD RD btwn FALLOWFIELD RD & OLD RICHMOND RD (__3Z00NZ)", "Fallowfield - Fallowfield to Old Richmond"],
    ["KING EDWARD AVE NB btwn MACDONALD-CARTIER BR RAMP NB-3 & CATHCART ST (__7TR60N)", "King Edward NB - Macdonald-Cartier Br Ramp NB-3 to Cathcart"],
    ["EARL ARMSTRONG RD btwn RIVER RD & 295 E OF RIVER RD (__3Z0559A)", "Earl Armstrong - River to 295 E of River"],
    ["CATHERINE ST btwn BANK ST & O'CONNOR ST/HWY417 IC119B RAMP76 (__3Z0800)", "Catherine - Bank to O'Connor / HWY417 IC119B RAMP76"],
    ["ST. LAURENT BLVD btwn MCARTHUR AVE & ST JOSEPH BLVD (__3Z0001)", "St. Laurent - McArthur to St Joseph"],
  ];
  it.each(cases)("%s", (input, expected) => expect(simplifyMidblockName(input)).toBe(expected));
  it("leaves names that are not in 'X btwn Y & Z' form unchanged (minus the ID suffix)", () => {
    expect(simplifyMidblockName("SOMETHING ODD (__3Z0001)")).toBe("SOMETHING ODD");
  });
  it("the mid-block table row uses the simple name, intersections keep theirs", () => {
    const f = [makeFeature(1, 45.4, -75.7, { Geo_ID: "__3Z0001", Location: "GLADSTONE AVE btwn KENT ST & BANK ST (__3Z0001)" }),
      makeFeature(2, 45.41, -75.7, { Geo_ID: "0000001", Location: "BANK ST @ FIFTH AVE (0000001)" })];
    const { intersections, midblocks } = summaryTables(getAllLocations(f));
    expect(midblocks[0].name).toBe("Gladstone - Kent to Bank");
    expect(intersections[0].name).toBe("BANK ST @ FIFTH AVE");
  });
});

import { describe, it, expect } from "vitest";
import { screenLocations, windowFor, yearsFromSelection, defaultYearFilter, KNOWN_MISSING_YEARS } from "../src/screening.js";
import { fetchDataYears, getAllLocations } from "../src/utils.js";
import { locationListFeatures, visibleCollisions } from "../src/selection.js";
import { makeFeature, makeDataset, mulberry32 } from "./helpers/dataset.js";
import { installFakeArcgis } from "./helpers/fakeArcgis.js";

let oid = 1;
const TYPE = {
  head: "01 - Approaching", angle: "02 - Angle", rear: "03 - Rear end", side: "04 - Sideswipe",
  turn: "05 - Turning movement", smv: "07 - SMV other",
};
const SEV = { fatal: "01 - Fatal injury", major: "02 - Non-fatal injury", minor: "02 - Non-fatal injury", minimal: "02 - Non-fatal injury", unknown: "02 - Non-fatal injury", pdo: "03 - P.D. only" };
const MAX = { fatal: "Fatal", major: "Major", minor: "Minor", minimal: "Minimal", unknown: null, pdo: "None" };

// one collision at location `geo`
function rec(geo, year, { type = "angle", sev = "pdo", ped = 0, cyc = 0, name } = {}) {
  return makeFeature(oid++, 45.4 + (oid % 50) * 1e-5, -75.7, {
    Geo_ID: geo,
    Location: name ?? `MAIN ST @ BANK ST (${geo})`,
    Accident_Year: year,
    Initial_Impact_Type: TYPE[type],
    Classification_Of_Accident: SEV[sev],
    Max_Injury: MAX[sev],
    num_of_pedestrians: ped || null,
    num_of_bicycles: cyc || null,
  });
}
const many = (n, geo, year, opts) => Array.from({ length: n }, () => rec(geo, year, opts));
// the years the City's layer has data for: 2023 does not exist
const LAYER_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2024];
const screen = (features, o = {}) => screenLocations(features, { dataYears: LAYER_YEARS, ...o });
const only = (res) => { expect(res.locations).toHaveLength(1); return res.locations[0]; };

describe("window = the last N years that have data", () => {
  it("skips a year that does not exist (2023), so 5 years means 2019-2022 and 2024", () => {
    expect(windowFor(LAYER_YEARS, 5)).toMatchObject({ years: [2019, 2020, 2021, 2022, 2024], from: 2019, to: 2024, skipped: [2023], short: false });
    expect(windowFor(LAYER_YEARS, 3)).toMatchObject({ years: [2021, 2022, 2024], skipped: [2023] });
    expect(windowFor(LAYER_YEARS, 10).years).toEqual(LAYER_YEARS);   // only 7 exist
    expect(windowFor(LAYER_YEARS, 10).short).toBe(true);
  });
  it("is a plain run of years when there is no gap, whatever order the years arrive in", () => {
    expect(windowFor([2024, 2021, 2023, 2022, 2020, 2019, 2022], 5)).toMatchObject({ years: [2020, 2021, 2022, 2023, 2024], skipped: [] });
  });
  it("a window of 5 always holds 5 years of data (a calendar window 2020-2024 would hold only 4)", () => {
    // one angle collision in each of 2019, 2020, 2021, 2022 and 2024: five in all
    const f = [2019, 2020, 2021, 2022, 2024].map(y => rec("0001", y, { type: "angle" }));
    const loc = only(screen(f));
    expect(loc.counts.total).toBe(5);
    expect(loc.criteria.impact).toMatchObject({ met: true, count: 5 });
  });
  it("counts only collisions inside the window (2019 in, 2018 out)", () => {
    const f = [...many(2, "0001", 2019), ...many(3, "0001", 2024), ...many(7, "0001", 2018)];
    const loc = only(screen(f));
    expect(loc.counts.total).toBe(5);
    expect(loc.outside).toBe(7);
  });
  it("a record from a year the layer does not have is not counted", () => {
    const loc = only(screen([rec("0001", 2024), rec("0001", 2023)]));
    expect(loc.counts.total).toBe(1);
  });
  it("a fatal collision just outside the window does not flag, a longer window does", () => {
    const f = [rec("0001", 2018, { sev: "fatal" }), rec("0001", 2022)];
    expect(only(screen(f)).criteria.severe.met).toBe(false);
    expect(only(screen(f, { windowYears: 10 })).criteria.severe.met).toBe(true);
    expect(only(screen(f, { windowYears: 3 })).counts.total).toBe(1);   // 3 years of data = 2021, 2022, 2024
    expect(screen([rec("0001", 2020)], { windowYears: 3 }).locations).toHaveLength(0);
  });
  it("a location with nothing in the window is not listed or counted", () => {
    const res = screen([...many(9, "0001", 2018), ...many(1, "0002", 2024)]);
    expect(res.locations.map(l => l.key)).toEqual(["gid:0002"]);
    expect(res.totals).toMatchObject({ locations: 1, collisionsInWindow: 1, outsideWindow: 9 });
  });
  it("records with no year are left out and counted separately", () => {
    const f = [rec("0001", 2024), rec("0001", null)];
    f[1].properties.Accident_Date = "";
    const res = screen(f);
    expect(only(res).counts.total).toBe(1);
    expect(res.totals.undated).toBe(1);
  });
});

describe("when the layer's years could not be read (fallback to the selection)", () => {
  it("uses the selection's newest year and still skips the known gap", () => {
    expect(KNOWN_MISSING_YEARS).toContain(2023);
    const ys = yearsFromSelection([rec("0001", 2024), rec("0001", 2022)]);
    expect(ys.slice(0, 4)).toEqual([2024, 2022, 2021, 2020]);
    expect(windowFor(ys, 5).years).toEqual([2019, 2020, 2021, 2022, 2024]);
  });
  it("does not skip 2023 once the selection has 2023 records", () => {
    expect(yearsFromSelection([rec("0001", 2024), rec("0001", 2023)]).slice(0, 3)).toEqual([2024, 2023, 2022]);
  });
  it("is flagged in the result, and not flagged when the layer's years are known", () => {
    const f = [rec("0001", 2024), rec("0001", 2022)];
    expect(screenLocations(f, { dataYears: null }).window).toMatchObject({ fromLayer: false, years: [2019, 2020, 2021, 2022, 2024] });
    expect(screenLocations(f, { dataYears: LAYER_YEARS }).window.fromLayer).toBe(true);
  });
  it("returns an empty window when nothing has a year", () => {
    const f = [rec("0001", null)]; f[0].properties.Accident_Date = "";
    expect(screenLocations(f, { dataYears: null }).window.years).toEqual([]);
  });
});

describe("the year filter a fresh selection starts on", () => {
  const all = [2017, 2018, 2019, 2020, 2021, 2022, 2024].map(y => rec("0001", y));
  it("is the last 5 years of data, as the filter's text values, skipping the missing 2023", () => {
    expect(defaultYearFilter(LAYER_YEARS, all)).toEqual(["2019", "2020", "2021", "2022", "2024"]);
  });
  it("only lists years the selection actually has", () => {
    expect(defaultYearFilter(LAYER_YEARS, [rec("0001", 2024), rec("0001", 2021)])).toEqual(["2021", "2024"]);
  });
  it("is empty (no year filter) when the selection has none of those years", () => {
    expect(defaultYearFilter(LAYER_YEARS, [rec("0001", 2017), rec("0001", 2018)])).toEqual([]);
  });
  it("falls back to the selection's own years when the layer's years are unknown", () => {
    expect(defaultYearFilter(null, all)).toEqual(["2019", "2020", "2021", "2022", "2024"]);
    expect(defaultYearFilter(null, [])).toEqual([]);
  });
  it("matches the window that Collision Patterns uses, so the two always agree", () => {
    expect(defaultYearFilter(LAYER_YEARS, all)).toEqual(windowFor(LAYER_YEARS, 5).years.map(String));
  });
});

describe("the Filter Locations list follows the map filters", () => {
  const none = { years: [], types: [], severity: [], involvement: [] };
  const f = [...many(3, "0001", 2024), ...many(2, "0001", 2018), ...many(4, "0002", 2018), ...many(1, "0003", 2022)];
  const keys = (list) => getAllLocations(list).map(l => `${l.key}:${l.features.length}`).sort();

  it("with no filters it lists everything", () => {
    expect(locationListFeatures(f, none, new Set())).toHaveLength(10);
  });
  it("with a year filter it lists only locations that have collisions in those years, counted for those years", () => {
    const list = locationListFeatures(f, { ...none, years: ["2022", "2024"] }, new Set());
    expect(keys(list)).toEqual(["gid:0001:3", "gid:0003:1"]);        // 0002 only has 2018: gone; 0001 counts 3, not 5
  });
  it("a location the user excluded stays in the list (with all its records), so it can be put back", () => {
    const list = locationListFeatures(f, { ...none, years: ["2022", "2024"] }, new Set(["gid:0002"]));
    expect(keys(list)).toEqual(["gid:0001:3", "gid:0002:4", "gid:0003:1"]);
  });
  it("and an excluded location is still left out of what is counted and exported", () => {
    const visible = visibleCollisions(f, { ...none, years: ["2022", "2024"] }, new Set(["gid:0002"]));
    expect(visible).toHaveLength(4);
    expect(getAllLocations(visible).map(l => l.key).sort()).toEqual(["gid:0001", "gid:0003"]);
  });
});

describe("criterion 1: vulnerable road users", () => {
  it("one pedestrian collision flags", () => {
    const c = only(screen([rec("0001", 2024, { ped: 1 })])).criteria;
    expect(c.vru).toEqual({ met: true, count: 1 });
  });
  it("one cyclist collision flags", () => {
    expect(only(screen([rec("0001", 2024, { cyc: 1 })])).criteria.vru.met).toBe(true);
  });
  it("a collision with both a pedestrian and a cyclist counts once", () => {
    const loc = only(screen([rec("0001", 2024, { ped: 1, cyc: 1 })]));
    expect(loc.counts).toMatchObject({ ped: 1, cyc: 1, vru: 1 });
  });
  it("vehicle-only collisions do not flag", () => {
    expect(only(screen(many(3, "0001", 2024))).criteria.vru.met).toBe(false);
  });
});

describe("criterion 2: fatal or major injury", () => {
  it("one fatal collision flags", () => {
    const loc = only(screen([rec("0001", 2024, { sev: "fatal" })]));
    expect(loc.criteria.severe).toEqual({ met: true, count: 1 });
  });
  it("one major-injury collision flags", () => {
    const loc = only(screen([rec("0001", 2024, { sev: "major", type: "smv" })]));
    expect(loc.criteria.severe).toEqual({ met: true, count: 1 });
    expect(loc.counts).toMatchObject({ fatal: 0, major: 1 });
    expect(loc.flagged).toBe(true);
  });
  it("fatal and major add up in the criterion count", () => {
    const loc = only(screen([rec("0001", 2024, { sev: "fatal", type: "smv" }), rec("0001", 2024, { sev: "major", type: "smv" }), rec("0001", 2024, { sev: "major", type: "smv" })]));
    expect(loc.criteria.severe.count).toBe(3);
    expect(loc.counts).toMatchObject({ fatal: 1, major: 2 });
  });
  it("minor and minimal injuries are counted but do not flag", () => {
    const loc = only(screen([...many(4, "0001", 2024, { sev: "minor", type: "smv" }), ...many(3, "0001", 2024, { sev: "minimal", type: "smv" })]));
    expect(loc.criteria.severe.met).toBe(false);
    expect(loc.counts).toMatchObject({ minor: 4 + 3, major: 0, fatal: 0 });
    expect(loc.flagged).toBe(false);
  });
  it("an injury with no readable Max_Injury is counted as level unknown and does not flag", () => {
    const loc = only(screen(many(6, "0001", 2024, { sev: "unknown", type: "smv" })));
    expect(loc.counts).toMatchObject({ injuryUnknown: 6, major: 0, minor: 0 });
    expect(loc.criteria.severe.met).toBe(false);
  });
  it("a fatal classification flags even if Max_Injury is blank", () => {
    const f = rec("0001", 2024, { sev: "fatal", type: "smv" });
    f.properties.Max_Injury = null;
    expect(only(screen([f])).criteria.severe.met).toBe(true);
  });
});

describe("criterion 3: head-on, angle, turning (5 or more of one type)", () => {
  it("4 angle collisions do not flag, 5 do", () => {
    expect(only(screen(many(4, "0001", 2024, { type: "angle" }))).criteria.impact.met).toBe(false);
    const five = only(screen(many(5, "0001", 2024, { type: "angle" }))).criteria.impact;
    expect(five).toMatchObject({ met: true, count: 5, label: "Angle" });
  });
  it("each of head-on and turning works the same way", () => {
    expect(only(screen(many(5, "0001", 2024, { type: "head" }))).criteria.impact).toMatchObject({ met: true, label: "Head-On" });
    expect(only(screen(many(5, "0001", 2024, { type: "turn" }))).criteria.impact).toMatchObject({ met: true, label: "Turning Movement" });
    expect(only(screen(many(4, "0001", 2024, { type: "turn" }))).criteria.impact.met).toBe(false);
  });
  it("types are never added together (3 angle + 3 turning + 3 head-on = no flag)", () => {
    const f = [...many(3, "0001", 2024, { type: "angle" }), ...many(3, "0001", 2024, { type: "turn" }), ...many(3, "0001", 2024, { type: "head" })];
    expect(only(screen(f)).criteria.impact.met).toBe(false);
  });
  it("other collision types do not count toward it", () => {
    expect(only(screen(many(8, "0001", 2024, { type: "smv" }))).criteria.impact.met).toBe(false);
  });
});

describe("criterion 4: rear-end, sideswipe (10 or more of one type)", () => {
  it("9 rear-end collisions do not flag, 10 do", () => {
    expect(only(screen(many(9, "0001", 2024, { type: "rear" }))).criteria.rear.met).toBe(false);
    expect(only(screen(many(10, "0001", 2024, { type: "rear" }))).criteria.rear).toMatchObject({ met: true, count: 10, label: "Rear-End" });
  });
  it("sideswipe works the same way, and the two are not added together", () => {
    expect(only(screen(many(10, "0001", 2024, { type: "side" }))).criteria.rear).toMatchObject({ met: true, label: "Sideswipe" });
    const f = [...many(6, "0001", 2024, { type: "rear" }), ...many(5, "0001", 2024, { type: "side" })];
    expect(only(screen(f)).criteria.rear.met).toBe(false);   // 6 + 5 = 11, but neither type reaches 10
  });
  it("the threshold for rear-end is 10, not 5", () => {
    expect(only(screen(many(5, "0001", 2024, { type: "rear" }))).flagged).toBe(false);
  });
});

describe("locations", () => {
  it("are kept apart by Geo_ID, intersections and mid-block segments alike", () => {
    const f = [
      ...many(5, "0001", 2024, { type: "angle" }),
      ...many(5, "__3Z094A", 2024, { type: "angle", name: "BANK ST btwn A ST & B ST (__3Z094A)" }),
    ];
    const res = screen(f);
    expect(res.locations).toHaveLength(2);
    const mid = res.locations.find(l => l.key === "gid:__3Z094A");
    expect(mid.midblock).toBe(true);
    expect(mid.name).toBe("BANK ST btwn A ST & B ST");
    expect(res.locations.find(l => l.key === "gid:0001").midblock).toBe(false);
    // 5 + 5 angle collisions at two locations are NOT 10 at one
    expect(res.locations.every(l => l.counts.total === 5)).toBe(true);
  });
  it("are ranked by criteria met, then collisions, then name", () => {
    const f = [
      ...many(5, "0001", 2024, { type: "angle", name: "B ST @ X ST (0001)" }),                          // 1 criterion, 5 collisions
      ...many(9, "0002", 2024, { type: "angle", sev: "fatal", name: "A ST @ X ST (0002)" }),            // 2 criteria, 9 collisions
      ...many(1, "0003", 2024, { name: "C ST @ X ST (0003)" }),                                         // 0 criteria
      ...many(5, "0004", 2024, { type: "angle", name: "A ST @ Y ST (0004)" }),                          // 1 criterion, 5 collisions
      ...many(5, "0005", 2024, { type: "angle", name: "Z ST @ X ST (0005)" }),                          // 1 criterion, 20 collisions
      ...many(15, "0005", 2024, { type: "smv", name: "Z ST @ X ST (0005)" }),
    ];
    // 0002 has the most criteria although it has fewer collisions than 0005; ties on criteria go to more
    // collisions (0005), then to the name (A before B)
    expect(screen(f).locations.map(l => l.key)).toEqual(["gid:0002", "gid:0005", "gid:0004", "gid:0001", "gid:0003"]);
  });
  it("totals count flagged locations out of the locations that have collisions in the window", () => {
    const f = [...many(5, "0001", 2024), ...many(1, "0002", 2024), ...many(1, "0003", 2024, { ped: 1 })];
    expect(screen(f).totals).toMatchObject({ locations: 3, flagged: 2 });
  });
});

// ── An independent implementation, written from the criteria text, for comparison ─────────────
function oracle(features, dataYears, n) {
  // "the last n years of data": sort the years that exist, newest first, take n
  const inWindow = new Set([...dataYears].sort((a, b) => b - a).slice(0, n));
  const out = new Map();
  for (const f of features) {
    const p = f.properties;
    const gid = String(p.Geo_ID).trim();
    if (!inWindow.has(Number(p.Accident_Year))) continue;
    if (!out.has(gid)) out.set(gid, { total: 0, vru: 0, fatal: 0, head: 0, angle: 0, turn: 0, rear: 0, side: 0 });
    const o = out.get(gid);
    o.total++;
    if (Number(p.num_of_pedestrians) > 0 || Number(p.num_of_bicycles) > 0) o.vru++;
    if (/^01/.test(String(p.Classification_Of_Accident)) || /fatal/i.test(String(p.Max_Injury))) o.fatal++;
    else if (/major/i.test(String(p.Max_Injury))) o.fatal++;      // criterion 2 counts fatal and major together
    const t = String(p.Initial_Impact_Type);
    if (/approaching/i.test(t)) o.head++;
    else if (/angle/i.test(t)) o.angle++;
    else if (/turning/i.test(t)) o.turn++;
    else if (/rear/i.test(t)) o.rear++;
    else if (/sideswipe/i.test(t)) o.side++;
  }
  for (const o of out.values()) {
    o.c1 = o.vru >= 1;
    o.c2 = o.fatal >= 1;
    o.c3 = Math.max(o.head, o.angle, o.turn) >= 5;
    o.c4 = Math.max(o.rear, o.side) >= 10;
    o.met = [o.c1, o.c2, o.c3, o.c4].filter(Boolean).length;
  }
  return out;
}

function compare(features, dataYears, n) {
  const got = screenLocations(features, { dataYears, windowYears: n });
  const want = oracle(features, dataYears, n);
  expect(got.locations.length).toBe(want.size);
  for (const loc of got.locations) {
    const o = want.get(loc.key.replace(/^gid:/, ""));
    expect(o, loc.key).toBeDefined();
    expect(loc.counts.total, loc.key).toBe(o.total);
    expect([loc.criteria.vru.met, loc.criteria.severe.met, loc.criteria.impact.met, loc.criteria.rear.met], loc.key)
      .toEqual([o.c1, o.c2, o.c3, o.c4]);
    expect(loc.metCount, loc.key).toBe(o.met);
  }
  expect(got.totals.flagged).toBe([...want.values()].filter(o => o.met > 0).length);
}

describe("against an independent calculation", () => {
  // Counts hover around the thresholds (0-12 of each type) so that off-by-one errors show up.
  // Years are drawn from the years that exist, so the window really does jump over the gap.
  const YEARS_WITH_GAP = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2024, 2025];
  function nearThreshold(seed) {
    const rnd = mulberry32(seed);
    const feats = [];
    for (let i = 0; i < 250; i++) {
      const geo = String(i).padStart(7, "0");
      for (const [type, max] of [["angle", 7], ["turn", 7], ["head", 7], ["rear", 13], ["side", 13]]) {
        const n = Math.floor(rnd() * (max + 1));
        for (let k = 0; k < n; k++) {
          const year = YEARS_WITH_GAP[Math.floor(rnd() * YEARS_WITH_GAP.length)];
          feats.push(rec(geo, year, {
            type, sev: rnd() < 0.01 ? "fatal" : rnd() < 0.02 ? "major" : rnd() < 0.2 ? "minor" : "pdo",
            ped: rnd() < 0.01 ? 1 : 0, cyc: rnd() < 0.01 ? 1 : 0,
          }));
        }
      }
    }
    return feats;
  }

  for (const seed of [1, 2, 3]) {
    for (const n of [3, 5, 10]) {
      it(`threshold-hugging data, seed ${seed}, ${n}-year window`, () => {
        compare(nearThreshold(seed), YEARS_WITH_GAP, n);
      });
    }
  }

  for (const seed of [7, 42]) {
    it(`realistic synthetic dataset, seed ${seed}`, () => {
      // records that have a Geo_ID, so that grouping is the same plain Geo_ID grouping in both
      const named = makeDataset(seed, 300).features.filter(f => f.properties.Geo_ID);
      compare(named, LAYER_YEARS, 5);
      compare(named, LAYER_YEARS, 3);
    });
  }
});

describe("years that have data", () => {
  it("asks the service for the distinct years and returns them oldest first", async () => {
    const { log } = installFakeArcgis(makeDataset(5, 60).features);
    expect(await fetchDataYears()).toEqual([2017, 2018, 2019, 2020, 2021, 2022, 2024]);   // no 2023
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ returnDistinctValues: "true", returnGeometry: "false", outFields: "Accident_Year" });
  });
  it("fails loudly (so the caller can fall back) when the service errors", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status: 200 });
    await expect(fetchDataYears()).rejects.toThrow("nope");
  });
  it("returns null for nonsense or nothing", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ type: "FeatureCollection", features: [{ properties: { Accident_Year: "abc" } }] }), { status: 200 });
    expect(await fetchDataYears()).toBeNull();
    globalThis.fetch = async () => new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200 });
    expect(await fetchDataYears()).toBeNull();
  });
  it("copes with years that come back as text, in any order, with repeats", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ type: "FeatureCollection", features: [2024, "2022", 2022, "2021"].map(y => ({ properties: { Accident_Year: y } })) }), { status: 200 });
    expect(await fetchDataYears()).toEqual([2021, 2022, 2024]);
  });
});

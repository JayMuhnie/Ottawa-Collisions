import { describe, it, expect, beforeEach } from "vitest";
import { screenLocations, windowFor, KNOWN_MISSING_YEARS } from "../src/screening.js";
import { fetchLatestDataYear } from "../src/utils.js";
import { makeFeature, makeDataset, mulberry32 } from "./helpers/dataset.js";
import { installFakeArcgis } from "./helpers/fakeArcgis.js";

let oid = 1;
const TYPE = {
  head: "01 - Approaching", angle: "02 - Angle", rear: "03 - Rear end", side: "04 - Sideswipe",
  turn: "05 - Turning movement", smv: "07 - SMV other",
};
const SEV = { fatal: "01 - Fatal injury", injury: "02 - Non-fatal injury", pdo: "03 - P.D. only" };

// one collision at location `geo`
function rec(geo, year, { type = "angle", sev = "pdo", ped = 0, cyc = 0, name } = {}) {
  return makeFeature(oid++, 45.4 + (oid % 50) * 1e-5, -75.7, {
    Geo_ID: geo,
    Location: name ?? `MAIN ST @ BANK ST (${geo})`,
    Accident_Year: year,
    Initial_Impact_Type: TYPE[type],
    Classification_Of_Accident: SEV[sev],
    num_of_pedestrians: ped || null,
    num_of_bicycles: cyc || null,
  });
}
const many = (n, geo, year, opts) => Array.from({ length: n }, () => rec(geo, year, opts));
const screen = (features, o = {}) => screenLocations(features, { latestYear: 2024, ...o });
const only = (res) => { expect(res.locations).toHaveLength(1); return res.locations[0]; };

describe("window", () => {
  it("is the N calendar years ending at the latest year of data", () => {
    expect(windowFor(2024, 5)).toMatchObject({ from: 2020, to: 2024, years: [2020, 2021, 2022, 2023, 2024] });
    expect(windowFor(2024, 3).from).toBe(2022);
    expect(windowFor(2025, 5).from).toBe(2021);
  });
  it("counts only collisions inside the window (2020 in, 2019 out)", () => {
    const f = [...many(2, "0001", 2020), ...many(3, "0001", 2024), ...many(7, "0001", 2019)];
    const loc = only(screen(f));
    expect(loc.counts.total).toBe(5);
    expect(loc.outside).toBe(7);
  });
  it("a fatal collision just outside the window does not flag, a longer window does", () => {
    const f = [rec("0001", 2019, { sev: "fatal" }), rec("0001", 2022)];
    expect(only(screen(f)).criteria.fatal.met).toBe(false);
    expect(only(screen(f, { windowYears: 10 })).criteria.fatal.met).toBe(true);
    // a 3-year window (2022-2024) still contains the 2022 record
    expect(only(screen(f, { windowYears: 3 })).counts.total).toBe(1);
    // ...and a 2021 record is outside it
    expect(screen([rec("0001", 2021)], { windowYears: 3 }).locations).toHaveLength(0);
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

describe("the 2023 gap", () => {
  it("is reported as missing when the selection has no 2023 records", () => {
    expect(KNOWN_MISSING_YEARS).toContain(2023);
    const res = screen(many(2, "0001", 2022));
    expect(res.window.missing).toEqual([2023]);
    expect(res.window.years).toHaveLength(5);
  });
  it("is not reported once 2023 records exist (the City published them)", () => {
    expect(screen([rec("0001", 2023)]).window.missing).toEqual([]);
  });
  it("is not reported when the window does not reach 2023", () => {
    expect(screen(many(2, "0001", 2020), { latestYear: 2022 }).window.missing).toEqual([]);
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

describe("criterion 2: fatal", () => {
  it("one fatal collision flags", () => {
    const loc = only(screen([rec("0001", 2024, { sev: "fatal" })]));
    expect(loc.criteria.fatal).toEqual({ met: true, count: 1 });
  });
  it("non-fatal injuries are counted but do not flag", () => {
    const loc = only(screen(many(6, "0001", 2024, { sev: "injury", type: "smv" })));
    expect(loc.criteria.fatal.met).toBe(false);
    expect(loc.counts.injury).toBe(6);
    expect(loc.flagged).toBe(false);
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
  it("types are NOT added together by default (3 angle + 3 turning + 3 head-on = no flag)", () => {
    const f = [...many(3, "0001", 2024, { type: "angle" }), ...many(3, "0001", 2024, { type: "turn" }), ...many(3, "0001", 2024, { type: "head" })];
    expect(only(screen(f)).criteria.impact.met).toBe(false);
  });
  it("...but are in combined mode", () => {
    const f = [...many(2, "0001", 2024, { type: "angle" }), ...many(2, "0001", 2024, { type: "turn" }), ...many(1, "0001", 2024, { type: "head" })];
    expect(only(screen(f, { counting: "each" })).criteria.impact.met).toBe(false);
    const c = only(screen(f, { counting: "combined" })).criteria.impact;
    expect(c).toMatchObject({ met: true, count: 5 });
    expect(only(screen(f.slice(1), { counting: "combined" })).criteria.impact.met).toBe(false);   // 4 in total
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
  it("sideswipe works the same way, and the two are not added by default", () => {
    expect(only(screen(many(10, "0001", 2024, { type: "side" }))).criteria.rear).toMatchObject({ met: true, label: "Sideswipe" });
    const f = [...many(6, "0001", 2024, { type: "rear" }), ...many(5, "0001", 2024, { type: "side" })];
    expect(only(screen(f)).criteria.rear.met).toBe(false);
    expect(only(screen(f, { counting: "combined" })).criteria.rear).toMatchObject({ met: true, count: 11 });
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
function oracle(features, latest, n, counting) {
  const from = latest - n + 1;
  const out = new Map();
  for (const f of features) {
    const p = f.properties;
    const gid = String(p.Geo_ID).trim();
    const y = Number(p.Accident_Year);
    if (!(y >= from && y <= latest)) continue;
    if (!out.has(gid)) out.set(gid, { total: 0, vru: 0, fatal: 0, head: 0, angle: 0, turn: 0, rear: 0, side: 0 });
    const o = out.get(gid);
    o.total++;
    if (Number(p.num_of_pedestrians) > 0 || Number(p.num_of_bicycles) > 0) o.vru++;
    if (/^01/.test(String(p.Classification_Of_Accident))) o.fatal++;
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
    o.c3 = counting === "each" ? Math.max(o.head, o.angle, o.turn) >= 5 : o.head + o.angle + o.turn >= 5;
    o.c4 = counting === "each" ? Math.max(o.rear, o.side) >= 10 : o.rear + o.side >= 10;
    o.met = [o.c1, o.c2, o.c3, o.c4].filter(Boolean).length;
  }
  return out;
}

function compare(features, latest, n, counting) {
  const got = screenLocations(features, { latestYear: latest, windowYears: n, counting });
  const want = oracle(features, latest, n, counting);
  expect(got.locations.length).toBe(want.size);
  for (const loc of got.locations) {
    const o = want.get(loc.key.replace(/^gid:/, ""));
    expect(o, loc.key).toBeDefined();
    expect(loc.counts.total, loc.key).toBe(o.total);
    expect([loc.criteria.vru.met, loc.criteria.fatal.met, loc.criteria.impact.met, loc.criteria.rear.met], loc.key)
      .toEqual([o.c1, o.c2, o.c3, o.c4]);
    expect(loc.metCount, loc.key).toBe(o.met);
  }
  expect(got.totals.flagged).toBe([...want.values()].filter(o => o.met > 0).length);
}

describe("against an independent calculation", () => {
  // Counts hover around the thresholds (0-12 of each type) so that off-by-one errors show up.
  function nearThreshold(seed) {
    const rnd = mulberry32(seed);
    const feats = [];
    for (let i = 0; i < 250; i++) {
      const geo = String(i).padStart(7, "0");
      for (const [type, max] of [["angle", 7], ["turn", 7], ["head", 7], ["rear", 13], ["side", 13]]) {
        const n = Math.floor(rnd() * (max + 1));
        for (let k = 0; k < n; k++) {
          const year = 2016 + Math.floor(rnd() * 10);   // 2016..2025: some before the window, one after
          feats.push(rec(geo, year, {
            type, sev: rnd() < 0.01 ? "fatal" : rnd() < 0.2 ? "injury" : "pdo",
            ped: rnd() < 0.01 ? 1 : 0, cyc: rnd() < 0.01 ? 1 : 0,
          }));
        }
      }
    }
    return feats;
  }

  for (const seed of [1, 2, 3]) {
    for (const counting of ["each", "combined"]) {
      for (const n of [3, 5, 10]) {
        it(`threshold-hugging data, seed ${seed}, ${counting}, ${n}-year window`, () => {
          compare(nearThreshold(seed), 2024, n, counting);
        });
      }
    }
  }

  for (const seed of [7, 42]) {
    it(`realistic synthetic dataset, seed ${seed}`, () => {
      // records that have a Geo_ID, so that grouping is the same plain Geo_ID grouping in both
      const named = makeDataset(seed, 300).features.filter(f => f.properties.Geo_ID);
      compare(named, 2024, 5, "each");
      compare(named, 2024, 5, "combined");
    });
  }
});

describe("latest year of data", () => {
  beforeEach(() => { installFakeArcgis(makeDataset(5, 60).features); });

  it("asks the service for the newest year and returns it", async () => {
    const { log } = installFakeArcgis(makeDataset(5, 60).features);
    expect(await fetchLatestDataYear()).toBe(2024);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ orderByFields: "Accident_Year DESC", resultRecordCount: "1", returnGeometry: "false" });
  });
  it("fails loudly (so the caller can fall back) when the service errors", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status: 200 });
    await expect(fetchLatestDataYear()).rejects.toThrow("nope");
  });
  it("returns null for nonsense", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ type: "FeatureCollection", features: [{ properties: { Accident_Year: "abc" } }] }), { status: 200 });
    expect(await fetchLatestDataYear()).toBeNull();
    globalThis.fetch = async () => new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200 });
    expect(await fetchLatestDataYear()).toBeNull();
  });
});

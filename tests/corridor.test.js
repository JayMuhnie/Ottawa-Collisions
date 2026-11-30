import { describe, it, expect, beforeEach } from "vitest";
import { makeDataset, makeFeature, destination, mulberry32 } from "./helpers/dataset.js";
import { installFakeArcgis } from "./helpers/fakeArcgis.js";
import { expectedCorridors, corridorMargin, idSet, setDiff } from "./helpers/oracle.js";
import { selectInCorridors, insideBoundary, outOfAreaKeys } from "../src/selection.js";
import { cleanLine, pointInCorridor, bandShapes, segmentBboxes, corridorLengthM, clampWidth } from "../src/corridor.js";
import { encodeState, decodeState, describeState, emptyFilters } from "../src/shareState.js";
import { describeBoundary } from "../src/excelExport.js";

const data = makeDataset(42, 500).features;
beforeEach(() => { installFakeArcgis(data); });

// a random multi-bend line starting near a real record, heading roughly one way
function randomLine(rnd, anchor, nPts) {
  const [lng, lat] = anchor.geometry.coordinates;
  const line = [[lat, lng]];
  let bearing = rnd() * 360;
  for (let i = 1; i < nPts; i++) {
    bearing += (rnd() - 0.5) * 100;
    const d = destination(line[i - 1][0], line[i - 1][1], bearing, 150 + rnd() * 700);
    line.push([d.lat, d.lng]);
  }
  return line;
}

describe("corridor geometry vs an independent spherical oracle", () => {
  it("agrees on thousands of random points (ignoring those within 0.3 m of the edge)", () => {
    const rnd = mulberry32(3);
    let checked = 0;
    for (let k = 0; k < 60; k++) {
      const line = randomLine(rnd, data[Math.floor(rnd() * data.length)], 2 + Math.floor(rnd() * 5));
      const half = [5, 15, 25, 50, 125][k % 5];
      for (let j = 0; j < 80; j++) {
        const v = line[Math.floor(rnd() * line.length)];
        const p = destination(v[0], v[1], rnd() * 360, rnd() * 400);
        const margin = corridorMargin(p.lat, p.lng, line, half);
        if (Math.abs(margin) < 0.3) continue;
        expect(pointInCorridor(p.lat, p.lng, line, half), `line ${k} pt ${j} margin ${margin}`).toBe(margin <= 0);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it("a straight street: inside at half width, outside just past it; flat ends", () => {
    const a = [45.42, -75.70], b = destination(a[0], a[1], 90, 400), line = [a, [b.lat, b.lng]];
    const at = (along, across) => { const p = destination(...Object.values(destination(a[0], a[1], 90, along)), 0, across); return [p.lat, p.lng]; };
    expect(pointInCorridor(...at(200, 24), line, 25)).toBe(true);
    expect(pointInCorridor(...at(200, 26), line, 25)).toBe(false);
    expect(pointInCorridor(...at(200, -24), line, 25)).toBe(true);       // either side
    expect(pointInCorridor(...at(-5, 0), line, 25)).toBe(false);         // before the start: flat end
    expect(pointInCorridor(...at(405, 0), line, 25)).toBe(false);        // past the end
    expect(pointInCorridor(...at(399, 0), line, 25)).toBe(true);
  });

  it("bends are rounded: a point beyond the outside of a corner is covered only by the round join", () => {
    const a = [45.42, -75.70], b = destination(a[0], a[1], 90, 300), c = destination(b.lat, b.lng, 180, 300);
    const line = [a, [b.lat, b.lng], [c.lat, c.lng]];
    const out = destination(b.lat, b.lng, 45, 20);                      // beyond the outer corner, 20 m from the bend
    expect(pointInCorridor(out.lat, out.lng, line, 25)).toBe(true);
    const far = destination(b.lat, b.lng, 45, 30);
    expect(pointInCorridor(far.lat, far.lng, line, 25)).toBe(false);
  });

  it("degenerate input is safe", () => {
    expect(pointInCorridor(45.4, -75.7, [], 25)).toBe(false);
    expect(pointInCorridor(45.4, -75.7, [[45.4, -75.7]], 25)).toBe(false);
    expect(pointInCorridor(45.4, -75.7, [[45.4, -75.7], [45.4, -75.7]], 25)).toBe(true);   // zero-length line: a point with a flat... within reach
  });
});

describe("selectInCorridors vs the oracle (through the fake City service)", () => {
  const rnd = mulberry32(21);
  const cases = [];
  for (let i = 0; i < 25; i++) {
    const nLines = 1 + (i % 3);
    const lines = Array.from({ length: nLines }, () => randomLine(rnd, data[Math.floor(rnd() * data.length)], 2 + Math.floor(rnd() * 4)));
    cases.push([lines, [20, 40, 50, 80, 150][i % 5], i % 4 !== 3]);
  }
  it.each(cases)("random corridors %#", async (lines, widthM, whole) => {
    const r = await selectInCorridors(lines, widthM, { wholeIntersections: whole });
    // drop records the oracle calls borderline (within 0.3 m of the edge) from the comparison
    const half = widthM / 2;
    const borderline = new Set(data.filter(f => {
      const [x, y] = f.geometry.coordinates;
      return lines.some(v => Math.abs(corridorMargin(y, x, v, half)) < 0.3);
    }).map(f => f.properties.OBJECTID));
    const exp = expectedCorridors(data, lines, widthM, whole);
    const got = idSet(r.features);
    expect(setDiff(got, exp.finalIds).filter(id => !borderline.has(id))).toEqual([]);
    expect(setDiff(exp.finalIds, got).filter(id => !borderline.has(id))).toEqual([]);
    expect(r.features.length).toBe(got.size);                      // no duplicates, even where lines overlap
    if (!whole) expect(r.outOfAreaIds).toEqual([]);
  });

  it("two overlapping corridors never double count a record", async () => {
    const f = makeFeature(900001, 45.42, -75.70, { Geo_ID: "0000001", Location: "A @ B (0000001)" });
    installFakeArcgis([f]);
    const line = [[45.4195, -75.70], [45.4205, -75.70]];
    const r = await selectInCorridors([line, line, [[45.4198, -75.7003], [45.4202, -75.6997]]], 40);
    expect(r.features).toHaveLength(1);
  });

  it("with whole intersections on, a record outside the band but sharing a location is pulled in and flagged", async () => {
    const near = makeFeature(900001, 45.42, -75.70, { Geo_ID: "0000009", Location: "X @ Y (0000009)" });
    const farSame = makeFeature(900002, 45.4215, -75.70, { Geo_ID: "0000009", Location: "X @ Y (0000009)" });   // ~165 m away, same location
    const other = makeFeature(900003, 45.4216, -75.70, { Geo_ID: "0000010", Location: "Z @ Y (0000010)" });
    installFakeArcgis([near, farSame, other]);
    const line = [[45.4195, -75.7], [45.4205, -75.7]];
    const on = await selectInCorridors([line], 50, { wholeIntersections: true });
    expect(idSet(on.features)).toEqual(new Set([900001, 900002]));
    expect(on.outOfAreaIds.map(Number)).toEqual([900002]);
    const off = await selectInCorridors([line], 50, { wholeIntersections: false });
    expect(idSet(off.features)).toEqual(new Set([900001]));
  });

  it("the out-of-area flag always matches the drawn corridor", async () => {
    const lines = [randomLine(mulberry32(5), data[10], 3)];
    const r = await selectInCorridors(lines, 60);
    const boundary = { type: "corridor", corridors: lines, widthM: 60 };
    const flagged = outOfAreaKeys(r.features, boundary);
    const fromService = new Set(r.outOfAreaIds.map(String));
    const mismatch = [...flagged].filter(k => !fromService.has(k)).concat([...fromService].filter(k => !flagged.has(k)));
    const borderline = r.features.filter(f => { const [x, y] = f.geometry.coordinates; return Math.abs(corridorMargin(y, x, lines[0], 30)) < 0.3; }).map(f => String(f.properties.OBJECTID));
    expect(mismatch.filter(k => !borderline.includes(k))).toEqual([]);
    r.features.forEach(f => expect(typeof insideBoundary(f, boundary)).toBe("boolean"));
  });

  it("a long diagonal is fetched as several small boxes, not one big one", () => {
    const a = [45.30, -75.90], b = [45.50, -75.50];
    const boxes = segmentBboxes([a, [45.40, -75.70], b], 25);
    expect(boxes).toHaveLength(2);
    const area = (x) => (x.maxLat - x.minLat) * (x.maxLng - x.minLng);
    const whole = (45.50 - 45.30) * (-75.50 + 75.90);
    expect(boxes.reduce((s, x) => s + area(x), 0)).toBeLessThan(whole * 0.6);
  });

  it("every selected record is inside its fetch box (no record is missed by the box)", () => {
    const rnd = mulberry32(9);
    for (let k = 0; k < 200; k++) {
      const line = randomLine(rnd, data[Math.floor(rnd() * data.length)], 2 + Math.floor(rnd() * 3));
      const half = 25;
      const boxes = segmentBboxes(line, half);
      for (let j = 0; j < 40; j++) {
        const v = line[Math.floor(rnd() * line.length)];
        const p = destination(v[0], v[1], rnd() * 360, rnd() * 80);
        if (!pointInCorridor(p.lat, p.lng, line, half)) continue;
        expect(boxes.some(b => p.lat >= b.minLat && p.lat <= b.maxLat && p.lng >= b.minLng && p.lng <= b.maxLng)).toBe(true);
      }
    }
  });
});

describe("drawing helpers", () => {
  it("band shapes: a rectangle per segment, a circle at each bend, rectangles are the right width", () => {
    const a = [45.42, -75.70], b = destination(a[0], a[1], 90, 300), c = destination(b.lat, b.lng, 0, 200);
    const { rects, circles } = bandShapes([a, [b.lat, b.lng], [c.lat, c.lng]], 25);
    expect(rects).toHaveLength(2);
    expect(circles).toEqual([[b.lat, b.lng]]);
    const R = 6371000, d = (p, q) => Math.hypot((p[0] - q[0]) * 111195, (p[1] - q[1]) * 111195 * Math.cos(45.42 * Math.PI / 180));
    expect(d(rects[0][0], rects[0][3])).toBeCloseTo(50, 0);
    expect(d(rects[0][0], rects[0][1])).toBeCloseTo(300, 0);
  });
  it("length and width limits", () => {
    const a = [45.42, -75.70], b = destination(a[0], a[1], 90, 400);
    expect(corridorLengthM([a, [b.lat, b.lng]])).toBeCloseTo(400, 0);
    expect(clampWidth(1)).toBe(10);
    expect(clampWidth(99999)).toBe(500);
    expect(clampWidth("abc")).toBe(50);
  });
});

describe("share link and labels", () => {
  const boundary = { type: "corridor", corridors: [[[45.42, -75.7], [45.43, -75.69]], [[45.41, -75.71], [45.415, -75.72], [45.42, -75.73]]], widthM: 50, wholeIntersections: true };
  it("round trip, including several lines and the intersections switch", () => {
    const state = { boundary, filters: emptyFilters(), excluded: ["gid:0002250"] };
    expect(decodeState(encodeState(state))).toEqual(state);
    const off = { ...state, boundary: { ...boundary, wholeIntersections: false } };
    expect(encodeState(off)).toContain("n=0");
    expect(decodeState(encodeState(off)).boundary.wholeIntersections).toBe(false);
  });
  it.each([
    "?m=corridor", "?m=corridor&w=50", "?m=corridor&w=50&l=45.4,-75.7", "?m=corridor&w=abc&l=45.4,-75.7;45.5,-75.6",
    "?m=corridor&w=50&l=95,-75;45,-75", "?m=corridor&w=50&l=x,y;45,-75",
    "?m=corridor&w=50" + Array.from({ length: 25 }, () => "&l=45.4,-75.7;45.5,-75.6").join(""),
  ])("ignores a bad link: %s", (s) => expect(decodeState(s)).toBeNull());
  it("clamps an absurd width", () => {
    expect(decodeState("?m=corridor&w=99999&l=45.4,-75.7;45.5,-75.6").boundary.widthM).toBe(500);
  });
  it("describes the selection", () => {
    expect(describeState({ boundary })).toBe("2 corridors, 50 m wide");
    expect(describeBoundary(boundary)).toBe("Corridor: 2 lines, 50 m wide");
  });
});

describe("slow double-click leaves a twin point", () => {
  it("cleanLine drops points on top of the previous one, keeps real bends", () => {
    const a = [45.42, -75.70], b = destination(a[0], a[1], 90, 300), twin = destination(b.lat, b.lng, 45, 1);
    const line = [a, [b.lat, b.lng], [twin.lat, twin.lng]];
    expect(cleanLine(line)).toEqual([a, [b.lat, b.lng]]);
    const c = destination(b.lat, b.lng, 180, 100);
    expect(cleanLine([a, [b.lat, b.lng], [c.lat, c.lng]])).toHaveLength(3);
    expect(cleanLine([a, a])).toEqual([a]);
  });
  it("without the clean-up the end would be round (extra records), with it the end is flat", () => {
    const a = [45.42, -75.70], b = destination(a[0], a[1], 90, 300), twin = destination(b.lat, b.lng, 90, 0.5);
    const dirty = [a, [b.lat, b.lng], [twin.lat, twin.lng]];
    const past = destination(b.lat, b.lng, 90, 15);                  // 15 m beyond where the line stops, on its axis
    expect(pointInCorridor(past.lat, past.lng, dirty, 25)).toBe(true);                // the round-end bug
    expect(pointInCorridor(past.lat, past.lng, cleanLine(dirty), 25)).toBe(false);    // flat end
  });
});

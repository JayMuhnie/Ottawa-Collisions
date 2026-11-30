import { describe, it, expect } from "vitest";
import { locationCircles, worstSeverity, circleRadius, sizeLegendCounts, labelFits } from "../src/circles.js";
import { makeFeature, destination } from "./helpers/dataset.js";

const at = (id, geo, name, extra = {}, lat = 45.42, lng = -75.7) => makeFeature(id, lat, lng, { Geo_ID: geo, Location: name, ...extra });
const FATAL = { Classification_Of_Accident: "01 - Fatal injury", Max_Injury: "Fatal" };
const MAJOR = { Classification_Of_Accident: "02 - Non-fatal injury", Max_Injury: "Major" };
const PDO = { Classification_Of_Accident: "03 - P.D. only", Max_Injury: "None" };

describe("locationCircles", () => {
  const feats = [
    ...Array.from({ length: 5 }, (_, i) => at(i + 1, "0001", "A ST @ B ST (0001)", PDO, 45.42 + i * 1e-5)),
    at(10, "0001", "A ST @ B ST (0001)", MAJOR),
    ...Array.from({ length: 2 }, (_, i) => at(20 + i, "0002", "C ST @ D ST (0002)", PDO, 45.43, -75.7)),
    at(30, "0003", "E ST @ F ST (0003)", FATAL, 45.44, -75.7),
  ];
  const r = locationCircles(feats);
  it("makes one circle per location, biggest first", () => {
    expect(r.circles.map(c => c.count)).toEqual([6, 2, 1]);
    expect(r.circles.map(c => c.name)).toEqual(["A ST @ B ST", "C ST @ D ST", "E ST @ F ST"]);
  });
  it("colours each by the most serious collision there", () => {
    expect(r.circles.map(c => c.sev)).toEqual(["Major Injury", "Property Damage Only", "Fatal"]);
    expect(new Set(r.circles.map(c => c.color)).size).toBe(3);
  });
  it("puts each at the middle of its collisions", () => {
    const a = r.circles[0];
    expect(a.lat).toBeGreaterThan(45.42); expect(a.lat).toBeLessThan(45.4201);
  });
  it("counts add up to the collisions that have a location, and says how many are left out", () => {
    expect(r.placed).toBe(9); expect(r.unplaced).toBe(0); expect(r.total).toBe(9);
    const far = makeFeature(99, 46.5, -75.0, {});        // no Geo_ID, no Location, nowhere near any location
    const r2 = locationCircles([...feats, far]);
    expect(r2.placed).toBe(9); expect(r2.unplaced).toBe(1); expect(r2.total).toBe(10);
  });
  it("matches the location grouping used everywhere else (same counts as the Locations list)", () => {
    // nearby un-named records are attached to the location, exactly as in the report's tables
    const near = destination(45.42, -75.7, 0, 10);
    const r3 = locationCircles([at(1, "0001", "A ST @ B ST (0001)", PDO), makeFeature(2, near.lat, near.lng, {})]);
    expect(r3.circles[0].count).toBe(2); expect(r3.unplaced).toBe(0);
  });
  it("handles nothing", () => {
    expect(locationCircles([])).toEqual({ circles: [], placed: 0, unplaced: 0, total: 0 });
    expect(locationCircles(undefined).circles).toEqual([]);
  });
});

describe("worstSeverity", () => {
  it("picks the most serious", () => {
    expect(worstSeverity([at(1, "1", "X", PDO), at(2, "1", "X", MAJOR), at(3, "1", "X", PDO)])).toBe("Major Injury");
    expect(worstSeverity([at(1, "1", "X", MAJOR), at(2, "1", "X", FATAL)])).toBe("Fatal");
    expect(worstSeverity([at(1, "1", "X", PDO)])).toBe("Property Damage Only");
    expect(worstSeverity([])).toBe("Unknown");
  });
});

describe("circleRadius", () => {
  it("makes AREA proportional to the count (4 collisions = 4x the area of 1, so 2x the radius)", () => {
    const r1 = circleRadius(25, 100, { min: 0, max: 20 }), r4 = circleRadius(100, 100, { min: 0, max: 20 });
    expect(r4).toBeCloseTo(20); expect(r1).toBeCloseTo(10);
    expect((r4 * r4) / (r1 * r1)).toBeCloseTo(4);
  });
  it("is never smaller than the minimum, so one collision is still visible", () => {
    expect(circleRadius(1, 400, { min: 5, max: 24 })).toBe(5);
    expect(circleRadius(0, 10)).toBe(5); expect(circleRadius(3, 0)).toBe(5);
  });
  it("the biggest location gets the maximum", () => expect(circleRadius(37, 37, { min: 5, max: 24 })).toBe(24));
  it("a bigger count is never a smaller circle", () => {
    let prev = 0; for (let n = 1; n <= 60; n++) { const r = circleRadius(n, 60); expect(r).toBeGreaterThanOrEqual(prev); prev = r; }
  });
});

describe("size key", () => {
  it("shows the biggest circle and smaller ones, as whole numbers, biggest first", () => {
    expect(sizeLegendCounts(20)).toEqual([20, 10, 4]);
    expect(sizeLegendCounts(1)).toEqual([1]);
    expect(sizeLegendCounts(2)).toEqual([2]);
    expect(sizeLegendCounts(3)).toEqual([3, 2, 1]);
    const k = sizeLegendCounts(137); expect(k[0]).toBe(137); expect(k.every(Number.isInteger)).toBe(true);
  });
  it("labels only circles big enough to hold the number", () => {
    expect(labelFits(4, 1)).toBe(false);
    expect(labelFits(12, 5)).toBe(true);
    expect(labelFits(13, 100)).toBe(true);
    expect(labelFits(9, 1000)).toBe(false);
  });
});

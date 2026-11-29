import { describe, it, expect } from "vitest";
import { encodeState, decodeState, describeState, emptyFilters } from "../src/shareState.js";
import { mulberry32 } from "./helpers/dataset.js";

const radius = { type: "radius", lat: 45.4215, lng: -75.6972, radiusKm: 0.25 };
const poly = { type: "polygon", vertices: [[45.42, -75.7], [45.42, -75.69], [45.43, -75.69], [45.435, -75.705]] };

describe("round trip", () => {
  it("radius with filters and exclusions comes back exactly", () => {
    const state = { boundary: radius, filters: { years: ["2019", "2020"], types: ["Turning Movement", "Head-On"], severity: ["Fatal"], involvement: ["pedestrian"] },
      excluded: ["gid:0002250", "loc:O'CONNOR ST & X, Y"] };
    const url = encodeState(state);
    expect(url.startsWith("?m=radius&c=45.421500,-75.697200&r=250")).toBe(true);
    expect(decodeState(url)).toEqual(state);
  });
  it("polygon", () => {
    const state = { boundary: poly, filters: emptyFilters(), excluded: [] };
    expect(decodeState(encodeState(state))).toEqual(state);
  });
  it("random areas keep 0.1 m precision, radius to the metre", () => {
    const r = mulberry32(5);
    for (let i = 0; i < 200; i++) {
      const b = { type: "radius", lat: 45 + r(), lng: -76 + r(), radiusKm: Math.round(50 + r() * 4000) / 1000 };
      const d = decodeState(encodeState({ boundary: b, filters: emptyFilters(), excluded: [] })).boundary;
      expect(Math.abs(d.lat - b.lat)).toBeLessThan(1e-6);
      expect(Math.abs(d.lng - b.lng)).toBeLessThan(1e-6);
      expect(d.radiusKm).toBeCloseTo(b.radiusKm, 3);
    }
  });
  it("nothing selected -> nothing to share", () => {
    expect(encodeState({ boundary: null, filters: emptyFilters(), excluded: [] })).toBe("");
  });
  it("a long polygon with many exclusions still produces a modest link", () => {
    const vertices = Array.from({ length: 60 }, (_, i) => [45.4 + i * 1e-4, -75.7 + (i % 7) * 1e-4]);
    const url = encodeState({ boundary: { type: "polygon", vertices }, filters: emptyFilters(), excluded: Array.from({ length: 40 }, (_, i) => `gid:${String(i).padStart(7, "0")}`) });
    expect(url.length).toBeLessThan(3500);
    expect(decodeState(url).boundary.vertices).toHaveLength(60);
  });
});

describe("untrusted input", () => {
  it.each([
    "", "?", "?m=circle", "?m=radius", "?m=radius&c=45,-75", "?m=radius&c=abc,def&r=250", "?m=radius&c=95,-75&r=250",
    "?m=radius&c=45,-200&r=250", "?m=radius&c=45,-75&r=abc", "?m=polygon&p=45,-75;45,-74", "?m=polygon&p=45,-75;45,-74;x,y",
    "?m=polygon&p=" + Array.from({ length: 300 }, () => "45,-75").join(";"),
    "?m=radius&c=NaN,NaN&r=1", "?m=radius&c=1e999,1&r=100",
  ])("ignores %s", (s) => expect(decodeState(s)).toBeNull());
  it("clamps an absurd radius instead of trusting it", () => {
    expect(decodeState("?m=radius&c=45.4,-75.7&r=99999999").boundary.radiusKm).toBe(20);
    expect(decodeState("?m=radius&c=45.4,-75.7&r=1").boundary.radiusKm).toBe(0.05);
  });
  it("filter values are plain strings, never executed or interpreted", () => {
    const s = decodeState("?m=radius&c=45.4,-75.7&r=250&y=%3Cscript%3E&x=__proto__");
    expect(s.filters.years).toEqual(["<script>"]);
    expect(s.excluded).toEqual(["__proto__"]);
    expect(({}).polluted).toBeUndefined();
  });
});

describe("describeState", () => {
  it("is short and readable", () => {
    expect(describeState({ boundary: radius })).toBe("250 m around 45.42150, -75.69720");
    expect(describeState({ boundary: poly })).toBe("Polygon · 4 points");
  });
});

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

describe("map view and map style in the link", () => {
  const base = { boundary: radius, filters: emptyFilters(), excluded: [] };
  it("the view comes back to the metre, and the link reads by eye", () => {
    const state = { ...base, view: { lat: 45.4215, lng: -75.6972, zoom: 15 } };
    const url = encodeState(state);
    expect(url).toContain("&v=45.42150,-75.69720,15");
    expect(decodeState(url)).toEqual(state);
  });
  it("a fractional zoom is kept to two decimals", () => {
    expect(decodeState(encodeState({ ...base, view: { lat: 45.4, lng: -75.7, zoom: 14.456 } })).view.zoom).toBe(14.46);
  });
  it.each([
    [{ mode: "heat", basis: "frequency" }, "&d=heat"],
    [{ mode: "heat", basis: "severity" }, "&d=heat&b=severity"],
    [{ mode: "circles" }, "&d=circles"],
  ])("the map style %j", (display, part) => {
    const url = encodeState({ ...base, display });
    expect(url).toContain(part);
    expect(decodeState(url).display).toEqual(display);
  });
  it("the usual dots and icons add nothing to the link, and an old link has neither key", () => {
    expect(encodeState({ ...base, display: null })).not.toMatch(/[?&][dbv]=/);
    const old = decodeState(encodeState(base));
    expect(old).toEqual(base);
    expect("view" in old).toBe(false);
    expect("display" in old).toBe(false);
  });
  it("the severity basis is only written (and read) with the heat map", () => {
    expect(encodeState({ ...base, display: { mode: "circles", basis: "severity" } })).not.toContain("b=");
    expect(decodeState("?m=radius&c=45.4,-75.7&r=250&d=circles&b=severity").display).toEqual({ mode: "circles" });
  });
  it("an unknown basis means frequency", () => {
    expect(decodeState("?m=radius&c=45.4,-75.7&r=250&d=heat&b=banana").display).toEqual({ mode: "heat", basis: "frequency" });
  });
  it("a view with nothing selected is not shared", () => {
    expect(encodeState({ boundary: null, filters: emptyFilters(), excluded: [], view: { lat: 45.4, lng: -75.7, zoom: 12 }, display: { mode: "circles" } })).toBe("");
  });
  it.each(["v=95,-75,12", "v=45,-200,12", "v=45,-75", "v=45,-75,abc", "v=45,-75,99", "v=45,-75,-1", "v=NaN,1,5", "v=a,b,c", "v=", "d=sparkles", "d=HEAT", "d=<script>"])(
    "ignores a bad %s and still opens the area", (bad) => {
      const s = decodeState(`?m=radius&c=45.4,-75.7&r=250&${bad}`);
      expect(s.boundary.type).toBe("radius");
      expect(s.view).toBeUndefined();
      expect(s.display).toBeUndefined();
    });
  it("the colour theme is never written into a link, and one found in a link is ignored", () => {
    const url = encodeState({ ...base, view: { lat: 45.4, lng: -75.7, zoom: 12 }, display: { mode: "heat", basis: "severity" }, theme: "sand", scheme: "sand" });
    expect(url).not.toMatch(/theme|scheme|sand|graphite/i);
    const s = decodeState("?m=radius&c=45.4,-75.7&r=250&theme=light&scheme=sand");
    expect(JSON.stringify(s)).not.toMatch(/theme|scheme|sand/i);
  });
});

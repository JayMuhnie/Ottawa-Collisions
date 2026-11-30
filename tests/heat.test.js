import { describe, it, expect } from "vitest";
import { heatWeight, featureHeatWeight, gradientLut, colorize, heatPoints, drawHeat, HEAT_GRADIENT } from "../src/heat.js";
import { renderStaticMap, HEAT_LEGEND_TITLE } from "../src/staticMap.js";
import { makeFeature, mulberry32, destination } from "./helpers/dataset.js";

describe("heat weights", () => {
  it("fatal counts most, then major, then minor and unknown-level injuries, then everything else", () => {
    expect(["Fatal", "Major Injury", "Minor/Minimal Injury", "Injury (level unknown)", "Property Damage Only", "Non-Reportable", "Unknown"].map(heatWeight))
      .toEqual([1, 0.8, 0.5, 0.5, 0.3, 0.3, 0.3]);
  });
  it("a collision's weight comes from its severity", () => {
    const f = (cls, max) => makeFeature(1, 45.4, -75.7, { Classification_Of_Accident: cls, Max_Injury: max });
    expect(featureHeatWeight(f("01 - Fatal injury", "Fatal"))).toBe(1);
    expect(featureHeatWeight(f("02 - Non-fatal injury", "Major"))).toBe(0.8);
    expect(featureHeatWeight(f("02 - Non-fatal injury", "Minimal"))).toBe(0.5);
    expect(featureHeatWeight(f("03 - P.D. only", "None"))).toBe(0.3);
  });
});

describe("colour ramp", () => {
  const lut = gradientLut();
  const at = (i) => [...lut.slice(i * 4, i * 4 + 3)];
  const hex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  it("has 256 opaque colours", () => { expect(lut.length).toBe(1024); for (let i = 0; i < 256; i++) expect(lut[i * 4 + 3]).toBe(255); });
  it("hits each stop's colour at its position", () => {
    Object.entries(HEAT_GRADIENT).forEach(([pos, c]) => {
      const i = Math.round(Number(pos) * 255);
      at(i).forEach((v, k) => expect(Math.abs(v - hex(c)[k])).toBeLessThanOrEqual(3));
    });
  });
  it("runs cool to hot: blue at the bottom, red at the top, and holds the end colours", () => {
    expect(at(0)).toEqual(hex("#023e8a"));
    expect(at(255)).toEqual(hex("#e74c3c"));
    expect(at(20)).toEqual(hex("#023e8a"));        // below the first stop
  });
  it("blends between stops", () => {
    const mid = at(Math.round(0.5 * 255));
    expect(mid[0]).toBeGreaterThan(hex("#0077b6")[0]); expect(mid[0]).toBeLessThan(hex("#f1c40f")[0]);
  });
});

describe("colorize", () => {
  const lut = gradientLut();
  const px = (alphas) => { const d = new Uint8ClampedArray(alphas.length * 4); alphas.forEach((a, i) => { d[i * 4 + 3] = a; }); return d; };
  it("does nothing when nothing was drawn", () => { const d = px([0, 0, 0]); expect(colorize(d, lut)).toBe(0); expect([...d]).toEqual(new Array(12).fill(0)); });
  it("the busiest pixel gets the hottest colour whatever the absolute level", () => {
    [255, 90, 20].forEach(peak => {
      const d = px([0, peak / 2, peak]);
      expect(colorize(d, lut)).toBe(peak);
      expect([...d.slice(8, 11)]).toEqual([...lut.slice(255 * 4, 255 * 4 + 3)]);
    });
  });
  it("leaves empty pixels empty, makes weaker pixels cooler and more see-through, and never fully opaque", () => {
    const d = px([0, 40, 200, 255]);
    colorize(d, lut);
    expect(d[3]).toBe(0);
    expect(d[7]).toBeLessThan(d[11]); expect(d[11]).toBeLessThanOrEqual(d[15]);
    expect(d[15]).toBeLessThanOrEqual(230);
    expect(d[4]).toBeLessThan(d[8]);            // red channel: weak is bluer (lower red) than strong
  });
});

describe("points to stamp", () => {
  const view = { width: 400, height: 300 };
  const project = (lat, lng) => [(lng + 75.7) * 10000, (45.4 - lat) * 10000];
  const f = (lat, lng, cls = "03 - P.D. only") => makeFeature(1, lat, lng, { Classification_Of_Accident: cls, Max_Injury: "None" });
  it("keeps collisions on the map, drops far-off ones, keeps ones just past the edge (their blob reaches in)", () => {
    // x = 0 is on the map; -29 and -31 are just inside and just outside the 30 px margin; the last is far away
    const pts = heatPoints([f(45.4, -75.7), f(45.4, -75.7029), f(45.4, -75.7031), f(45.4 + 0.5, -75.7)], view, project);
    expect(pts.map(p => Math.round(p.x))).toEqual([0, -29]);
    expect(pts[0]).toMatchObject({ w: 0.3 });
  });
  it("skips records with no location", () => {
    expect(heatPoints([{ geometry: null, properties: {} }, { properties: {} }], view, project)).toEqual([]);
  });
});

function fakeDeps() {
  const calls = { drawImage: 0, putImageData: 0, getImageData: 0, alphas: [], fillText: [], fillRect: 0, arc: 0 };
  const ctx = (w, h) => new Proxy({}, {
    get: (_, k) => {
      if (k === "getImageData") return (x, y, iw, ih) => { calls.getImageData++; const d = new Uint8ClampedArray(iw * ih * 4); for (let i = 3; i < d.length; i += 4 * 97) d[i] = 120; return { data: d }; };
      if (k === "putImageData") return () => { calls.putImageData++; };
      if (k === "drawImage") return () => { calls.drawImage++; };
      if (k === "arc") return () => { calls.arc++; };
      if (k === "fillRect") return () => { calls.fillRect++; };
      if (k === "fillText") return (t) => { calls.fillText.push(t); };
      if (k === "measureText") return (t) => ({ width: String(t).length * 5 });
      return () => {};
    },
    set: (_, k, v) => { if (k === "globalAlpha") calls.alphas.push(v); return true; },
  });
  return { calls, createCanvas: (w, h) => ({ getContext: () => ctx(w, h), toDataURL: () => "data:image/png;base64,FAKE" }), loadImage: async () => ({}) };
}

describe("drawing the heat", () => {
  it("stamps once per collision, with its weight as the opacity, then colours and lays the result on the map", () => {
    const deps = fakeDeps();
    const target = fakeDeps().createCanvas(10, 10).getContext("2d");
    const ok = drawHeat(target, deps, { points: [{ x: 10, y: 10, w: 1 }, { x: 20, y: 20, w: 0.3 }, { x: 30, y: 30, w: 0.8 }], W: 200, H: 100, dpr: 2 });
    expect(ok).toBe(true);
    expect(deps.calls.getImageData).toBe(1);
    expect(deps.calls.putImageData).toBe(1);
    expect(deps.calls.drawImage).toBe(3);                  // three stamps on the heat layer
    expect(deps.calls.alphas.slice(0, 3)).toEqual([1, 0.3, 0.8]);
  });
  it("draws nothing for no collisions", () => {
    const deps = fakeDeps();
    expect(drawHeat(fakeDeps().createCanvas(1, 1).getContext("2d"), deps, { points: [], W: 100, H: 100 })).toBe(false);
    expect(deps.calls.getImageData).toBe(0);
  });
});

describe("report map in heat mode", () => {
  const rnd = mulberry32(5);
  const features = Array.from({ length: 80 }, (_, i) => { const p = destination(45.42, -75.7, rnd() * 360, rnd() * 200); return makeFeature(i + 1, p.lat, p.lng); });
  const boundary = { type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 };
  it("shows the heat key instead of the severity key, and no dots", async () => {
    const deps = fakeDeps();
    const r = await renderStaticMap({ features, boundary, mode: "heat", deps, cartoKey: null });
    expect(r.mode).toBe("heat");
    expect(deps.calls.fillText).toContain(HEAT_LEGEND_TITLE);
    expect(deps.calls.fillText).toContain("Low"); expect(deps.calls.fillText).toContain("High");
    expect(deps.calls.fillText).not.toContain("Property Damage Only");
    expect(deps.calls.putImageData).toBe(1);
    expect(deps.calls.arc).toBeLessThanOrEqual(2);              // the selection circle (and the north arrow has none): no per-collision dots
  });
  it("points mode is unchanged and does no heat work", async () => {
    const deps = fakeDeps();
    const r = await renderStaticMap({ features, boundary, deps, cartoKey: null });
    expect(r.mode).toBe("points");
    expect(deps.calls.getImageData).toBe(0);
    expect(deps.calls.arc).toBeGreaterThanOrEqual(80);
  });
});

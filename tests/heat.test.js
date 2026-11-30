import { describe, it, expect } from "vitest";
import { heatWeight, featureHeatWeight, heatBasisOf, heatMinOpacity, heatPeak, epdoFactor, EPDO_FACTORS, DEFAULT_HEAT_BASIS, gradientLut, heatGradientCss, colorizeField, heatPoints, drawHeat, HEAT_GRADIENT } from "../src/heat.js";
import { renderStaticMap, HEAT_LEGEND_TITLE, HEAT_LEGEND_NOTES } from "../src/staticMap.js";
import { makeFeature, mulberry32, destination } from "./helpers/dataset.js";

describe("heat basis", () => {
  const SEVS = ["Fatal", "Major Injury", "Minor/Minimal Injury", "Injury (level unknown)", "Property Damage Only", "Non-Reportable", "Unknown"];
  it("defaults to frequency, and anything unrecognised means frequency", () => {
    expect(DEFAULT_HEAT_BASIS).toBe("frequency");
    expect([undefined, null, "", "bogus", 3, "frequency"].map(heatBasisOf)).toEqual(Array(6).fill("frequency"));
    expect(heatBasisOf("severity")).toBe("severity");
  });
  it("frequency: every collision weighs the same whatever its severity, and with no basis given", () => {
    const w = SEVS.map((x) => heatWeight(x, "frequency"));
    expect(new Set(w).size).toBe(1);
    expect(SEVS.map((x) => heatWeight(x))).toEqual(w);
  });
  it("severity: follows the EPDO factors, 100/100/10/1 (one fatal = 100 property-damage collisions)", () => {
    expect(EPDO_FACTORS).toMatchObject({ "Fatal": 100, "Major Injury": 100, "Minor/Minimal Injury": 10, "Property Damage Only": 1 });
    expect(epdoFactor("Fatal") / epdoFactor("Property Damage Only")).toBe(100);
    expect(epdoFactor("something new")).toBe(1);
    expect(heatWeight("Fatal", "severity") / heatWeight("Property Damage Only", "severity")).toBeCloseTo(100);
    expect(heatWeight("Minor/Minimal Injury", "severity") / heatWeight("Property Damage Only", "severity")).toBeCloseTo(10);
  });
  it("heatMinOpacity is low in severity mode so light collisions stay light", () => {
    expect(heatMinOpacity("severity")).toBeLessThan(heatMinOpacity("frequency"));
    expect(heatMinOpacity("severity")).toBeLessThanOrEqual(0.01);
  });
  it("heatPoints carries the basis through to each point's weight", () => {
    const view = { w: 100, h: 100 }, project = () => [10, 10];
    const fat = makeFeature(1, 45.4, -75.7, { Classification_Of_Accident: "01 - Fatal injury", Max_Injury: "Fatal" });
    const pdo = makeFeature(2, 45.4, -75.7, { Classification_Of_Accident: "03 - P.D. only", Max_Injury: "None" });
    const fq = heatPoints([fat, pdo], view, project, { basis: "frequency" }).map((p) => p.w);
    const sv = heatPoints([fat, pdo], view, project, { basis: "severity" }).map((p) => p.w);
    expect(fq[0]).toBe(fq[1]);
    expect(sv[0]).toBeGreaterThan(sv[1] * 50);
  });
});

describe("heatPeak (what the live heatmap treats as full red)", () => {
  const at = (n, lat = 45.42, lng = -75.7, w = 0.3) => Array.from({ length: n }, () => [lat, lng, w]);
  it("is the largest total weight in one ~25 m cell", () => {
    expect(heatPeak(at(4))).toBeCloseTo(1.2);
    expect(heatPeak([...at(4), ...at(9, 45.43, -75.7)])).toBeCloseTo(2.7);       // a busier cell elsewhere sets it
  });
  it("collisions far apart do not add up", () => {
    expect(heatPeak([[45.42, -75.7, 1], [45.43, -75.7, 1], [45.42, -75.71, 1]])).toBe(1);
  });
  it("collisions a few metres apart do add up", () => {
    expect(heatPeak([[45.42, -75.7, 1], [45.420005, -75.7, 1], [45.42, -75.700005, 1]])).toBe(3);
  });
  it("is 0 for no points", () => expect(heatPeak([])).toBe(0));
  it("a 4-collision and a 12-collision intersection do not both reach full strength", () => {
    const pts = [...at(4), ...at(12, 45.43, -75.7)];
    const max = heatPeak(pts);
    expect(0.3 * 4 / max).toBeLessThan(0.5);
    expect(0.3 * 12 / max).toBeCloseTo(1);
  });
});

describe("heat weights", () => {
  it("fatal counts most, then major, then minor and unknown-level injuries, then everything else", () => {
    expect(["Fatal", "Major Injury", "Minor/Minimal Injury", "Injury (level unknown)", "Property Damage Only", "Non-Reportable", "Unknown"].map((x) => heatWeight(x, "severity")))
      .toEqual([1, 1, 0.1, 0.1, 0.01, 0.01, 0.01]);
  });
  it("a collision's weight comes from its severity", () => {
    const f = (cls, max) => makeFeature(1, 45.4, -75.7, { Classification_Of_Accident: cls, Max_Injury: max });
    expect(featureHeatWeight(f("01 - Fatal injury", "Fatal"), "severity")).toBe(1);
    expect(featureHeatWeight(f("02 - Non-fatal injury", "Major"), "severity")).toBe(1);
    expect(featureHeatWeight(f("02 - Non-fatal injury", "Minimal"), "severity")).toBe(0.1);
    expect(featureHeatWeight(f("03 - P.D. only", "None"), "severity")).toBe(0.01);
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
  it("runs pale yellow at the bottom to deep red at the top, with no blue anywhere", () => {
    expect(at(0)).toEqual(hex("#ffffb2"));
    expect(at(255)).toEqual(hex("#b10026"));
    for (let i = 0; i < 256; i++) { const [r, , b] = at(i); expect(b).toBeLessThanOrEqual(r); }   // never bluer than it is red
  });
  it("gets darker as it gets hotter (so it still reads in greyscale)", () => {
    const lum = (i) => { const [r, g, b] = at(i); return 0.299 * r + 0.587 * g + 0.114 * b; };
    for (let i = 1; i < 256; i++) expect(lum(i)).toBeLessThanOrEqual(lum(i - 1) + 0.5);
  });
  it("the legend bar is built from the same stops", () => {
    expect(heatGradientCss()).toBe("linear-gradient(to right, #ffffb2, #fed976, #fd8d3c, #e31a1c, #b10026)");
  });
  it("blends between stops", () => {
    const mid = at(Math.round(0.5 * 255));
    mid.forEach((v, k) => expect(Math.abs(v - hex("#fd8d3c")[k])).toBeLessThanOrEqual(2));
    const q = at(Math.round(0.375 * 255));
    expect(q[1]).toBeLessThan(hex("#fed976")[1]); expect(q[1]).toBeGreaterThan(hex("#fd8d3c")[1]);
  });
});

describe("colorizeField", () => {
  const lut = gradientLut();
  it("does nothing when nothing was drawn", () => {
    const r = colorizeField(new Float32Array(3), lut);
    expect(r.peak).toBe(0); expect([...r.data]).toEqual(new Array(12).fill(0));
  });
  it("the busiest pixel gets the hottest colour whatever the absolute level", () => {
    [255, 3, 0.02].forEach(peak => {
      const { data, peak: found } = colorizeField(Float32Array.from([0, peak / 2, peak]), lut);
      expect(found).toBeCloseTo(peak);
      expect([...data.slice(8, 11)]).toEqual([...lut.slice(255 * 4, 255 * 4 + 3)]);
    });
  });
  it("leaves empty pixels empty, makes weaker pixels paler and more see-through, and never fully opaque", () => {
    const { data: d } = colorizeField(Float32Array.from([0, 0.15, 0.8, 1]), lut);
    expect(d[3]).toBe(0);
    expect(d[7]).toBeLessThan(d[11]); expect(d[11]).toBeLessThanOrEqual(d[15]);
    expect(d[15]).toBeLessThanOrEqual(230);
    expect(d[5]).toBeGreaterThan(d[9]);         // green channel: weak is paler yellow (more green) than strong, which is redder
  });
  it("tells apart levels that 8-bit opacity could not (many faint blobs piled up)", () => {
    // 4 vs 10 blobs of strength 0.03 each: the old way rounded both to the same opacity
    const { data } = colorizeField(Float32Array.from([0.12, 0.3]), lut);
    expect(data[0] !== data[4] || data[1] !== data[5]).toBe(true);
    expect(data[1]).toBeGreaterThan(data[5]);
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
  const calls = { put: [], drawImage: 0, putImageData: 0, getImageData: 0, alphas: [], fillText: [], fillRect: 0, arc: 0 };
  const ctx = (w, h) => new Proxy({}, {
    get: (_, k) => {
      if (k === "getImageData") return (x, y, iw, ih) => { calls.getImageData++; const d = new Uint8ClampedArray(iw * ih * 4); if (iw === ih) for (let i = 3; i < d.length; i += 4) d[i] = 255; return { data: d }; };   // square = the blob stamp: fully solid
      if (k === "putImageData") return (img) => { calls.putImageData++; calls.put.push(Uint8ClampedArray.from(img.data)); };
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
  // a 1-pixel-radius blob at dpr 1: every stamp is 2 x 2 solid pixels, so the sums are easy to see
  const run = (points, W = 20, H = 6) => {
    const deps = fakeDeps();
    const ok = drawHeat(deps.createCanvas(1, 1).getContext("2d"), deps, { points, W, H, dpr: 1, radius: 1, blur: 0 });
    const img = deps.calls.put[0];
    const px = (x, y) => img ? [...img.slice((y * W + x) * 4, (y * W + x) * 4 + 4)] : null;
    return { ok, deps, px, img };
  };
  it("colours the result and lays it on the map, with the busiest pixel hottest", () => {
    const { ok, deps, px } = run([{ x: 3, y: 3, w: 1 }, { x: 4, y: 3, w: 1 }, { x: 12, y: 3, w: 1 }]);
    expect(ok).toBe(true);
    expect(deps.calls.putImageData).toBe(1);
    expect(deps.calls.drawImage).toBe(1);                       // the heat layer onto the map
    const lut = gradientLut();
    expect(px(3, 3).slice(0, 3)).toEqual([...lut.slice(255 * 4, 255 * 4 + 3)]);   // two blobs overlap here: the peak
  });
  it("a spot with more collisions is hotter than one with fewer, even when both are well piled up", () => {
    // 3 blobs at one place and 12 at another: with 8-bit opacity both used to end up as the same top colour
    const pts = [...Array.from({ length: 3 }, () => ({ x: 4, y: 3, w: 0.3 })), ...Array.from({ length: 12 }, () => ({ x: 14, y: 3, w: 0.3 }))];
    const { px } = run(pts);
    const few = px(4, 3), many = px(14, 3);
    expect(many.slice(0, 3)).toEqual([...gradientLut().slice(255 * 4, 255 * 4 + 3)]);
    expect(few[1]).toBeGreaterThan(many[1]);                    // fewer: paler (more green) than the 12
    expect(few[3]).toBeLessThan(many[3]);                       // and more see-through
  });
  it("weights count: one heavy collision beats several light ones", () => {
    const { px } = run([{ x: 4, y: 3, w: 1 }, ...Array.from({ length: 3 }, () => ({ x: 14, y: 3, w: 0.1 }))]);
    expect(px(4, 3)[1]).toBeLessThan(px(14, 3)[1]);             // the heavy one is redder (less green)
  });
  it("leaves pixels away from every collision empty, and stays inside the picture at the edges", () => {
    const { ok, px } = run([{ x: 0, y: 0, w: 1 }, { x: 19, y: 5, w: 1 }]);
    expect(ok).toBe(true);
    expect(px(10, 3)[3]).toBe(0);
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
  it("the key says which basis is shown: frequency by default, severity when asked", async () => {
    const run = async (extra) => { const deps = fakeDeps(); const r = await renderStaticMap({ features, boundary, mode: "heat", deps, cartoKey: null, ...extra }); return { r, t: deps.calls.fillText }; };
    const d = await run({});
    expect(d.r.heatBasis).toBe("frequency");
    expect(d.t).toContain(HEAT_LEGEND_NOTES.frequency); expect(d.t).not.toContain(HEAT_LEGEND_NOTES.severity);
    const s = await run({ heatBasis: "severity" });
    expect(s.r.heatBasis).toBe("severity");
    expect(s.t).toContain(HEAT_LEGEND_NOTES.severity); expect(s.t).not.toContain(HEAT_LEGEND_NOTES.frequency);
    expect((await run({ heatBasis: "nonsense" })).r.heatBasis).toBe("frequency");
  });
  it("the report's heat differs between frequency and severity when severities are mixed", async () => {
    const mixed = [makeFeature(1, 45.42, -75.7, { Classification_Of_Accident: "01 - Fatal injury", Max_Injury: "Fatal" }),
      makeFeature(2, 45.4203, -75.7, { Classification_Of_Accident: "03 - P.D. only", Max_Injury: "None" })];
    const put = async (heatBasis) => { const deps = fakeDeps(); await renderStaticMap({ features: mixed, boundary, mode: "heat", heatBasis, deps, cartoKey: null }); return deps.calls.put[0]; };
    const fq = await put("frequency"), sv = await put("severity");
    expect(fq).toBeTruthy(); expect(sv).toBeTruthy();
    expect(Buffer.compare(Buffer.from(fq), Buffer.from(sv))).not.toBe(0);
    expect(Buffer.compare(Buffer.from(fq), Buffer.from(await put("frequency")))).toBe(0);   // and it is repeatable
  });
  it("points mode is unchanged and does no heat work", async () => {
    const deps = fakeDeps();
    const r = await renderStaticMap({ features, boundary, deps, cartoKey: null });
    expect(r.mode).toBe("points");
    expect(deps.calls.getImageData).toBe(0);
    expect(deps.calls.arc).toBeGreaterThanOrEqual(80);
  });
});

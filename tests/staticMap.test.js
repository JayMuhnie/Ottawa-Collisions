import { describe, it, expect } from "vitest";
import { makeFeature, destination, mulberry32 } from "./helpers/dataset.js";
import { worldPx, metersPerPixel, boundaryBounds, chooseView, project, tilesFor, niceScale, renderStaticMap, TILE } from "../src/staticMap.js";
import { chordDistanceM } from "./helpers/oracle.js";

describe("map maths", () => {
  it("web mercator reference values", () => {
    expect(worldPx(0, 0, 0)).toEqual([128, 128]);
    const [x, y] = worldPx(45, 0, 0);
    expect(x).toBeCloseTo(128, 6);
    expect(y).toBeCloseTo(92.09, 1);                       // 0.5 - ln((1+sin45)/(1-sin45))/(4π) of a 256 px world
    const [ox, oy] = worldPx(45.4215, -75.6972, 16);
    expect(Math.floor(ox / TILE)).toBe(18987);             // slippy-map tile x/y for this point at z16, from the standard asinh formula
    expect(Math.floor(oy / TILE)).toBe(23466);
  });
  it("pixels per metre match ground distance (checked against great-circle distance)", () => {
    const view = chooseView(boundaryBounds({ type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.5 }), 520);
    const a = destination(45.42, -75.7, 90, 400), b = destination(45.42, -75.7, 0, 400);
    const [x0, y0] = project(45.42, -75.7, view), [x1] = project(a.lat, a.lng, view), [, y1] = project(b.lat, b.lng, view);
    const mpp = metersPerPixel(45.42, view.zoom);
    expect((x1 - x0) * mpp).toBeCloseTo(chordDistanceM(45.42, -75.7, a.lat, a.lng), -1);   // within ~5 m of 400
    expect((y0 - y1) * mpp).toBeCloseTo(chordDistanceM(45.42, -75.7, b.lat, b.lng), -1);
  });
});

describe("framing", () => {
  const cases = {
    radius: { type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 },
    bigRadius: { type: "radius", lat: 45.42, lng: -75.7, radiusKm: 5 },
    polygon: { type: "polygon", vertices: [[45.42, -75.71], [45.425, -75.69], [45.415, -75.68]] },
    corridor: { type: "corridor", corridors: [[[45.42, -75.7], [45.43, -75.69]], [[45.41, -75.71], [45.412, -75.72]]], widthM: 50 },
  };
  it.each(Object.entries(cases))("the whole %s area fits inside the map with a margin", (name, b) => {
    const bounds = boundaryBounds(b);
    const view = chooseView(bounds, 520);
    const [x1, y1] = project(bounds.maxLat, bounds.minLng, view), [x2, y2] = project(bounds.minLat, bounds.maxLng, view);
    for (const v of [x1, x2]) { expect(v).toBeGreaterThanOrEqual(20); expect(v).toBeLessThanOrEqual(view.width - 20); }
    for (const v of [y1, y2]) { expect(v).toBeGreaterThanOrEqual(20); expect(v).toBeLessThanOrEqual(view.height - 20); }
    expect(view.height).toBeGreaterThanOrEqual(520 * 0.4 - 1);
    expect(view.height).toBeLessThanOrEqual(520 * 0.55 + 1);
    expect(view.zoom).toBeLessThanOrEqual(17);
  });
  it("is as zoomed-in as it can be: one zoom level closer would not fit", () => {
    const bounds = boundaryBounds(cases.radius);
    const v = chooseView(bounds, 520);
    const next = chooseView(bounds, 520, { maxZoom: v.zoom + 1 });
    if (next.zoom > v.zoom) throw new Error("a closer zoom was available");
    const [a, b] = worldPx(bounds.maxLat, bounds.minLng, v.zoom + 1), [c, d] = worldPx(bounds.minLat, bounds.maxLng, v.zoom + 1);
    expect(Math.abs(c - a) > 520 - 56 || Math.abs(d - b) > v.height - 56).toBe(true);
  });
  it("falls back to the records, then to downtown", () => {
    const f = [makeFeature(1, 45.4, -75.7), makeFeature(2, 45.41, -75.69)];
    expect(boundaryBounds(null, f)).toEqual({ minLat: 45.4, maxLat: 45.41, minLng: -75.7, maxLng: -75.69 });
    expect(boundaryBounds(null, [])).toMatchObject({ minLat: expect.any(Number) });
  });
  it("tiles cover the whole map and no tile is requested past zoom 16", () => {
    for (const b of Object.values(cases)) {
      const view = chooseView(boundaryBounds(b), 520);
      const tiles = tilesFor(view);
      expect(tiles.length).toBeGreaterThan(0);
      tiles.forEach(t => expect(t.z).toBeLessThanOrEqual(16));
      const minX = Math.min(...tiles.map(t => t.dx)), maxX = Math.max(...tiles.map(t => t.dx + t.size));
      const minY = Math.min(...tiles.map(t => t.dy)), maxY = Math.max(...tiles.map(t => t.dy + t.size));
      expect(minX).toBeLessThanOrEqual(0); expect(maxX).toBeGreaterThanOrEqual(view.width);
      expect(minY).toBeLessThanOrEqual(0); expect(maxY).toBeGreaterThanOrEqual(view.height);
    }
  });
  it("scale bar picks a round length that fits", () => {
    const s = niceScale(1.2);
    expect([100, 50, 25, 20, 10].includes(s.metres)).toBe(true);
    expect(s.px).toBeLessThanOrEqual(120);
    expect(niceScale(30).label).toBe("2.5 km");
    expect(niceScale(3).label).toBe("250 m");
  });
});

// A stand-in canvas that records what is drawn
function fakeDeps({ image = {}, failExport = false } = {}) {
  const calls = { arc: 0, drawImage: 0, fillText: [], canvases: 0, putImageData: 0, sizes: [] };
  let exports = 0;
  const makeCtx = (w = 0, h = 0) => new Proxy({}, {
    get: (_, k) => {
      if (k === "getImageData") return (x, y, iw, ih) => ({ data: new Uint8ClampedArray(iw * ih * 4) });
      if (k === "putImageData") return () => { calls.putImageData++; };
      if (k === "arc") return () => { calls.arc++; };
      if (k === "drawImage") return () => { calls.drawImage++; };
      if (k === "fillText") return (t) => { calls.fillText.push(t); };
      if (k === "measureText") return (t) => ({ width: String(t).length * 5 });
      return () => {};
    },
    set: () => true,
  });
  return {
    calls,
    createCanvas: (w, h) => {
      calls.canvases++; calls.sizes.push([w, h]);
      return { getContext: () => makeCtx(w, h), toDataURL: () => { if (failExport && exports++ === 0) throw new Error("tainted"); return "data:image/png;base64,FAKE"; } };
    },
    loadImage: async () => image,
  };
}

describe("renderStaticMap", () => {
  const rnd = mulberry32(2);
  const features = Array.from({ length: 120 }, (_, i) => {
    const p = destination(45.42, -75.7, rnd() * 360, rnd() * 200);
    return makeFeature(i + 1, p.lat, p.lng, { Classification_Of_Accident: i % 40 === 0 ? "01 - Fatal injury" : "03 - P.D. only" });
  });
  const boundary = { type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 };

  it("draws every dot and the legend for the severities present", async () => {
    const deps = fakeDeps();
    const r = await renderStaticMap({ features, boundary, deps });
    expect(r.dataUrl.startsWith("data:image/png")).toBe(true);
    expect(deps.calls.arc).toBeGreaterThanOrEqual(120 + 1 + 2);         // dots + selection circle + two legend swatches
    expect(deps.calls.fillText).toContain("Fatal");
    expect(deps.calls.fillText).toContain("Property Damage Only");
    expect(deps.calls.fillText).not.toContain("Non-fatal Injury");
    expect(deps.calls.drawImage).toBeGreaterThan(0);
    expect(r.tilesUsed).toBe(true);
  });
  it("still produces a map when no tile can be fetched", async () => {
    const deps = fakeDeps({ image: null });
    const r = await renderStaticMap({ features, boundary, deps });
    expect(r.tilesUsed).toBe(false);
    expect(r.dataUrl).toContain("FAKE");
    expect(deps.calls.drawImage).toBe(0);
    expect(deps.calls.arc).toBeGreaterThanOrEqual(120);
  });
  it("falls back to a tile-free map if the browser refuses to export the image", async () => {
    const deps = fakeDeps({ failExport: true });
    const r = await renderStaticMap({ features, boundary, deps });
    expect(r.tilesUsed).toBe(false);
    expect(r.dataUrl).toContain("FAKE");
  });
  it("works for polygons, corridors and an empty selection", async () => {
    for (const b of [{ type: "polygon", vertices: [[45.42, -75.71], [45.425, -75.69], [45.415, -75.68]] },
      { type: "corridor", corridors: [[[45.42, -75.7], [45.425, -75.695]]], widthM: 50 }, null]) {
      const r = await renderStaticMap({ features: [], boundary: b, deps: fakeDeps() });
      expect(r.width).toBe(520);
    }
  });
});

describe("report map basemap", () => {
  const boundary = { type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 };
  // deps whose tile loader records every URL and says yes or no per host
  const withLoader = (works) => {
    const deps = fakeDeps();
    const image = {};
    const urls = [];
    deps.loadImage = async (url) => { urls.push(url); return works(url) ? image : null; };
    return { deps, urls };
  };
  const isCarto = (u) => /^https:\/\/basemaps\.cartocdn\.com\/(rastertiles\/)?light_all\//.test(u);

  it("uses CARTO's high-DPI Positron tiles when there is a key, and no separate label layer", async () => {
    const { deps, urls } = withLoader(() => true);
    const r = await renderStaticMap({ features: [], boundary, deps, cartoKey: "k e/y" });
    expect(r.source).toBe("carto");
    expect(urls.length).toBeGreaterThan(0);
    urls.forEach(u => { expect(u.startsWith("https://basemaps.cartocdn.com/rastertiles/light_all/")).toBe(true); expect(u).toMatch(/\/\d+\/\d+\/\d+@2x\.png\?key=k%20e%2Fy$/); });
  });
  it("asks for the normal-size tile on a normal-DPI render", async () => {
    const { deps, urls } = withLoader(() => true);
    await renderStaticMap({ features: [], boundary, deps, cartoKey: "abc", dpr: 1 });
    urls.forEach(u => expect(u).not.toContain("@2x"));
  });
  it("uses tiles deeper than zoom 16 from CARTO (sharp), where Esri tiles would be enlarged", async () => {
    const { deps, urls } = withLoader(() => true);
    const r = await renderStaticMap({ features: [], boundary: { type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.05 }, deps, cartoKey: "abc" });
    expect(r.zoom).toBe(17);
    expect(Math.max(...urls.map(u => Number(u.split("/light_all/")[1].split("/")[0])))).toBe(17);
  });
  it("never asks CARTO for tiles deeper than zoom 18", async () => {
    const { deps, urls } = withLoader(() => true);
    await renderStaticMap({ features: [], boundary, deps, cartoKey: "abc" });
    urls.forEach(u => expect(Number(u.split("/light_all/")[1].split("/")[0])).toBeLessThanOrEqual(18));
  });
  it("tries CARTO's second address form before giving up on CARTO", async () => {
    const { deps, urls } = withLoader(u => isCarto(u) && !u.includes("/rastertiles/"));
    const r = await renderStaticMap({ features: [], boundary, deps, cartoKey: "abc" });
    expect(r.source).toBe("carto");
    expect(urls.some(u => u.includes("/rastertiles/light_all/"))).toBe(true);
    expect(urls.some(u => /cartocdn\.com\/light_all\//.test(u))).toBe(true);
    expect(urls.some(u => u.includes("arcgisonline"))).toBe(false);
  });
  it("falls back to Esri (base + labels) if no CARTO tile loads", async () => {
    const { deps, urls } = withLoader(u => !isCarto(u));
    const r = await renderStaticMap({ features: [], boundary, deps, cartoKey: "abc" });
    expect(r.source).toBe("esri");
    expect(r.tilesUsed).toBe(true);
    expect(urls.some(u => u.includes("World_Light_Gray_Base"))).toBe(true);
    expect(urls.some(u => u.includes("World_Light_Gray_Reference"))).toBe(true);
  });
  it("uses Esri straight away with no key, or a blank one, and never calls CARTO", async () => {
    for (const k of [undefined, "", "   ", null]) {
      const { deps, urls } = withLoader(() => true);
      const r = await renderStaticMap({ features: [], boundary, deps, cartoKey: k });
      expect(r.source).toBe("esri");
      expect(urls.some(u => u.includes("cartocdn"))).toBe(false);
    }
  });
  it("reports no source when nothing loads at all", async () => {
    const { deps } = withLoader(() => false);
    const r = await renderStaticMap({ features: [], boundary, deps, cartoKey: "abc" });
    expect(r.source).toBeNull();
    expect(r.tilesUsed).toBe(false);
  });
});

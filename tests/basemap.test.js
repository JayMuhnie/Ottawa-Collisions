import { describe, it, expect } from "vitest";
import { cartoLeafletUrl, cartoLeafletUrls, cartoTileUrl, cartoTileUrls, cartoStyle, cleanKey, CARTO_MAX_ZOOM, CARTO_NATIVE_ZOOM } from "../src/basemap.js";

describe("basemap addresses", () => {
  it("light and dark pick Positron and Dark Matter", () => {
    expect(cartoStyle(false)).toBe("light_all");
    expect(cartoStyle(true)).toBe("dark_all");
  });
  it("the live map template has the Leaflet placeholders, including the high-DPI one", () => {
    expect(cartoLeafletUrl("abc", false)).toBe("https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png?key=abc");
    expect(cartoLeafletUrl("abc", true)).toContain("/dark_all/");
  });
  it("the key is URL-encoded", () => {
    expect(cartoLeafletUrl("a&b=c", false)).toMatch(/\?key=a%26b%3Dc$/);
    expect(cartoTileUrl("a&b", {})(1, 2, 3)).toMatch(/\?key=a%26b$/);
  });
  it("fixed tiles: z/x/y order, optional @2x", () => {
    expect(cartoTileUrl("k")(15, 9, 21)).toBe("https://basemaps.cartocdn.com/rastertiles/light_all/15/9/21@2x.png?key=k");
    expect(cartoTileUrl("k", { retina: false, dark: true })(15, 9, 21)).toBe("https://basemaps.cartocdn.com/rastertiles/dark_all/15/9/21.png?key=k");
  });
  it("blank keys count as no key; others are trimmed", () => {
    ["", "  ", undefined, null, 5].forEach(k => expect(cleanKey(k)).toBeNull());
    expect(cleanKey("  cb1_x \n")).toBe("cb1_x");
  });
  it("real tiles stop at zoom 18; the map may zoom further by enlarging them", () => {
    expect(CARTO_NATIVE_ZOOM).toBe(18);
    expect(CARTO_MAX_ZOOM).toBeGreaterThan(CARTO_NATIVE_ZOOM);
  });
  it("both documented address forms are offered, rastertiles/ first", () => {
    const l = cartoLeafletUrls("k", false);
    expect(l).toEqual([
      "https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png?key=k",
      "https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=k",
    ]);
    const t = cartoTileUrls("k", { dark: true, retina: false }).map(f => f(1, 2, 3));
    expect(t).toEqual([
      "https://basemaps.cartocdn.com/rastertiles/dark_all/1/2/3.png?key=k",
      "https://basemaps.cartocdn.com/dark_all/1/2/3.png?key=k",
    ]);
  });
});

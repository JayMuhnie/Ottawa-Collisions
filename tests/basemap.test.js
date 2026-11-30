import { describe, it, expect } from "vitest";
import { cartoLeafletUrl, cartoTileUrl, cartoStyle, cleanKey, CARTO_MAX_ZOOM } from "../src/basemap.js";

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
  it("max zoom is 19, the deepest level used for the live map", () => expect(CARTO_MAX_ZOOM).toBe(19));
});

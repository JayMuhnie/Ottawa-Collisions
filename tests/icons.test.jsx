import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { readFileSync, readdirSync } from "node:fs";
import { ICON_KINDS, iconSvgString, iconWidth, Icon } from "../src/icons.jsx";

describe("pedestrian and cyclist icons", () => {
  it("there are exactly two kinds", () => expect(ICON_KINDS).toEqual(["pedestrian", "cyclist"]));

  it("map icons are plain line figures: no glow, filter or shadow", () => {
    ICON_KINDS.forEach(k => {
      const svg = iconSvgString(k, { size: 16, color: "#e67e22" });
      expect(svg).not.toMatch(/filter|shadow|blur|glow/i);
      expect(svg).toContain('stroke="#e67e22"');
    });
  });
  it("a white outline sits under the coloured shape, and can be turned off", () => {
    const withOutline = iconSvgString("pedestrian", { color: "#e74c3c" });
    expect(withOutline.indexOf("#ffffff")).toBeGreaterThan(-1);
    expect(withOutline.indexOf("#ffffff")).toBeLessThan(withOutline.indexOf("#e74c3c"));   // drawn first
    expect(iconSvgString("pedestrian", { color: "#e74c3c", outline: false })).not.toContain("#ffffff");
  });
  it("sizes: the height is what you ask for and the cyclist is wider than the pedestrian", () => {
    expect(iconSvgString("pedestrian", { size: 20 })).toContain('height="20"');
    expect(iconWidth("pedestrian", 16)).toBe(16);
    expect(iconWidth("cyclist", 16)).toBeGreaterThan(iconWidth("pedestrian", 16));
    expect(iconSvgString("cyclist", { size: 12 })).toContain(`width="${iconWidth("cyclist", 12)}"`);
  });
  it("the React version draws the same shapes as the map version", () => {
    ICON_KINDS.forEach(k => {
      const d = (html) => [...html.matchAll(/ d="([^"]+)"/g)].map(m => m[1]);
      const react = renderToString(<Icon kind={k} size={16} color="#2ecc71" outline />);
      expect(d(react)).toEqual(d(iconSvgString(k, { size: 16, color: "#2ecc71", outline: true })));
      expect(react).not.toMatch(/filter|shadow|glow/i);
    });
  });

  it("no source file adds a glow or drop-shadow to the map markers or legend", () => {
    ["CollisionMap.jsx", "App.jsx", "icons.jsx"].forEach(f => {
      const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/drop-shadow/i);
    });
  });
  it("the old hand-drawn pedestrian/cyclist paths are gone from the source", () => {
    const old = "M3 4.5h5l-1 3H8l1 4H6.5";
    readdirSync(new URL("../src/", import.meta.url)).filter(f => /\.(jsx?|css)$/.test(f)).forEach(f => {
      expect(readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"), f).not.toContain(old);
    });
  });
});

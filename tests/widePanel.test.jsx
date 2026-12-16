import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import SeverityPatterns from "../src/SeverityPatterns.jsx";
import RepeatLocations, { sortLocations, TABLE_COLUMNS } from "../src/RepeatLocations.jsx";
import { getAllLocations } from "../src/utils.js";

const f = (props) => ({ geometry: { type: "Point", coordinates: [-75.7, 45.4] }, properties: { Initial_Impact_Type: "02 - Angle", Max_Injury: "None", Classification_Of_Accident: "03 - P.D. only", Light: "01 - Daylight", Environment_Condition: "01 - Clear", Accident_Year: 2022, ...props } });
const data = [
  ...Array(5).fill(0).map((_, i) => f({ OBJECTID: i, Location: "A ST @ B ST (0001)", Geo_ID: "0001" })),
  f({ OBJECTID: 10, Location: "C ST btwn D & E (__2)", Geo_ID: "__2", Max_Injury: "04 - Fatal injury", Classification_Of_Accident: "01 - Fatal injury" }),
  ...Array(3).fill(0).map((_, i) => f({ OBJECTID: 20 + i, Location: "ZED ST @ ALPHA AVE (0003)", Geo_ID: "0003", Max_Injury: "03 - Major", Classification_Of_Accident: "02 - Non-fatal injury" })),
];
const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

describe("the expand tab", () => {
  it("sits on the panel edge of the map, only on wide windows, and is remembered", () => {
    expect(app).toMatch(/\{!narrow && \(\s*<button data-testid="panel-expand" onClick=\{\(\) => setPanelWide\(w => !w\)\} aria-expanded=\{wide\}/);
    expect(app).toMatch(/position: "absolute", right: 0, top: "50%", transform: "translateY\(-50%\)"/);
    expect(app).toContain('const wide = panelWide && !narrow;');
    expect(app).toMatch(/localStorage\.setItem\(PANEL_WIDE_KEY, panelWide \? "1" : "0"\)/);
    expect(app).toMatch(/width: narrow \? "min\(340px, 92vw\)" : wide \? WIDE_PANEL : 340/);
    expect(app).toMatch(/<StatsPanel\s+wide=\{wide\}/);
  });
  it("the map is told when its box changes size", () => {
    const map = readFileSync(new URL("../src/CollisionMap.jsx", import.meta.url), "utf8");
    expect(map).toMatch(/new ResizeObserver\(\(\) => map\.invalidateSize\(\{ pan: false \}\)\)/);
  });
});

describe("wide layouts", () => {
  it("Stats: the severity charts sit side by side", () => {
    const wide = renderToStaticMarkup(React.createElement(SeverityPatterns, { collisions: data, wide: true }));
    const narrow = renderToStaticMarkup(React.createElement(SeverityPatterns, { collisions: data }));
    expect(wide).toMatch(/data-testid="severity-charts" style="display:grid;grid-template-columns:1fr 1fr/);
    expect(narrow).not.toMatch(/data-testid="severity-charts" style=/);
  });
  it("Filter Locations: a table in the wide panel, cards otherwise", () => {
    const locs = getAllLocations(data);
    const props = { allLocations: locs, onHighlight: () => {}, highlightedGeoId: null, excludedGeoIds: new Set(), onExcludedChange: () => {} };
    const wide = renderToStaticMarkup(React.createElement(RepeatLocations, { ...props, wide: true }));
    expect(wide).toContain('data-testid="location-table"');
    ["Location", "Type", "Collisions", "Fatal", "Major", "Minor", "PDO", "% Injury"].forEach(h => expect(wide).toContain(`>${h}`));
    expect(wide).toContain("ZED ST @ ALPHA AVE");                 // full name, ID suffix dropped
    expect(wide).not.toContain("(0003)");
    expect(renderToStaticMarkup(React.createElement(RepeatLocations, props))).not.toContain("location-table");
  });
  it("the table sorts by any column, both ways, with excluded locations kept at the bottom", () => {
    const locs = getAllLocations(data);
    const names = (s, ex = new Set()) => sortLocations(locs, s, ex).map(l => l.name.slice(0, 5));
    expect(names({ key: "total", dir: "desc" })).toEqual(["A ST ", "ZED S", "C ST "]);
    expect(names({ key: "total", dir: "asc" })).toEqual(["C ST ", "ZED S", "A ST "]);
    expect(names({ key: "name", dir: "asc" })).toEqual(["A ST ", "C ST ", "ZED S"]);
    expect(names({ key: "fatal", dir: "desc" })[0]).toBe("C ST ");
    expect(names({ key: "injuryPct", dir: "desc" }).slice(0, 2).sort()).toEqual(["C ST ", "ZED S"]);
    expect(names({ key: "kind", dir: "desc" })[0]).toBe("C ST ");             // Mid-block after Intersection
    expect(names({ key: "total", dir: "desc" }, new Set([locs.find(l => l.name.startsWith("A ST")).key]))).toEqual(["ZED S", "C ST ", "A ST "]);
    expect(TABLE_COLUMNS.find(c => c.id === "injuryPct").value(locs.find(l => l.name.startsWith("ZED")))).toBe(1);
  });
});

describe("Statistics headline numbers", () => {
  it("every tile shows its share of the total", async () => {
    const { default: StatsPanel, pctOfTotal } = await import("../src/StatsPanel.jsx");
    expect(pctOfTotal(11, 195)).toBe("5.6% of total");
    expect(pctOfTotal(195, 195)).toBe("100% of total");
    expect(pctOfTotal(0, 195)).toBe("0% of total");
    expect(pctOfTotal(1, 0)).toBe("");
    const React = (await import("react")).default;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const feats = [
      f({ OBJECTID: 1, num_of_pedestrians: 1 }), f({ OBJECTID: 2 }), f({ OBJECTID: 3 }),
      f({ OBJECTID: 4, Max_Injury: "03 - Major", Classification_Of_Accident: "02 - Non-fatal injury" }),
    ];
    let h = renderToStaticMarkup(React.createElement(StatsPanel, { collisions: feats, allCollisions: feats, loading: false, onHighlightLocation: () => {},
      highlightGeoId: null, onExcludedChange: () => {}, excludedGeoIds: new Set(), screeningFeatures: feats, dataYears: [2022] }));
    // the panel opens on TIA Screening; the tiles are on Statistics, so check the tile markup itself
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/StatsPanel.jsx", import.meta.url), "utf8");
    expect(src.match(/<KpiTile key=\{t\.label\} \{\.\.\.t\} total=\{collisions\.length\} \/>/g)).toHaveLength(2);   // severity row and pedestrian/cyclist row
    expect(src).toMatch(/function KpiTile[\s\S]*pctOfTotal\(value, total\)/);
    expect(h).toContain("TIA Collision Screening");
  });
});

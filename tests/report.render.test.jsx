import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import ReportPage from "../src/ReportPage.jsx";
import { makeFeature } from "./helpers/dataset.js";

// Smoke test: the print report must render end to end (a missing component once blanked the whole page).
describe("print report renders", () => {
  const mk = (id, loc, gid, lat) => makeFeature(id, lat, -75.7, { Geo_ID: gid, Location: `${loc} (${gid})`, Accident_Year: 2020 });
  const collisions = [
    ...[1, 2, 3].map(i => mk(i, "A ST @ B ST", "0000001", 45.42)),
    ...[4, 5].map(i => mk(i, "A ST btwn B ST & C ST", "__3Z0001", 45.43)),
  ];
  it("shows every section and each location", () => {
    const html = renderToString(
      <ReportPage collisions={collisions} locationLabel="test" boundary={{ type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 }} onBack={() => {}} />
    );
    expect(html).toContain("All Locations");
    expect(html).toContain("Location Breakdown");
    expect(html).toContain("A ST @ B ST");
    expect(html).toContain("A ST btwn B ST &amp; C ST");
    expect((html.match(/class="location-block"/g) || []).length).toBe(2);
  });
});

describe("report preview follows the app theme", () => {
  const mk = (id, loc, gid, lat) => makeFeature(id, lat, -75.7, { Geo_ID: gid, Location: `${loc} (${gid})`, Accident_Year: 2020 });
  const collisions = [mk(1, "A ST @ B ST", "0000001", 45.42), mk(2, "A ST btwn B ST & C ST", "__3Z0001", 45.43)];
  const boundary = { type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 };
  const render = (theme) => renderToString(<ReportPage collisions={collisions} locationLabel="t" boundary={boundary} onBack={() => {}} {...(theme ? { theme } : {})} />);

  it("light theme uses the light palette, dark (and no theme) use the dark one", () => {
    const light = render("light"), dark = render("dark"), none = render();
    expect(light).toContain('data-report-theme="light"');
    expect(light).toContain("--r-bg:#f4f6f9");
    expect(dark).toContain('data-report-theme="dark"');
    expect(dark).toContain("--r-bg:#0d1117");
    expect(none).toContain("--r-bg:#0d1117");
  });
  it("no fixed dark colour is left in the on-screen markup, so light really is light", () => {
    const light = render("light");
    const body = light.replace(/<style>[\s\S]*?<\/style>/, "");        // the print rules are always black on white
    ["#0d1117", "#141920", "#111620", "#e8ecf8", "#dce4f0", "#1e2535", "#2a3350"].forEach(c => {
      // the variable definitions on the root are the only place a palette colour may appear
      const outsideVars = body.replace(/--r-[a-z-]+:[^;"]+/g, "");
      expect(outsideVars.toLowerCase()).not.toContain(c);
    });
  });
  it("printing stays black on white in both themes", () => {
    [render("light"), render("dark")].forEach(h => {
      expect(h).toContain("@media print");
      expect(h).toContain("background: #ffffff !important");
    });
  });
});

describe("location summary tables footnote", () => {
  const mk = (id, loc, gid, lat) => makeFeature(id, lat, -75.7, { Geo_ID: gid, Location: `${loc} (${gid})`, Accident_Year: 2020 });
  it("says the pedestrian and cyclist columns do not add to the total, under both the intersection and mid-block tables", () => {
    const html = renderToString(<ReportPage collisions={[mk(1, "A ST @ B ST", "0000001", 45.42), mk(2, "A ST btwn B ST & C ST", "__3Z0001", 45.43)]}
      locationLabel="t" boundary={{ type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 }} onBack={() => {}} />);
    expect((html.match(/data-testid="ped-cyc-note"/g) || []).length).toBe(2);
    expect(html).toContain("They are not added to it.");
  });
});


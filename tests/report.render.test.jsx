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

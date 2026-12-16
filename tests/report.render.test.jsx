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
    expect(light).toContain("--r-bg:#f4efe5");
    expect(dark).toContain('data-report-theme="dark"');
    expect(dark).toContain("--r-bg:#121417");
    expect(none).toContain("--r-bg:#121417");
  });
  it("no fixed dark colour is left in the on-screen markup, so light really is light", () => {
    const light = render("light");
    const body = light.replace(/<style>[\s\S]*?<\/style>/, "");        // the print rules are always black on white
    ["#121417", "#1a1d21", "#171a1e", "#eef2f5", "#d7dde3", "#262b31", "#343a42"].forEach(c => {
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


describe("report header tiles and map style option", () => {
  const mk = (id, extra = {}) => makeFeature(id, 45.42, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", Accident_Year: 2020, ...extra });
  const html = renderToString(<ReportPage collisions={[mk(1, { num_of_pedestrians: 1 }), mk(2, { num_of_bicycles: 1 })]} locationLabel="t"
    boundary={{ type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 }} onBack={() => {}} />).replace(/<!-- -->/g, "");
  it("the tiles say Pedestrians and Cyclists in full", () => {
    expect(html).toContain(">Pedestrians<");
    expect(html).toContain(">Cyclists<");
    expect(html).not.toContain(">Ped<");
    expect(html).not.toContain(">Cyc<");
  });
  it("offers Heatmap, Circles and Points, with Heatmap chosen to start with", () => {
    expect(html).toMatch(/data-map-style="heat"[^>]*>Heat Map</);
    expect(html).toMatch(/data-map-style="points"[^>]*>Points</);
    expect(html).toMatch(/data-map-style="circles"[^>]*>Circles</);
    expect(html).toMatch(/aria-checked="true"[^>]*data-map-style="heat"|data-map-style="heat"[^>]*aria-checked="true"|aria-checked="true"[^>]*title="[^"]*"[^>]*data-map-style="heat"/);
    expect(html).toMatch(/aria-checked="false"[^>]*(title="[^"]*")?[^>]*data-map-style="points"/);
  });
});

describe("map style is remembered between visits", () => {
  const mk = (id) => makeFeature(id, 45.42, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", Accident_Year: 2020 });
  const checked = (stored) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => (k === "ottawa-collisions-report-map-style" ? stored : null), setItem() {} } });
    try {
      const h = renderToString(<ReportPage collisions={[mk(1)]} locationLabel="t" boundary={{ type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 }} onBack={() => {}} />);
      return [...h.matchAll(/<button[^>]*aria-checked="true"[^>]*>/g)].map(m => m[0].match(/data-map-style="(\w+)"/)?.[1]).filter(Boolean);
    } finally { if (had) Object.defineProperty(globalThis, "localStorage", had); else delete globalThis.localStorage; }
  };
  it("nothing saved: heatmap", () => expect(checked(null)).toEqual(["heat"]));
  it("saved heat: heatmap", () => expect(checked("heat")).toEqual(["heat"]));
  it("saved points: points", () => expect(checked("points")).toEqual(["points"]));
  it("saved circles: circles", () => expect(checked("circles")).toEqual(["circles"]));
  it("anything else saved: heatmap", () => expect(checked("banana")).toEqual(["heat"]));
});

describe("heatmap basis option in the report", () => {
  const mk = (id) => makeFeature(id, 45.42, -75.7, { Geo_ID: "0000001", Location: "A ST @ B ST (0000001)", Accident_Year: 2020 });
  const checked = (stored) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => (k === "ottawa-collisions-report-heat-basis" ? stored : null), setItem() {} } });
    try {
      const h = renderToString(<ReportPage collisions={[mk(1)]} locationLabel="t" boundary={{ type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 }} onBack={() => {}} />);
      return { labels: [...h.matchAll(/data-heat-basis="(\w+)"[^>]*>([^<]*)</g)].map(m => m[2]), on: [...h.matchAll(/<button[^>]*aria-checked="true"[^>]*>/g)].map(m => m[0].match(/data-heat-basis="(\w+)"/)?.[1]).filter(Boolean) };
    } finally { if (had) Object.defineProperty(globalThis, "localStorage", had); else delete globalThis.localStorage; }
  };
  it("offers By Frequency and By Severity", () => expect(checked(null).labels).toEqual(["By Frequency", "By Severity"]));
  it("nothing saved: collisions (frequency)", () => expect(checked(null).on).toEqual(["frequency"]));
  it("saved severity: severity-weighted", () => expect(checked("severity").on).toEqual(["severity"]));
  it("anything else saved: frequency", () => expect(checked("banana").on).toEqual(["frequency"]));
});

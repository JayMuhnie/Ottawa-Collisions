const txt = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import ScreeningPanel from "../src/ScreeningPanel.jsx";
import StatsPanel from "../src/StatsPanel.jsx";
import { makeFeature } from "./helpers/dataset.js";

let oid = 1000;
const T = { angle: "02 - Angle", rear: "03 - Rear end", smv: "07 - SMV other" };
function rec(geo, year, { type = "smv", sev = "03 - P.D. only", ped = null, name } = {}) {
  return makeFeature(oid++, 45.4, -75.7, {
    Geo_ID: geo, Location: name ?? `MAIN ST @ BANK ST (${geo})`, Accident_Year: year,
    Initial_Impact_Type: T[type], Classification_Of_Accident: sev, num_of_pedestrians: ped,
  });
}
const many = (n, ...a) => Array.from({ length: n }, () => rec(...a));
const html = (el) => renderToString(el).replace(/<!-- -->/g, "");
const noop = () => {};
const LAYER_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2024];   // the City has no 2023

// 0001: 5 angle (flag) · 0002: a cyclist-free, quiet location · 0003: mid-block with a pedestrian
const features = [
  ...many(5, "0001", 2024, { type: "angle", name: "KENT ST @ SLATER ST (0001)" }),
  ...many(2, "0002", 2022, { name: "QUIET ST @ CALM AVE (0002)" }),
  rec("__3Z094A", 2021, { ped: 1, name: "BANK ST btwn A ST & B ST (__3Z094A)" }),
];

describe("screening panel", () => {
  const panel = (props = {}) => html(
    <ScreeningPanel features={features} dataYears={LAYER_YEARS} filtersActive={false} onHighlightLocation={noop} highlightGeoId={null} {...props} />
  );

  it("headline and the last 5 years of data, skipping the missing 2023", () => {
    const h = panel();
    expect(txt(h)).toContain("2 of 3 locations flagged");
    expect(h).toContain("Last 5 years of data: 2019–2022, 2024");
    expect(h).toContain("2023 not published by the City");
    expect(h).not.toContain("4 of 5");
    expect(h).not.toContain("Types added together");           // one counting rule only
    expect(h).not.toContain("Counting rule");
  });

  it("shows a plain run of years, and no 'skips' note, when nothing is missing", () => {
    const h = panel({ dataYears: [2019, 2020, 2021, 2022, 2023, 2024] });
    expect(h).toContain("Last 5 years of data: 2020–2024");
    expect(h).not.toContain("skips");
  });

  it("says when fewer years exist than asked for", () => {
    expect(panel({ dataYears: [2023, 2024] })).toContain("only 2 of 5 years exist");
    expect(panel()).not.toContain("years exist");
  });

  it("lists flagged locations only, with four criteria badges each", () => {
    const h = panel();
    expect(h.match(/data-testid="screening-row"/g)).toHaveLength(2);
    expect(h).toContain("KENT ST @ SLATER ST");
    expect(h).not.toContain("QUIET ST");
    expect(h).toContain("Angle 5");           // met: shows the type and its count
    expect(h).toContain("VRU 1");
    expect(h.match(/data-criterion=/g)).toHaveLength(8);
    expect(h).toMatch(/data-criterion="impact" data-met="yes"/);
    expect(h).toMatch(/data-criterion="severe" data-met="no"/);
    expect(h).toContain("mid-block");
    expect(h).toContain("Show the 1 locations that didn&#x27;t flag");
  });

  it("notes that map filters do not apply, only when some are on", () => {
    expect(panel({ filtersActive: true })).toContain("Map filters don&#x27;t apply here");
    expect(panel()).not.toContain("Map filters don&#x27;t apply here");
  });

  it("says when the layer's years had to be taken from the selection", () => {
    const h = panel({ dataYears: null });
    expect(h).toContain("years are taken from this selection");
    expect(h).toContain("Last 5 years of data: 2019–2022, 2024");   // newest year here is 2024; the known 2023 gap is skipped
    expect(panel()).not.toContain("taken from this selection");
  });

  it("takes the window from the whole layer, not from a small selection", () => {
    // this selection's newest record is from 2022, but the layer has 2024 data
    const old = [...many(5, "0001", 2018, { type: "angle" }), ...many(5, "0002", 2022, { type: "angle" })];
    const h = panel({ features: old });
    expect(h).toContain("Last 5 years of data: 2019–2022, 2024");
    expect(txt(h)).toContain("1 of 1 location flagged");        // the 2018 location is outside that window
    const fallback = panel({ features: old, dataYears: null });
    expect(fallback).toContain("Last 5 years of data: 2018–2022");   // only when the layer's years are unknown
    expect(txt(fallback)).toContain("2 of 2 locations flagged");
  });

  it("labels the collision count of each row", () => {
    const h = panel();
    expect(h).toContain("5 collisions");
    expect(h).toContain("mid-block · 1 collision");
  });

  it("is honest when nothing is in the window", () => {
    expect(panel({ features: many(3, "0001", 2018) })).toContain("No collisions in 2019–2022, 2024 in this selection.");
  });

  it("explains the criteria in the footnote", () => {
    const h = panel();
    expect(h).toContain("how locations are flagged");
    expect(h).toContain("5 or more head-on, angle or turning-movement collisions of any one type");
    expect(h).toContain("10 or more rear-end or sideswipe collisions of any one type");
    expect(h).toContain("fatal or major-injury collision");
    expect(h).toContain("Minor and minimal injuries are shown but");
    expect(h).toContain("Transportation Impact Assessment (TIA) Guidelines (2026)");
  });
});

describe("side panel tabs", () => {
  it("opens on Collision Patterns; the pie, road surface and weather charts are gone", () => {
    const h = html(<StatsPanel collisions={features} allCollisions={features} loading={false} onHighlightLocation={noop}
      highlightGeoId={null} onExcludedChange={noop} excludedGeoIds={new Set()} screeningFeatures={features} dataYears={LAYER_YEARS} filtersActive={false} />);
    expect(h).toMatch(/>TIA Screening</);
    expect(h).toMatch(/>Statistics</);
    expect(h).toMatch(/>Locations</);
    expect(h).not.toMatch(/>Collision Patterns<|>Filter Locations<|>Stats</);   // the old tab names
    expect(txt(h)).toContain("2 of 3 locations flagged");
    for (const gone of ["Severity Breakdown", "Road Surface", "Weather Conditions"]) expect(h).not.toContain(gone);
  });
  it("still shows the empty-state prompt when nothing is loaded", () => {
    const h = html(<StatsPanel collisions={[]} allCollisions={[]} loading={false} onHighlightLocation={noop}
      highlightGeoId={null} onExcludedChange={noop} excludedGeoIds={new Set()} />);
    expect(h).toContain("Click anywhere on the map");
  });
});

describe("no window selector on the Collision Patterns tab", () => {
  it("always screens the last 5 years of data, with no 3/10-year dropdown", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/ScreeningPanel.jsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/<select|Window length|WINDOW_CHOICES|setWindowYears/);
    const screening = readFileSync(new URL("../src/screening.js", import.meta.url), "utf8");
    expect(screening).not.toContain("WINDOW_CHOICES");
    expect(src).toContain("windowYears: DEFAULT_WINDOW_YEARS");
  });
});

describe("the Collision Patterns tab names the TIA guideline up front", () => {
  it("shows the guideline above the result, before anything else", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const React = (await import("react")).default;
    const { default: ScreeningPanel, TIA_STANDARD } = await import("../src/ScreeningPanel.jsx");
    expect(TIA_STANDARD).toBe("City of Ottawa TIA Guidelines (2026)");
    const f = { properties: { Accident_Year: 2024, Location: "A ST @ B ST", Geo_ID: "1", Max_Injury: "None" }, geometry: { coordinates: [-75.7, 45.4] } };
    const h = renderToStaticMarkup(React.createElement(ScreeningPanel, { features: [f], dataYears: [2024] }));
    const std = h.indexOf('data-testid="screening-standard"');
    expect(std).toBeGreaterThan(-1);
    expect(h.slice(std, std + 400)).toContain("City of Ottawa TIA Guidelines (2026)");
    expect(std).toBeLessThan(h.indexOf('data-testid="screening-headline"'));
    expect(h).toContain("TIA collision criteria: how locations are flagged");
  });
});

describe("TIA screening title block", () => {
  it("title, guideline, the result as a number with a bar, then the years; no explanatory sentence", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const React = (await import("react")).default;
    const { default: ScreeningPanel, SCREENING_TITLE } = await import("../src/ScreeningPanel.jsx");
    const f = (id, props) => ({ properties: { OBJECTID: id, Accident_Year: 2024, Location: `L${id} @ X (000${id})`, Geo_ID: `000${id}`, Max_Injury: "None", Classification_Of_Accident: "03 - P.D. only", Initial_Impact_Type: "02 - Angle", ...props }, geometry: { coordinates: [-75.7, 45.4] } });
    const h = renderToStaticMarkup(React.createElement(ScreeningPanel, { features: [f(1, { num_of_pedestrians: 1 }), f(2), f(3), f(4)], dataYears: [2024] }));
    expect(SCREENING_TITLE).toBe("TIA Collision Screening");
    const order = ["TIA Collision Screening</h3>", 'data-testid="screening-standard"', 'data-testid="screening-headline"', 'data-testid="screening-bar"', 'data-testid="screening-years"'].map(x => h.indexOf(x));
    order.forEach(i => expect(i).toBeGreaterThan(-1));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(h).toContain('data-testid="screening-bar" style="width:25%');
    expect(h).not.toContain("Each location is checked");
  });
});

import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SeverityPatterns from "../src/SeverityPatterns.jsx";

const f = (props) => ({ properties: { Initial_Impact_Type: "02 - Angle", Max_Injury: "None", Classification_Of_Accident: "03 - P.D. only", Light: "01 - Daylight", Environment_Condition: "01 - Clear", Location: "A ST @ B ST (0001)", Geo_ID: "0001", ...props } });
const data = [
  ...Array(12).fill(f({})),
  f({ Max_Injury: "03 - Major", Classification_Of_Accident: "02 - Non-fatal injury" }),
  f({ Location: "A btwn B & C (__1)", Geo_ID: "__1", Initial_Impact_Type: "03 - Rear end" }),
];
const html = renderToStaticMarkup(React.createElement(SeverityPatterns, { collisions: data }));

describe("Severity Patterns on the Stats tab", () => {
  it("has the All / Intersections / Mid-block switch with counts, All selected", () => {
    expect(html).toContain('data-testid="location-type-switch"');
    expect(html).toMatch(/data-location-type="all"[^>]*>All <span[^>]*>\(14\)/);
    expect(html).toMatch(/aria-checked="true" data-location-type="all"/);
    expect(html).toMatch(/Intersections <span[^>]*>\(13\)/);
    expect(html).toMatch(/Mid-Block <span[^>]*>\(1\)/);
  });
  it("draws a bar per collision type with n and the serious share", () => {
    expect(html).toContain('data-type="Angle"');
    expect(html).toContain("n = 13");
    expect(html).toContain("7.7%");                            // 1 serious of 13
    expect(html).toContain('data-type="Rear-End"');
  });
  it("draws the lighting × weather grid, hiding small cells", () => {
    expect(html).toContain('data-cell="daylight-clear"');
    expect(html).toMatch(/data-cell="daylight-rain"[\s\S]*?>–</);
    expect(html).toContain("fewer than 10 collisions");
  });
});

import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import StudyAreaCard from "../src/StudyAreaCard.jsx";
import { SELECTION_MODES } from "../src/studyArea.js";

const search = { value: "", onChange: () => {}, onSubmit: () => {}, busy: false };
const card = (props = {}) => renderToStaticMarkup(React.createElement(StudyAreaCard,
  { modes: SELECTION_MODES, mode: "corridor", drawing: false, onMode: () => {}, search, ...props }, props.children));

describe("Study Area card", () => {
  it("reads top to bottom: title, search, the three modes in order, then the mode's own controls", () => {
    const h = card({ children: React.createElement("div", { "data-testid": "mode-body" }, "x") });
    const at = ["Study Area</span>", 'data-testid="address-search"', 'data-mode="corridor"', 'data-mode="polygon"', 'data-mode="radius"', 'data-testid="mode-body"'].map(x => h.indexOf(x));
    at.forEach(i => expect(i).toBeGreaterThan(-1));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(h).toMatch(/aria-pressed="true"[^>]*data-mode="corridor"|data-mode="corridor" aria-pressed="true"/);
    ["Street Corridor", "Custom Area", "Point Radius"].forEach(l => expect(h).toContain(`>${l}<`));
  });
  it("sits at the top left of the map", () => {
    expect(card()).toMatch(/data-testid="study-card"[^>]*style="position:absolute;top:12px;left:12px/);
  });
  it("shows ✎ on the mode being drawn, and not for Point Radius", () => {
    expect(card({ drawing: true })).toContain("✎ Street Corridor");
    expect(card({ mode: "radius", drawing: true })).not.toContain("✎");
  });
  it("search submits on Enter (a form) and the button is a quiet outline, not a filled one", () => {
    const h = card();
    expect(h).toMatch(/<form[\s\S]*<input[^>]*data-testid="address-search"[\s\S]*<button type="submit"/);
    expect(h).toMatch(/<button type="submit"[^>]*background:none/);
  });
});

describe("app wiring", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  it("the card holds the corridor, radius and custom area controls; the old floating corridor card is gone", () => {
    const c = app.slice(app.indexOf("<StudyAreaCard"), app.indexOf("</StudyAreaCard>"));
    expect(c).toContain("<CorridorPanel embedded");
    expect(c).toContain("RADIUS_PRESETS.map");
    expect(c).toMatch(/selectionMode === "polygon"/);
    expect(app.match(/<CorridorPanel/g)).toHaveLength(1);
  });
  it("the mode buttons keep the old rules", () => {
    expect(app).toMatch(/if \(id === "radius"\) return switchToRadius\(\);/);
    expect(app).toMatch(/if \(id === "polygon"\) return on \? \(drawMode \? undefined : clearPolygon\(\)\) : switchToPolygon\(\);/);
    expect(app).toMatch(/if \(!on\) switchToCorridor\(\);/);
  });
  it("the map's zoom buttons moved to the bottom right", () => {
    const map = readFileSync(new URL("../src/CollisionMap.jsx", import.meta.url), "utf8");
    expect(map).toContain("zoomControl: false");
    expect(map).toContain('L.control.zoom({ position: "bottomright" })');
  });
});

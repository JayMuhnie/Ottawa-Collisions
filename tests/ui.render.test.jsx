import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import FilterBar, { Dropdown, nextSelection, pickFromNone, dropdownSummary, YEAR_KIND, TYPE_KIND } from "../src/FilterBar.jsx";
import ShareMenu from "../src/ShareMenu.jsx";

const none = { years: [], types: [], severity: [], involvement: [] };
const bar = (filters) => renderToString(
  <FilterBar allYears={["2019", "2020", "2021"]} allTypes={["Angle", "Head-On"]} filters={filters}
    onFiltersChange={() => {}} showHeatmap={false} onHeatmapToggle={() => {}} filteredCount={5} totalCount={9} />
);

describe("filter bar", () => {
  it("years and types are dropdowns, severity stays as chips", () => {
    const html = bar(none);
    expect(html).toContain("Year");
    expect(html).toContain("Major Injury");
    expect(html).toContain("Minor/Minimal Injury");
    expect(html).not.toContain("Non-fatal Injury");
    expect(html).not.toContain("level unknown");     // only offered when the data needs it
    expect(html).not.toContain(">2020<");          // the year list is hidden until the dropdown opens
    expect(html).not.toContain("Clear All");        // nothing active yet
  });
  it("active filters are summarised and can be cleared", () => {
    const html = bar({ ...none, years: ["2019", "2020"], severity: ["Fatal"] }).replace(/<!-- -->/g, "");
    expect(html).toContain("2019–2020");
    expect(html).toContain("Clear All");
    expect(html).toContain("5 / 9 shown");
    expect(bar({ ...none, years: ["2019", "2020", "2021"] }).replace(/<!-- -->/g, "")).toContain("2019–2021");
  });
});

describe("year filter: the button shows the years themselves", () => {
  const years = ["2017", "2018", "2019", "2020", "2021", "2022", "2024"];
  const last5 = ["2019", "2020", "2021", "2022", "2024"];
  const withYears = (selected, extra = {}) => renderToString(
    <FilterBar allYears={years} allTypes={[]} defaultYears={last5} dataYears={[2017, 2018, 2019, 2020, 2021, 2022, 2024]} filters={{ ...none, years: selected }}
      onFiltersChange={() => {}} showHeatmap={false} onHeatmapToggle={() => {}} filteredCount={5} totalCount={9} {...extra} />
  ).replace(/<!-- -->/g, "");
  it("the default 5 years read 2019–2024: 2023 is not in the City's data, so 2022 and 2024 are next to each other", () => {
    expect(withYears(last5)).toContain("2019–2024");
    expect(withYears([...last5].reverse())).toContain("2019–2024");     // order does not matter
    expect(withYears(last5)).not.toContain("Last 5 years of data");
  });
  it("no filter reads All Years", () => {
    expect(withYears([])).toContain(">All Years<");
  });
});

describe("dropdownSummary", () => {
  const Y = ["2017", "2018", "2019", "2020", "2021", "2022", "2024"];
  const layer = { ...YEAR_KIND, sequence: Y };
  it.each([
    [[], "All Years"],
    [["2022"], "2022"],
    [["2019", "2020", "2021"], "2019–2021"],
    [["2019", "2020", "2021", "2022", "2024"], "2019–2024"],
    [["2022", "2024"], "2022–2024"],
    [["2017", "2018", "2020", "2021", "2024"], "2017–2018, 2020–2021, 2024"],
    [["2017", "2019", "2021", "2024"], "4 Years"],                 // more than three pieces: a count
    [Y, "2017–2024"],
  ])("years %j → %s", (sel, want) => expect(dropdownSummary(Y, sel, false, layer)).toBe(want));
  it("a year the selected area has no collisions in still breaks a range, if the City has data for it", () => {
    const optsHere = ["2019", "2021", "2022"];                       // this area: none in 2020
    expect(dropdownSummary(optsHere, ["2019", "2021"], false, layer)).toBe("2019, 2021");
    expect(dropdownSummary(optsHere, ["2019", "2021"], false, YEAR_KIND)).toBe("2019–2021");   // without the City's list, the area's years decide
  });
  it("after Deselect All it asks for a choice", () => {
    expect(dropdownSummary(Y, ["2019"], true, YEAR_KIND)).toBe("Choose Years");
    expect(dropdownSummary(["Angle"], [], true, TYPE_KIND)).toBe("Choose Types");
  });
  it("impact types: All Types, up to two names, then a count", () => {
    const T = ["Angle", "Head-On", "Rear-End"];
    expect(dropdownSummary(T, [], false, TYPE_KIND)).toBe("All Types");
    expect(dropdownSummary(T, ["Angle", "Rear-End"], false, TYPE_KIND)).toBe("Angle, Rear-End");
    expect(dropdownSummary(T, T, false, TYPE_KIND)).toBe("3 Types");
  });
  it("the filter bar gives the year dropdown the City's years and the type dropdown its wording", async () => {
    const { readFileSync } = await import("node:fs");
    const bar = readFileSync(new URL("../src/FilterBar.jsx", import.meta.url), "utf8");
    expect(bar).toContain("kind={{ ...YEAR_KIND, sequence: (dataYears || []).map(String) }}");
    expect(bar).toMatch(/label="impact types"[^\n]*kind=\{TYPE_KIND\} \/>/);
    expect(readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8")).toMatch(/defaultYears=\{defaultYears\}\s*dataYears=\{dataYears\}/);
  });
});

describe("filter dropdowns show 'All' as everything ticked", () => {
  const opts = ["Angle", "Rear-End", "Sideswipe"];
  const open = (selected, extra = {}) => renderToString(
    <Dropdown label="impact types" options={opts} selected={selected} onChange={() => {}} defaultOpen {...extra} />
  ).replace(/<!-- -->/g, "");
  const tickedCount = (html) => (html.match(/<input[^>]*checked=""/g) || []).length;
  const tickedLabels = (html) => [...html.matchAll(/<input[^>]*?(checked="")?[^>]*\/?>(Angle|Rear-End|Sideswipe)/g)].filter(m => /checked=""/.test(m[0])).map(m => m[2]);

  it("with no filter every box is ticked and the button says All", () => {
    const h = open([]);
    expect(tickedCount(h)).toBe(3);
    expect(h).toContain(">All<");
  });
  it("with a filter only the chosen boxes are ticked", () => {
    const h = open(["Angle", "Sideswipe"]);
    expect(tickedCount(h)).toBe(2);
    expect(tickedLabels(h).sort()).toEqual(["Angle", "Sideswipe"]);
  });
  it("the year dropdown opens with the default last 5 years ticked", () => {
    const years = ["2018", "2019", "2020", "2021", "2022", "2024"];
    const h = open(["2019", "2020", "2021", "2022", "2024"], { options: years, quick: { label: "Last 5 Years", values: ["2019", "2020", "2021", "2022", "2024"] }, kind: YEAR_KIND });
    expect(tickedCount(h)).toBe(5);
    expect(h).toContain("2019–2024");
    expect(h).toContain("Last 5 Years</button>");
  });
  it("offers Deselect all while everything is ticked, both links once a filter is set (no separate 'Clear')", () => {
    const all = open([]);
    expect(all).toContain(">Deselect All<");
    expect(all).not.toContain(">Select All<");
    expect(all).not.toContain(">Clear<");
    const some = open(["Angle"]);
    expect(some).toContain(">Select All<");
    expect(some).toContain(">Deselect All<");
  });
  it("picking from nothing: the first tick becomes the whole filter, and a lone option stays 'no filter'", () => {
    expect(pickFromNone(["a", "b", "c"], "b")).toEqual(["b"]);
    expect(pickFromNone(["only"], "only")).toEqual([]);
  });

  describe("ticking and unticking", () => {
    const o = ["a", "b", "c"];
    it("unticking a box from 'All' keeps the others", () => {
      expect(nextSelection(o, [], "b")).toEqual(["a", "c"]);
    });
    it("unticking from a narrowed filter removes just that one", () => {
      expect(nextSelection(o, ["a", "b"], "a")).toEqual(["b"]);
    });
    it("ticking a box adds it", () => {
      expect(nextSelection(o, ["a"], "c")).toEqual(["a", "c"]);
    });
    it("ticking the last unticked box goes back to no filter", () => {
      expect(nextSelection(o, ["a", "c"], "b")).toEqual([]);
    });
    it("the last ticked box cannot be unticked", () => {
      expect(nextSelection(o, ["b"], "b")).toEqual(["b"]);
      expect(nextSelection(["only"], [], "only")).toEqual([]);          // a single option stays 'All'
    });
    it("a stale value that is no longer an option does not stop it returning to 'All'", () => {
      expect(nextSelection(o, ["a", "b", "zzz"], "c")).toEqual([]);
    });
  });
});

describe("share menu", () => {
  it("shows a brief confirmation on the button", () => {
    const m = (message) => renderToString(<ShareMenu onCopyLink={() => {}} onSave={() => {}} onLoad={() => {}} canShare message={message} />);
    expect(m("")).toContain("Share &amp; Save");
    expect(m("copied")).toContain("Link copied");
    expect(m("error")).toContain("Invalid file");
  });
});

describe("wording of the impact-type filter and of out-of-area collisions", () => {
  const { readFileSync } = require("node:fs");
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  it("the filter is labelled Impact Type, not just Type", () => {
    expect(src("FilterBar.jsx")).toContain(">Impact Type</span>");
    expect(src("FilterBar.jsx")).not.toMatch(/>Type<\/span>/);
  });
  it("out-of-area collisions are described the same way in the legend, the strip and the popup", async () => {
    const m = await import("../src/selection.js");
    expect(m.OUT_OF_AREA_LEGEND).toBe("Outside area, same location ID");
    expect(m.OUT_OF_AREA_POPUP).toBe("Outside selected area, same location ID");
    expect(m.outOfAreaStrip(3)).toBe("+3 outside area, same location ID");
    expect(m.OUT_OF_AREA_HINT).toMatch(/share a location ID/);
    expect(src("App.jsx")).toContain("{OUT_OF_AREA_LEGEND}");
    expect(src("App.jsx")).toContain("outOfAreaStrip(outOfAreaSet.size)");
    expect(src("CollisionMap.jsx")).toContain("${OUT_OF_AREA_POPUP}");
    expect(src("App.jsx")).not.toContain("out-of-area (same location)");
    expect(src("App.jsx")).not.toContain("Outside area (same location)");
  });
});

describe("Select all / Deselect all wording is the same everywhere", () => {
  it("the Filter Locations list uses the same two labels as the dropdowns", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/RepeatLocations.jsx", import.meta.url), "utf8");
    expect(src).toMatch(/>Select All<\/button>/);
    expect(src).toMatch(/>Deselect All<\/button>/);
    expect(src).not.toMatch(/>None<\/button>/);
  });
});

describe("the top-bar controls share one size", () => {
  const { readFileSync } = require("node:fs");
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  const app = read("App.jsx");
  const header = app.slice(app.indexOf("<header"), app.indexOf("</header>"));
  it("the size tokens are defined once, in the theme CSS", () => {
    const css = read("theme.css");
    expect(css).toMatch(/--ctl-h:\s*32px/);
    expect(css).toMatch(/--ctl-inner-h:\s*24px/);
  });
  it("the search box, Search, Share & Save and Theme are all --ctl-h tall", () => {
    expect(header.match(/height: "var\(--ctl-h\)"/g).length).toBeGreaterThanOrEqual(3);      // input, SEARCH, radius input
    expect(read("ShareMenu.jsx")).toContain('height: "var(--ctl-h)"');
    expect(read("ThemePicker.jsx")).toContain('height: "var(--ctl-h)"');
  });
  it("the mode switch and the radius presets are segmented groups of the same height, with the same button size", () => {
    expect(header.match(/<div style=\{segGroup\}>/g)).toHaveLength(2);
    expect(header.match(/\.\.\.segBtn,/g).length).toBe(2);        // the selection modes and the radius presets (one JSX map each)
    expect(app).toMatch(/const segGroup = \{[^}]*height: "var\(--ctl-h\)"/);
    expect(app).toMatch(/const segBtn = \{ height: "var\(--ctl-inner-h\)"[^}]*fontSize: 12/);
  });
  it("the Polygon and Corridor header buttons use the same height and font", () => {
    expect(header.match(/\.\.\.hdrBtn/g).length).toBeGreaterThanOrEqual(3);
    expect(app).toMatch(/const hdrBtn = \{ height: "var\(--ctl-h\)"[^}]*fontSize: 12/);
  });
  it("no leftover one-off paddings or 11px fonts on header buttons", () => {
    expect(header).not.toMatch(/padding: "(4px 10px|5px 8px|7px 14px|7px 12px|4px 6px)"/);
    expect(read("ShareMenu.jsx")).not.toContain('padding: "6px 12px", fontSize: 11');
    expect(read("ThemePicker.jsx")).not.toContain("height: 29");
  });
});

describe("selection modes: corridor first and default, with plain-language labels", () => {
  it("order, labels and default", async () => {
    const { readFileSync } = await import("node:fs");
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    const ids = [...app.matchAll(/\{ id: "(corridor|polygon|radius)",\s+label: "([^"]+)"/g)].map(m => [m[1], m[2]]);
    expect(ids).toEqual([["corridor", "Street Corridor"], ["polygon", "Custom Area"], ["radius", "Point Radius"]]);
    expect(app).toMatch(/export const DEFAULT_SELECTION_MODE = "corridor";/);
    expect(app).toMatch(/useState\(DEFAULT_SELECTION_MODE\)/);
    expect(app).toMatch(/useState\(DEFAULT_SELECTION_MODE !== "radius"\)/);     // opens ready to draw
    expect(app).toContain(">STUDY AREA</span>");
    expect(app).not.toMatch(/\( \) Radius|\[ \] Polygon|~ Corridor/);
    expect(app).toContain("{drawing ? `✎ ${m.label}` : m.label}");             // the label stays visible while drawing
  });
});

describe("side panel scrolling reaches the end of every tab", () => {
  it("the tabs fill the space under the report buttons, not the panel's full height", async () => {
    const { readFileSync } = await import("node:fs");
    const stats = readFileSync(new URL("../src/StatsPanel.jsx", import.meta.url), "utf8");
    expect(stats).toMatch(/data-testid="stats-panel" style=\{\{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 \}\}/);
    expect(stats).toMatch(/data-testid="stats-scroll" style=\{\{ flex: 1, minHeight: 0, overflowY: "auto"/);
    expect(stats).not.toMatch(/flexDirection: "column", height: "100%"/);
    const loc = readFileSync(new URL("../src/RepeatLocations.jsx", import.meta.url), "utf8");
    expect(loc).toContain('overflowY: "auto", flex: 1, minHeight: 0');
  });
});

describe("corridor width label", () => {
  it("reads Corridor width, with no each-side note", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/CorridorPanel.jsx", import.meta.url), "utf8");
    expect(src).toContain(">Corridor Width</div>");
    expect(src).not.toMatch(/Total width|each side of the line/);
  });
});

describe("labels name the thing, in Title Case", () => {
  const { readFileSync } = require("node:fs");
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  it("uses the agreed names", () => {
    const stats = src("StatsPanel.jsx"), bar = src("FilterBar.jsx"), app = src("App.jsx"), loc = src("RepeatLocations.jsx"), cor = src("CorridorPanel.jsx");
    expect(stats).toMatch(/label: "TIA Screening".*\n.*label: "Statistics".*\n.*label: "Locations"/);
    expect(stats).toContain(">Collisions by Year<");
    expect(bar).toContain(">Road Users</span>");
    expect(bar).toMatch(/>Map Display<\/span>\s*<Chip[^>]*>Heat Map<\/Chip>/);
    expect(app).toContain(">RADIUS</span>");
    expect(app).toContain(">STUDY AREA</span>");
    expect(app).toMatch(/Statistics\{filteredCollisions\.length/);
    expect(loc).toContain(">Repeat Locations</button>");
    expect(loc).toContain('label: "Unknown Injury"');
    expect(cor).toContain(">Add Corridor</button>");
    expect(app).toContain(">Redraw</button>");
  });
  it("has none of the old wording or decorations left", () => {
    const all = ["StatsPanel.jsx", "FilterBar.jsx", "App.jsx", "RepeatLocations.jsx", "CorridorPanel.jsx", "ShareMenu.jsx", "ReportPage.jsx"].map(src).join("\n");
    for (const old of [">Involves<", ">DISTANCE<", "🔁", "+ Add corridor", "~ Redraw", "Year-over-Year", "Inj. unk.", ">Heatmap<", '"Heatmap"', ">Log out<", ">Select all<", ">Deselect all<", ">Clear all<", ">Cancel line<", '"By frequency"', '"Copy link"', '"Save settings…"'])
      expect(all, old).not.toContain(old);
  });
});

describe("corridor panel has no whole-intersection switch", () => {
  it("the checkbox and its state are gone", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    expect(read("CorridorPanel.jsx")).not.toMatch(/checkbox|wholeIntersections|whole intersection/i);
    expect(read("App.jsx")).not.toMatch(/wholeIntersections|setWholeIntersections|applyWhole/);
  });
});

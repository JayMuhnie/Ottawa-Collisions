import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import FilterBar, { Dropdown, nextSelection } from "../src/FilterBar.jsx";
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
    expect(html).not.toContain("Clear all");        // nothing active yet
  });
  it("active filters are summarised and can be cleared", () => {
    const html = bar({ ...none, years: ["2019", "2020"], severity: ["Fatal"] }).replace(/<!-- -->/g, "");
    expect(html).toContain("2019, 2020");
    expect(html).toContain("Clear all");
    expect(html).toContain("5 / 9 shown");
    expect(bar({ ...none, years: ["2019", "2020", "2021"] })).toContain("3 selected");
  });
});

describe("year filter and the last 5 years of data", () => {
  const years = ["2017", "2018", "2019", "2020", "2021", "2022", "2024"];
  const last5 = ["2019", "2020", "2021", "2022", "2024"];
  const withYears = (selected, defaultYears = last5) => renderToString(
    <FilterBar allYears={years} allTypes={[]} defaultYears={defaultYears} filters={{ ...none, years: selected }}
      onFiltersChange={() => {}} showHeatmap={false} onHeatmapToggle={() => {}} filteredCount={5} totalCount={9} />
  ).replace(/<!-- -->/g, "");
  it("names the default selection instead of '5 selected'", () => {
    expect(withYears(last5)).toContain("Last 5 years of data");
    expect(withYears([...last5].reverse())).toContain("Last 5 years of data");   // order does not matter
  });
  it("any other selection is described as before", () => {
    expect(withYears(["2019", "2020", "2021"])).toContain("3 selected");
    expect(withYears(["2022"])).toContain("2022");
    expect(withYears(["2022"])).not.toContain("Last 5 years of data");
    expect(withYears([])).not.toContain("Last 5 years of data");
    // five years, but not THE last five: must not be called that
    expect(withYears(["2017", "2018", "2019", "2020", "2021"])).toContain("5 selected");
    expect(withYears(["2017", "2018", "2019", "2020", "2021"])).not.toContain("Last 5 years of data");
  });
  it("without a default (nothing loaded) it never claims the last 5 years", () => {
    expect(withYears(last5, [])).toContain("5 selected");
  });
});

describe("filter dropdowns show 'All' as everything ticked", () => {
  const opts = ["Angle", "Rear-End", "Sideswipe"];
  const open = (selected, extra = {}) => renderToString(
    <Dropdown label="types" options={opts} selected={selected} onChange={() => {}} defaultOpen {...extra} />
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
    const h = open(["2019", "2020", "2021", "2022", "2024"], { options: years, quick: { label: "Last 5 years", values: ["2019", "2020", "2021", "2022", "2024"], summary: "Last 5 years of data" } });
    expect(tickedCount(h)).toBe(5);
    expect(h).toContain("Last 5 years of data");
    expect(h).toContain("Last 5 years</button>");
  });
  it("has Select all but no 'Clear' (clearing a filter IS selecting all)", () => {
    const h = open([]);
    expect(h).toContain("Select all");
    expect(h).not.toContain(">Clear<");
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

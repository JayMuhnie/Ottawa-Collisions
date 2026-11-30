import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import FilterBar from "../src/FilterBar.jsx";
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
    expect(html).toContain("Non-fatal Injury");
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

describe("share menu", () => {
  it("shows a brief confirmation on the button", () => {
    const m = (message) => renderToString(<ShareMenu onCopyLink={() => {}} onSave={() => {}} onLoad={() => {}} canShare message={message} />);
    expect(m("")).toContain("Share &amp; Save");
    expect(m("copied")).toContain("Link copied");
    expect(m("error")).toContain("Invalid file");
  });
});

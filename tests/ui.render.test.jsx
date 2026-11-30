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

describe("share menu", () => {
  it("shows a brief confirmation on the button", () => {
    const m = (message) => renderToString(<ShareMenu onCopyLink={() => {}} onSave={() => {}} onLoad={() => {}} canShare message={message} />);
    expect(m("")).toContain("Share &amp; Save");
    expect(m("copied")).toContain("Link copied");
    expect(m("error")).toContain("Invalid file");
  });
});

import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import Brand, { APP_NAME } from "../src/Brand.jsx";

describe("header brand and page title", () => {
  const html = renderToString(<Brand />).replace(/<!-- -->/g, "");
  it("shows the two-part name as the page's main heading", () => {
    expect(html).toMatch(/<h1[^>]*>Ottawa <span[^>]*>Collision Explorer<\/span><\/h1>/);
  });
  it("shows where the data comes from, with Open Data capitalised", () => {
    expect(html).toContain("City of Ottawa Open Data");
    expect(html).not.toContain("OPEN DATA");
    expect(html).not.toContain("COLLISIONS (");
  });
  it("has the map-pin mark, hidden from screen readers", () => {
    expect(html).toMatch(/data-testid="brand"[\s\S]*?aria-hidden="true"[\s\S]*?<svg/);
  });
  it("uses theme colours, so it works in light and dark", () => {
    const brand = html.slice(html.indexOf('data-testid="brand"'), html.indexOf("City of Ottawa Open Data"));
    expect(brand).toContain("var(--accent)"); expect(brand).toContain("var(--text-strong)");
    expect(brand).not.toMatch(/#[0-9a-fA-F]{3,6}/);
  });
  it("the browser tab says the same name", () => {
    expect(readFileSync(new URL("../index.html", import.meta.url), "utf8")).toContain(`<title>${APP_NAME}</title>`);
    expect(APP_NAME).toBe("Ottawa Collision Explorer");
  });
});

describe("the header uses the brand", () => {
  it("App renders <Brand /> and no longer has the old all-caps title", () => {
    const src = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(src).toContain("<Brand />");
    expect(src).not.toContain("CITY OF OTTAWA COLLISIONS");
  });
});

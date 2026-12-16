import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { THEMES, DEFAULT_THEME, THEME_STORAGE_KEY, THEME_VARS, themeById, normalizeThemeId } from "../src/themes.js";
import ThemePicker from "../src/ThemePicker.jsx";
import ReportPage, { REPORT_PALETTES } from "../src/ReportPage.jsx";
import { makeFeature } from "./helpers/dataset.js";

const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");
const block = (id) => {
  const m = css.match(new RegExp(`:root\\[data-scheme="${id}"\\]\\s*\\{([^}]*)\\}`));
  return m ? m[1] : null;
};
const vars = (id) => Object.fromEntries([...block(id).matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));

// WCAG contrast ratio between two #rrggbb colours (alpha colours are mixed over a backdrop first)
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("colour schemes", () => {
  it("are just the two chosen ones (dark Graphite and teal, light Sand and teal), and graphite is the default", () => {
    expect(THEMES.map(t => t.id)).toEqual(["graphite", "sand"]);
    expect(THEMES.map(t => t.mode)).toEqual(["dark", "light"]);
    expect(DEFAULT_THEME).toBe("graphite");
  });
  it("the removed schemes are gone from the CSS and the report palettes, and the old cyan default with them", () => {
    expect(css).not.toMatch(/espresso|spruce/i);
    expect(css).not.toMatch(/\[data-theme/);          // no selector for the old dark/light blocks
    expect(css).not.toContain("#00b4d8");
    expect(Object.keys(REPORT_PALETTES)).toEqual(["graphite", "sand"]);
  });
  it("graphite is also the plain :root default, so the page is dark before any scheme is set", () => {
    expect(css).toMatch(/:root,\s*:root\[data-scheme="graphite"\]\s*\{/);
  });
  it("a browser that saved a removed scheme opens in Graphite, one that saved an old 'light' in Sand", () => {
    ["espresso", "spruce", "dark", "graphite"].forEach(v => expect(normalizeThemeId(v)).toBe("graphite"));
    ["light", "sand"].forEach(v => expect(normalizeThemeId(v)).toBe("sand"));
  });
  it("the page sets the saved scheme before it paints (no flash of the wrong theme), by the same rule", async () => {
    const vm = await import("node:vm");
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const run = (saved, throws = false) => {
      const el = { dataset: {} };
      const ls = { getItem: (k) => { if (throws) throw new Error("blocked"); return k === THEME_STORAGE_KEY ? saved : "wrong key read"; } };
      vm.runInNewContext(code, { localStorage: ls, document: { documentElement: el } });
      return el.dataset;
    };
    expect(run("sand")).toEqual({ scheme: "sand", theme: "light" });
    expect(run("light")).toEqual({ scheme: "sand", theme: "light" });
    for (const v of ["graphite", "espresso", "spruce", "dark", null, "banana"]) expect(run(v)).toEqual({ scheme: "graphite", theme: "dark" });
    expect(() => run(null, true)).not.toThrow();                   // storage blocked: nothing set, the CSS default (graphite) applies
    // and it agrees with normalizeThemeId for every saved value
    for (const v of ["sand", "light", "graphite", "dark", "espresso", "x", null]) expect(run(v).scheme).toBe(normalizeThemeId(v));
  });
  it.each(THEMES.map(t => t.id))("%s defines every variable the app uses", (id) => {
    expect(block(id)).not.toBeNull();
    const v = vars(id);
    THEME_VARS.forEach(name => expect(v[name], `${id} is missing ${name}`).toBeTruthy());
  });
  it.each(THEMES)("$id: its dark/light mode matches its colour-scheme, and the picker swatch shows its real colours", (t) => {
    const v = vars(t.id);
    expect(v["color-scheme"]).toBe(t.mode);
    expect(t.swatch).toEqual([v["--bg"], v["--bg-panel"], v["--accent"]]);
  });
  it.each(THEMES)("$id: text is readable (WCAG AA, 4.5:1) on the panel and the page", (t) => {
    const v = vars(t.id);
    for (const surface of [v["--bg"], v["--bg-panel"]]) {
      expect(ratio(v["--text"], surface)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(v["--text-dim"], surface)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(v["--accent"], surface)).toBeGreaterThanOrEqual(4.5);          // accent is used as text and as a button fill
    }
    expect(ratio(v["--on-accent"], v["--accent"])).toBeGreaterThanOrEqual(4.5);     // label on an accent button
  });
  it("keeps the colours that mean something (severity, pedestrians and cyclists) distinct from every accent", () => {
    THEMES.forEach(t => {
      const a = vars(t.id)["--accent"];
      ["#e74c3c", "#e67e22", "#f1c40f", "#2ecc71"].forEach(c => expect(a.toLowerCase()).not.toBe(c));
    });
  });
});

describe("saved theme", () => {
  it("a saved scheme id is kept", () => THEMES.forEach(t => expect(normalizeThemeId(t.id)).toBe(t.id)));
  it("older saved values map to the nearest scheme", () => {
    expect(normalizeThemeId("dark")).toBe("graphite");
    expect(normalizeThemeId("light")).toBe("sand");
  });
  it("anything else, or nothing, is the default", () => {
    [null, undefined, "", "banana", 3].forEach(v => expect(normalizeThemeId(v)).toBe("graphite"));
  });
  it("themeById falls back to the default", () => {
    expect(themeById("sand").mode).toBe("light");
    expect(themeById("nope").id).toBe("graphite");
  });
});

describe("ThemePicker", () => {
  it("shows a Theme button naming the current scheme, with the list closed", () => {
    const html = renderToString(<ThemePicker value="sand" onChange={() => {}} />);
    expect(html).toContain('aria-label="Colour theme: Sand and teal"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="listbox"');
  });
});

describe("the app's own colours follow the scheme", () => {
  it("the Print Report button uses the accent, not a fixed blue gradient", () => {
    const src = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(src).not.toContain("linear-gradient(135deg, #0078C8");
    expect(src).toMatch(/setShowReport\(true\)\}[\s\S]{0,200}background: "var\(--accent\)"/);
  });
});

describe("no fixed cyan or blue left in the main app's chrome", () => {
  it.each(["App.jsx", "RepeatLocations.jsx"])("%s uses the accent variable for tints and for text on accent fills", (f) => {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    expect(src).not.toMatch(/rgba\(0,\s*(120|180),\s*(200|216)/);
    expect(src).not.toContain("var(--accent, #0078C8)");
  });
  it("the heatmap basis switch's selected label uses --on-accent (white would vanish on a cream accent)", () => {
    const src = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(src).toMatch(/heatBasis === id \? "var\(--on-accent\)"/);
  });
});

describe("the Stats tab charts follow the colour scheme", () => {
  const stats = readFileSync(new URL("../src/StatsPanel.jsx", import.meta.url), "utf8");
  it("draws no fixed colours: every chart colour is a theme variable", () => {
    expect(stats).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(stats).not.toMatch(/rgba?\(/);
  });
  it("the collision-type count chart is gone (Severity by Collision Type shows the same types with n), and so is the old palette", () => {
    expect(stats).not.toMatch(/<BarChart|<Bar /);
    expect(stats).not.toContain(">Collision Type<");
    expect(stats).not.toContain("CHART_PALETTE");
    expect(readFileSync(new URL("../src/utils.js", import.meta.url), "utf8")).not.toContain("CHART_PALETTE");
  });
  it("the trend line uses the accent too", () => {
    expect(stats).toMatch(/<Line [^>]*stroke=\{accent\}/);
  });
});

describe("the link carries the map view and style, never the theme", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  it("every place that builds a link passes the view and the map style, and none passes the theme", () => {
    expect(app).toMatch(/encodeState\(\{ boundary, filters, excluded: \[\.\.\.excludedGeoIds\], view: viewRef\.current, display \}\)/);
    expect(app.match(/encodeState\(/g).length).toBe(2);       // linkSearch, and the corridor validation (no theme either)
    expect(app).not.toMatch(/encodeState\([^)]*(theme|scheme)/);
  });
  it("loading a link and restoring the last session both apply the view and the style", () => {
    expect(app).toMatch(/applyLinkState\(u\.state\)/);
    expect(app).toMatch(/applyLinkState\(restoreOffer\)/);
    expect(app).toMatch(/setViewRequest\(st\.view \|\| null\)/);
  });
  it("the link is rewritten when the map style changes and when the map stops moving", () => {
    expect(app).toMatch(/\[boundary, filters, excludedGeoIds, showHeatmap, showCircles, heatBasis\]\);\s*\n\s*\n?\s*const copyLink/);
    expect(app).toMatch(/onViewChange=\{handleViewChange\}/);
  });
});

describe("the report preview follows the colour scheme", () => {
  const rv = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith("--r-")));
  const html = (scheme) => renderToString(<ReportPage collisions={[makeFeature(1, 45.42, -75.7, { Geo_ID: "1", Location: "A @ B (1)", Accident_Year: 2020 })]} locationLabel="t"
    boundary={{ type: "radius", lat: 45.42, lng: -75.7, radiusKm: 0.25 }} onBack={() => {}} theme={themeById(scheme).mode} scheme={scheme} />);
  it.each(THEMES.map(t => t.id))("%s: the report palette uses the app's own page colour and accent", (id) => {
    const p = REPORT_PALETTES[id], v = vars(id);
    expect(p["--r-bg"]).toBe(v["--bg"]);
    expect(p["--r-accent"]).toBe(v["--accent"]);
    expect(p["--r-on-accent"]).toBe(v["--on-accent"]);
  });
  it.each(THEMES.map(t => t.id))("%s: it has every colour the other palettes have, and shows on screen", (id) => {
    expect(Object.keys(REPORT_PALETTES[id]).sort()).toEqual(Object.keys(REPORT_PALETTES.graphite).sort());
    const h = html(id);
    expect(h).toContain(`data-report-scheme="${id}"`);
    expect(h).toContain(`--r-bg:${REPORT_PALETTES[id]["--r-bg"]}`);
    expect(h).toContain(`--r-accent:${REPORT_PALETTES[id]["--r-accent"]}`);
  });
  it.each(THEMES.map(t => t.id))("%s: report text, dim text, accent and the Print button label are readable (4.5:1)", (id) => {
    const p = REPORT_PALETTES[id];
    ["--r-text", "--r-dim", "--r-muted", "--r-accent"].forEach(k => expect(ratio(p[k], p["--r-bg"]), `${id} ${k}`).toBeGreaterThanOrEqual(4.5));
    expect(ratio(p["--r-on-accent"], p["--r-accent"])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(p["--r-strong"], p["--r-head"])).toBeGreaterThanOrEqual(4.5);
  });
  it("no fixed blue is left in the on-screen markup (the print rules are the only place #0078C8 stays)", () => {
    const body = html("graphite").replace(/<style>[\s\S]*?<\/style>/, "");
    expect(body.toLowerCase()).not.toContain("#0078c8");
    expect(body).not.toMatch(/rgba\(0,\s*120,\s*200/);
  });
  it("an older caller giving only a mode still gets a palette of that mode", () => {
    expect(renderToString(<ReportPage collisions={[]} locationLabel="t" boundary={null} onBack={() => {}} theme="light" />)).toContain("--r-bg:#f4efe5");
  });
  it("App hands the scheme to the report", () => {
    expect(readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8")).toMatch(/<ReportPage\s+theme=\{theme\}\s+scheme=\{scheme\}/);
  });
});

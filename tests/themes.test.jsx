import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { THEMES, DEFAULT_THEME, THEME_VARS, themeById, normalizeThemeId } from "../src/themes.js";
import ThemePicker from "../src/ThemePicker.jsx";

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
  it("are the four chosen ones, with unique ids, and graphite is the default", () => {
    expect(THEMES.map(t => t.id)).toEqual(["graphite", "espresso", "spruce", "sand"]);
    expect(new Set(THEMES.map(t => t.id)).size).toBe(4);
    expect(DEFAULT_THEME).toBe("graphite");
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
    const html = renderToString(<ThemePicker value="spruce" onChange={() => {}} />);
    expect(html).toContain('aria-label="Colour theme: Spruce and mist"');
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

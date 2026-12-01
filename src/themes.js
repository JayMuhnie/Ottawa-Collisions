// The colour schemes the theme picker offers. The colours themselves are CSS variables in theme.css, in a block per
// scheme (:root[data-scheme="<id>"]); this file lists which schemes exist, whether each is dark or light (the map
// tiles and the report preview follow that), and the three swatch colours the picker shows.
export const THEMES = [
  { id: "graphite", name: "Graphite and teal",    mode: "dark",  swatch: ["#121417", "#1a1d21", "#2dd4bf"] },
  { id: "sand",     name: "Sand and teal",        mode: "light", swatch: ["#f4efe5", "#fcfaf5", "#0f766e"] },
];
export const DEFAULT_THEME = "graphite";
export const THEME_STORAGE_KEY = "ottawa-collisions-theme";

export const themeById = (id) => THEMES.find(t => t.id === id) || THEMES.find(t => t.id === DEFAULT_THEME);

// What was saved in the browser -> a scheme id. Earlier versions saved "dark" or "light", and a few other schemes
// (espresso, spruce) existed for a while; the light one maps to Sand and everything else to Graphite.
export function normalizeThemeId(saved) {
  if (THEMES.some(t => t.id === saved)) return saved;
  if (saved === "light") return "sand";
  return DEFAULT_THEME;
}

// The CSS variables every scheme block must define (checked by tests, so a new scheme cannot miss one)
export const THEME_VARS = [
  "--bg", "--bg-panel", "--bg-bar", "--bg-overlay", "--bg-tooltip", "--bg-popup",
  "--text", "--text-strong", "--text-dim", "--surface-1", "--surface-2", "--border", "--border-strong",
  "--accent", "--on-accent", "--yellow", "--green", "--red", "--orange", "--shadow", "color-scheme",
];

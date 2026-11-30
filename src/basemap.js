// Basemap tile addresses, shared by the live map and the report map.
//
// CARTO (Positron light / Dark Matter dark) is used when a key is set at build time (VITE_CARTO_KEY). Its tiles stay
// sharp when zoomed in and come in a high-DPI version. Without a key, or if CARTO fails, the app falls back to Esri's
// gray canvas, whose tiles stop at zoom 16 and look grainy beyond that.

export const CARTO_HOST = "https://basemaps.cartocdn.com";
// Real tiles are requested up to zoom 18 (what CARTO's own Leaflet example uses). Zooming further enlarges the
// zoom-18 tile instead of asking for tiles that may not exist, which would leave the map blank.
export const CARTO_NATIVE_ZOOM = 18;
export const CARTO_MAX_ZOOM = 20;

export const cartoStyle = (dark) => (dark ? "dark_all" : "light_all");

// CARTO documents the style paths in two forms, so both are tried (in this order) before giving up on CARTO.
const PATHS = (style) => [`rastertiles/${style}`, style];

// Leaflet templates, in the order to try. {r} becomes "@2x" on high-DPI screens.
export const cartoLeafletUrls = (key, dark) =>
  PATHS(cartoStyle(dark)).map(p => `${CARTO_HOST}/${p}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}`);
export const cartoLeafletUrl = (key, dark) => cartoLeafletUrls(key, dark)[0];

// Fixed-tile address makers for the report map (it draws tiles itself), in the order to try; retina = the 512 px version
export const cartoTileUrls = (key, { dark = false, retina = true } = {}) =>
  PATHS(cartoStyle(dark)).map(p => (z, x, y) => `${CARTO_HOST}/${p}/${z}/${x}/${y}${retina ? "@2x" : ""}.png?key=${encodeURIComponent(key)}`);
export const cartoTileUrl = (key, opts) => cartoTileUrls(key, opts)[0];

// A key that is blank or only whitespace counts as no key
export const cleanKey = (k) => (typeof k === "string" && k.trim() ? k.trim() : null);

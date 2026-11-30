// Basemap tile addresses, shared by the live map and the report map.
//
// CARTO (Positron light / Dark Matter dark) is used when a key is set at build time (VITE_CARTO_KEY). Its tiles stay
// sharp to zoom 19+ and come in a high-DPI version. Without a key, or if CARTO fails, the app falls back to Esri's gray
// canvas, whose tiles stop at zoom 16 and look grainy beyond that.

export const CARTO_HOST = "https://basemaps.cartocdn.com/rastertiles";
export const CARTO_MAX_ZOOM = 19;

export const cartoStyle = (dark) => (dark ? "dark_all" : "light_all");

// Leaflet template: {r} becomes "@2x" on high-DPI screens
export const cartoLeafletUrl = (key, dark) =>
  `${CARTO_HOST}/${cartoStyle(dark)}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}`;

// One fixed tile (the report map draws them itself); retina = the 512 px version
export const cartoTileUrl = (key, { dark = false, retina = true } = {}) => (z, x, y) =>
  `${CARTO_HOST}/${cartoStyle(dark)}/${z}/${x}/${y}${retina ? "@2x" : ""}.png?key=${encodeURIComponent(key)}`;

// A key that is blank or only whitespace counts as no key
export const cleanKey = (k) => (typeof k === "string" && k.trim() ? k.trim() : null);

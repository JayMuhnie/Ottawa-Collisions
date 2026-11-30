// Pedestrian and cyclist symbols, used on the map, in the legend and in the report. Plain line figures, no glow.
// On the map they get a thin white outline (like the dots) so they stay readable on any background.
// Shapes are data so the map (HTML string) and React (JSX) draw exactly the same thing.

import React from "react";

const SHAPES = {
  pedestrian: {
    viewBox: "0 0 16 16",
    width: 16, height: 16,
    items: [
      { t: "circle", cx: 8, cy: 2.8, r: 2.1, fill: true },
      { t: "path", d: "M8 6v5.2M4.6 8.4 8 6.6l3.4 1.8M8 11.2 5.6 15M8 11.2 10.4 15", w: 1.9 },
    ],
  },
  cyclist: {
    viewBox: "0 0 18 12",
    width: 18, height: 12,
    items: [
      { t: "circle", cx: 4, cy: 8, r: 3, w: 1.2 },
      { t: "circle", cx: 14, cy: 8, r: 3, w: 1.2 },
      { t: "path", d: "M4 8 8 3.5 14 8M8 3.5 9.4 8", w: 1.2 },
    ],
  },
};

export const ICON_KINDS = Object.keys(SHAPES);
const ratio = (kind) => SHAPES[kind].width / SHAPES[kind].height;
// width for a given height (a cyclist is wider than a pedestrian)
export const iconWidth = (kind, size) => Math.round(size * ratio(kind) * 10) / 10;

// the shapes in one colour; outline = true draws them first in white, slightly heavier
function drawn(kind, color, outline) {
  const { items } = SHAPES[kind];
  const out = [];
  const one = (c, extra, key) => items.forEach((it, i) => {
    const w = it.w != null ? it.w + extra : 0;
    if (it.t === "circle") {
      out.push(it.fill
        ? { t: "circle", cx: it.cx, cy: it.cy, r: it.r + extra / 2, fill: c, stroke: "none", key: `${key}${i}` }
        : { t: "circle", cx: it.cx, cy: it.cy, r: it.r, fill: "none", stroke: c, w, key: `${key}${i}` });
    } else out.push({ t: "path", d: it.d, fill: "none", stroke: c, w, key: `${key}${i}` });
  });
  if (outline) one("#ffffff", 1.8, "o");
  one(color, 0, "c");
  return out;
}

// HTML string, for Leaflet divIcons
export function iconSvgString(kind, { size = 16, color = "#2ecc71", outline = true } = {}) {
  const s = SHAPES[kind];
  const body = drawn(kind, color, outline).map(e => e.t === "circle"
    ? `<circle cx="${e.cx}" cy="${e.cy}" r="${e.r}" fill="${e.fill}"${e.stroke !== "none" ? ` stroke="${e.stroke}" stroke-width="${e.w}"` : ""}/>`
    : `<path d="${e.d}" fill="none" stroke="${e.stroke}" stroke-width="${e.w}" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
  return `<svg width="${iconWidth(kind, size)}" height="${size}" viewBox="${s.viewBox}" xmlns="http://www.w3.org/2000/svg" style="display:block;overflow:visible">${body}</svg>`;
}

// React version, for the legend and the report
export function Icon({ kind, size = 12, color = "currentColor", outline = false, style }) {
  const s = SHAPES[kind];
  return (
    <svg width={iconWidth(kind, size)} height={size} viewBox={s.viewBox} aria-hidden="true" style={{ display: "inline", verticalAlign: "middle", overflow: "visible", ...style }}>
      {drawn(kind, color, outline).map(e => e.t === "circle"
        ? <circle key={e.key} cx={e.cx} cy={e.cy} r={e.r} fill={e.fill} {...(e.stroke !== "none" ? { stroke: e.stroke, strokeWidth: e.w } : {})} />
        : <path key={e.key} d={e.d} fill="none" stroke={e.stroke} strokeWidth={e.w} strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
  );
}

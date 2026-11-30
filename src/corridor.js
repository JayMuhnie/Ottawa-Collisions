// Corridor geometry: one or more polylines (the street centrelines the user drew) with a width in metres.
// A record is "in" a corridor when it is within half the width of the line. The ends are flat (cut off
// square where the line stops) and the bends are rounded, so a corridor reaches exactly as far as the line
// the user drew. Widths are ground metres, measured in a local flat frame around the line (the error over a
// few kilometres is far under a metre).

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

export const MIN_WIDTH_M = 10, MAX_WIDTH_M = 500, DEFAULT_WIDTH_M = 50;
export const MAX_CORRIDORS = 20, MAX_VERTICES = 200;

export const clampWidth = (w) => {
  const n = Number(w);
  if (!Number.isFinite(n)) return DEFAULT_WIDTH_M;
  return Math.min(Math.max(n, MIN_WIDTH_M), MAX_WIDTH_M);
};

// Local flat frame (metres) around a line
function frame(vertices) {
  const lat0 = vertices.reduce((s, v) => s + v[0], 0) / vertices.length;
  const lng0 = vertices[0][1];
  const ky = R * rad(1);
  const kx = ky * Math.cos(rad(lat0));
  return {
    toXY: (lat, lng) => [(lng - lng0) * kx, (lat - lat0) * ky],
    toLL: (x, y) => [lat0 + y / ky, lng0 + x / kx],
  };
}

// Is the point within halfM of the line? Flat ends, rounded bends.
export function pointInCorridor(lat, lng, vertices, halfM) {
  const n = vertices?.length || 0;
  if (n < 2) return false;
  const { toXY } = frame(vertices);
  const p = toXY(lat, lng);
  const V = vertices.map(([la, ln]) => toXY(la, ln));
  for (let i = 0; i < n - 1; i++) {
    const a = V[i], b = V[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
    const c = Math.max(0, Math.min(1, t));
    const d = Math.hypot(p[0] - (a[0] + c * dx), p[1] - (a[1] + c * dy));
    if (d > halfM) continue;
    if (i === 0 && t < 0) continue;            // flat start
    if (i === n - 2 && t > 1) continue;        // flat end
    return true;
  }
  return false;
}

export function pointInCorridors(lat, lng, corridors, halfM) {
  return (corridors || []).some(v => pointInCorridor(lat, lng, v, halfM));
}

// One lat/lng box per segment, grown by the half width, so a long diagonal corridor is fetched as several
// small boxes instead of one huge one.
export function segmentBboxes(vertices, halfM) {
  const boxes = [];
  const pad = halfM + 2;
  for (let i = 0; i < vertices.length - 1; i++) {
    const [aLa, aLn] = vertices[i], [bLa, bLn] = vertices[i + 1];
    const minLa = Math.min(aLa, bLa), maxLa = Math.max(aLa, bLa);
    const worstLat = Math.max(Math.abs(minLa), Math.abs(maxLa));
    const dLat = pad / (R * rad(1));
    const dLng = pad / (R * rad(1) * Math.cos(rad(worstLat)));
    boxes.push({
      minLat: minLa - dLat, maxLat: maxLa + dLat,
      minLng: Math.min(aLn, bLn) - dLng, maxLng: Math.max(aLn, bLn) + dLng,
    });
  }
  return boxes;
}

// Shapes to draw the band: one rectangle per segment plus a circle at each bend.
export function bandShapes(vertices, halfM) {
  const n = vertices.length;
  if (n < 2) return { rects: [], circles: [] };
  const { toXY, toLL } = frame(vertices);
  const V = vertices.map(([la, ln]) => toXY(la, ln));
  const rects = [];
  for (let i = 0; i < n - 1; i++) {
    const a = V[i], b = V[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (!len) continue;
    const nx = (-dy / len) * halfM, ny = (dx / len) * halfM;
    rects.push([
      toLL(a[0] + nx, a[1] + ny), toLL(b[0] + nx, b[1] + ny),
      toLL(b[0] - nx, b[1] - ny), toLL(a[0] - nx, a[1] - ny),
    ]);
  }
  const circles = vertices.slice(1, -1).map(([la, ln]) => [la, ln]);
  return { rects, circles };
}

// Length of a line in metres (for display)
export function corridorLengthM(vertices) {
  if (!vertices || vertices.length < 2) return 0;
  const { toXY } = frame(vertices);
  const V = vertices.map(([la, ln]) => toXY(la, ln));
  let sum = 0;
  for (let i = 0; i < V.length - 1; i++) sum += Math.hypot(V[i + 1][0] - V[i][0], V[i + 1][1] - V[i][1]);
  return sum;
}

// Drop points that sit on top of the previous point (a slow double-click leaves one). Without this the
// stray point would count as a bend and round off the end of the line.
export function cleanLine(vertices, minM = 2) {
  const out = [];
  for (const v of vertices || []) {
    const last = out[out.length - 1];
    if (last) {
      const dy = (v[0] - last[0]) * R * rad(1);
      const dx = (v[1] - last[1]) * R * rad(1) * Math.cos(rad((v[0] + last[0]) / 2));
      if (Math.hypot(dx, dy) < minM) continue;
    }
    out.push(v);
  }
  return out;
}

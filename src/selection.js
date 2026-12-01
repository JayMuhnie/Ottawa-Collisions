// The selection pipeline, kept free of React so it can be tested directly.
import {
  fetchCollisionsNear, fetchCollisionsInBbox, fetchCollisionsByGeoIds,
  pointInPolygon, polygonBbox, mergeFeatures, buildOutOfAreaIds,
  applyFilters, featureKey, featureKeysInLocations, distanceM,
} from "./utils.js";
import { pointInCorridors, segmentBboxes, clampWidth } from "./corridor.js";

// Given the records spatially inside the area, also fetch every other record citywide that shares a
// Geo_ID with one of them. Those extras are flagged out-of-area (returned as an array of featureKeys).
export async function expandWithSameLocations(spatialFeatures) {
  const geoIds = [...new Set(
    spatialFeatures
      .map(f => f.properties?.Geo_ID)
      .filter(id => id != null && String(id).trim() !== "")
      .map(id => String(id).trim())
  )];
  if (geoIds.length === 0) return { features: spatialFeatures, outOfAreaIds: [] };
  const extra = await fetchCollisionsByGeoIds(geoIds);
  return {
    features: mergeFeatures(spatialFeatures, extra),
    outOfAreaIds: buildOutOfAreaIds(spatialFeatures, extra),
  };
}

export async function selectInRadius(lat, lng, km) {
  return expandWithSameLocations(await fetchCollisionsNear(lat, lng, km));
}

export async function selectInPolygon(poly) {
  const { minLat, maxLat, minLng, maxLng } = polygonBbox(poly);
  const bbox = await fetchCollisionsInBbox(minLng, minLat, maxLng, maxLat);
  const spatial = bbox.filter(f => {
    const c = f.geometry?.coordinates;
    return c && pointInPolygon([c[1], c[0]], poly);
  });
  return expandWithSameLocations(spatial);
}

// Corridors: one or more drawn lines, each `widthM` wide in total. The records are the union over all lines
// (a record near two lines is counted once). With wholeIntersections on (the default), every other record that
// shares a location ID with a selected one is pulled in too and flagged out-of-area, as for circles and polygons.
export async function selectInCorridors(corridors, widthM, { wholeIntersections = true } = {}) {
  const half = clampWidth(widthM) / 2;
  const lines = (corridors || []).filter(v => v && v.length >= 2);
  const boxes = lines.flatMap(v => segmentBboxes(v, half));
  const byKey = new Map();
  const BATCH = 6;
  for (let i = 0; i < boxes.length; i += BATCH) {
    const results = await Promise.all(boxes.slice(i, i + BATCH)
      .map(b => fetchCollisionsInBbox(b.minLng, b.minLat, b.maxLng, b.maxLat)));
    results.flat().forEach(f => byKey.set(featureKey(f), f));
  }
  const spatial = [...byKey.values()].filter(f => {
    const c = f.geometry?.coordinates;
    return c && pointInCorridors(c[1], c[0], lines, half);
  });
  return wholeIntersections ? expandWithSameLocations(spatial) : { features: spatial, outOfAreaIds: [] };
}

// What the user sees / counts / exports: filters first, then excluded locations removed.
// `excludedKeys` is a Set of canonical location keys (see ownLocationKey).
export function visibleCollisions(collisions, filters, excludedKeys) {
  const filtered = applyFilters(collisions, filters);
  if (!excludedKeys || excludedKeys.size === 0) return filtered;
  const drop = featureKeysInLocations(collisions, excludedKeys);
  return filtered.filter(f => !drop.has(featureKey(f)));
}

// The records behind the "Filter Locations" list: what the map filters leave, plus every record of a location
// the user has excluded, so an excluded location stays in the list (dimmed) and can be put back.
export function locationListFeatures(collisions, filters, excludedKeys) {
  const filtered = applyFilters(collisions, filters);
  if (!excludedKeys || excludedKeys.size === 0) return filtered;
  const keep = new Set(filtered.map(featureKey));
  featureKeysInLocations(collisions, excludedKeys).forEach(k => keep.add(k));
  return collisions.filter(f => keep.has(featureKey(f)));
}

// Ignore results from a request that has been superseded by a newer one.
export function makeLatestGuard() {
  let n = 0;
  return () => { const mine = ++n; return () => mine === n; };
}

// Is this record inside the boundary currently drawn on the map?
// boundary: {type:"radius", lat, lng, radiusKm} | {type:"polygon", vertices:[[lat,lng],...]} |
//           {type:"corridor", corridors:[[[lat,lng],...],...], widthM} | null
export function insideBoundary(feature, boundary) {
  const c = feature?.geometry?.coordinates;
  if (!c || !boundary) return false;
  if (boundary.type === "radius") return distanceM(boundary.lat, boundary.lng, c[1], c[0]) <= boundary.radiusKm * 1000;
  if (boundary.type === "polygon") return pointInPolygon([c[1], c[0]], boundary.vertices);
  if (boundary.type === "corridor") return pointInCorridors(c[1], c[0], boundary.corridors, clampWidth(boundary.widthM) / 2);
  return false;
}

// How the app words these records, everywhere it mentions them (map legend, map popup, status strip)
export const OUT_OF_AREA_LEGEND = "Outside area, same location ID";
export const OUT_OF_AREA_POPUP = "Outside selected area, same location ID";
export const OUT_OF_AREA_HINT = "These collisions are outside the area you selected, but share a location ID with a collision inside it, so the whole location is counted.";
export const outOfAreaStrip = (n) => `+${n} outside area, same location ID`;

// Keys of records shown OUTSIDE the drawn boundary (they are only here because they share a location ID
// with a record inside). Decided from the boundary on screen, so the yellow dashed marker can never
// disagree with the circle/polygon the user is looking at.
export function outOfAreaKeys(collisions, boundary) {
  const out = new Set();
  if (!boundary) return out;
  collisions.forEach(f => { if (!insideBoundary(f, boundary)) out.add(featureKey(f)); });
  return out;
}

// The box around a circle of radiusKm at (lat, lng), as [[south, west], [north, east]]. Worked out from the numbers
// alone so it needs no map and no layer (a circle that is not on the map cannot say what its bounds are).
export function circleBounds(lat, lng, radiusKm) {
  const R = 6371000;                                              // metres, the sphere Leaflet's circles use
  const dLat = (radiusKm * 1000 / R) * (180 / Math.PI);
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  return [[lat - dLat, lng - dLng], [lat + dLat, lng + dLng]];
}

// The live map's heat layer. It draws with the same code as the report map (heat.js drawHeat), so the two look alike:
// blobs sized by distance on the ground, added up as decimals, and the busiest spot always the top colour at any zoom.
// (It replaces the leaflet-heat add-on, which dimmed everything as you zoomed out and was loaded from a CDN.)
import L from "leaflet";
import { drawHeat, heatRadiiPx } from "./heat.js";

const PAD = 0.25;        // draw this much extra beyond each edge, so panning shows heat right away

export function createHeatLayer(getPoints) {
  // getPoints() -> [{ lat, lng, w }]
  const Layer = L.Layer.extend({
    onAdd(map) {
      this._map = map;
      const c = (this._canvas = L.DomUtil.create("canvas", "leaflet-heat-canvas leaflet-zoom-animated"));
      c.style.pointerEvents = "none";
      map.getPanes().overlayPane.appendChild(c);
      map.on("moveend zoomend resize", this._redraw, this);
      map.on("zoomanim", this._zoomAnim, this);
      this._redraw();
    },
    onRemove(map) {
      map.off("moveend zoomend resize", this._redraw, this);
      map.off("zoomanim", this._zoomAnim, this);
      if (this._canvas && this._canvas.parentNode) this._canvas.parentNode.removeChild(this._canvas);
      this._canvas = null;
    },
    setPoints() { this._redraw(); },
    _redraw() {
      const map = this._map, c = this._canvas;
      if (!map || !c) return;
      const size = map.getSize();
      const padX = Math.round(size.x * PAD), padY = Math.round(size.y * PAD);
      const W = size.x + padX * 2, H = size.y + padY * 2;
      const dpr = 1;                                       // the heat is smooth, so it needs no extra resolution
      c.width = W * dpr; c.height = H * dpr;
      c.style.width = W + "px"; c.style.height = H + "px";
      const topLeft = map.containerPointToLayerPoint([-padX, -padY]);
      L.DomUtil.setPosition(c, topLeft);
      L.DomUtil.setTransform(c, topLeft, 1);
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, c.width, c.height);
      const pts = getPoints();
      if (!pts.length) return;
      const center = map.getCenter();
      const mpp = (40075016.686 * Math.cos((center.lat * Math.PI) / 180)) / (256 * Math.pow(2, map.getZoom()));
      const { radius, blur } = heatRadiiPx(mpp);
      const points = pts.map(p => {
        const cp = map.latLngToContainerPoint([p.lat, p.lng]);
        return { x: cp.x + padX, y: cp.y + padY, w: p.w };
      }).filter(p => p.x > -80 && p.y > -80 && p.x < W + 80 && p.y < H + 80);
      drawHeat(ctx, { createCanvas: (w, h) => { const e = document.createElement("canvas"); e.width = w; e.height = h; return e; } },
        { points, W, H, dpr, radius, blur });
    },
    _zoomAnim(e) {
      const map = this._map, c = this._canvas;
      if (!map || !c || !map._latLngToNewLayerPoint) return;
      const size = map.getSize();
      const padX = Math.round(size.x * PAD), padY = Math.round(size.y * PAD);
      const scale = map.getZoomScale(e.zoom);
      const nw = map.containerPointToLatLng([-padX, -padY]);
      const offset = map._latLngToNewLayerPoint(nw, e.zoom, e.center);
      L.DomUtil.setTransform(c, offset, scale);
    },
  });
  return new Layer();
}

import { useEffect, useRef } from "react";
import L from "leaflet";
import { bandShapes } from "./corridor";
import { cartoLeafletUrls, cleanKey, CARTO_MAX_ZOOM, CARTO_NATIVE_ZOOM } from "./basemap";
import { OTTAWA_CENTER, SEVERITY_COLORS, collisionSeverity, maxInjuryRaw, collisionTypeLabel, getLatLng, involvementLabel, environmentCondition, featureKey } from "./utils";

export default function CollisionMap({
  collisions, onMapClick, searchMarker, radiusKm,
  showHeatmap, highlightGeoId,
  drawMode, onPolygonComplete, polygon, onPolygonChange, fitRequest,
  outOfAreaIds, highlightIds, theme = "dark",
  drawKind = "polygon", corridors, corridorWidthM = 50, onCorridorComplete, onCorridorsChange,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const heatLayerRef = useRef(null);
  const searchLayerRef = useRef(null);
  const highlightLayerRef = useRef(null);
  const drawLayerRef = useRef(null);
  const sketchLayerRef = useRef(null);
  const corridorLayerRef = useRef(null);

  const drawModeRef = useRef(drawMode);
  const verticesRef = useRef([]);
  const guideLineRef = useRef(null);
  const clickTimerRef = useRef(null);
  const markerClickedRef = useRef(false);  // true briefly after any marker click

  const onPolygonCompleteRef = useRef(onPolygonComplete);
  const onPolygonChangeRef = useRef(onPolygonChange);
  const onMapClickRef = useRef(onMapClick);

  useEffect(() => { drawModeRef.current = drawMode; }, [drawMode]);
  useEffect(() => { onPolygonCompleteRef.current = onPolygonComplete; }, [onPolygonComplete]);
  useEffect(() => { onPolygonChangeRef.current = onPolygonChange; }, [onPolygonChange]);
  useEffect(() => { onMapClickRef.current = onMapClick; }, [onMapClick]);
  const drawKindRef = useRef(drawKind);
  const corridorWidthRef = useRef(corridorWidthM);
  const onCorridorCompleteRef = useRef(onCorridorComplete);
  const onCorridorsChangeRef = useRef(onCorridorsChange);
  useEffect(() => { drawKindRef.current = drawKind; }, [drawKind]);
  useEffect(() => { corridorWidthRef.current = corridorWidthM; }, [corridorWidthM]);
  useEffect(() => { onCorridorCompleteRef.current = onCorridorComplete; }, [onCorridorComplete]);
  useEffect(() => { onCorridorsChangeRef.current = onCorridorsChange; }, [onCorridorsChange]);

  // ── Init map once ─────────────────────────────────────────────────
  useEffect(() => {
    if (mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [OTTAWA_CENTER.lat, OTTAWA_CENTER.lng],
      zoom: 13,
      doubleClickZoom: false,
    });
    layerGroupRef.current = L.layerGroup().addTo(map);
    searchLayerRef.current = L.layerGroup().addTo(map);
    highlightLayerRef.current = L.layerGroup().addTo(map);
    drawLayerRef.current = L.layerGroup().addTo(map);
    sketchLayerRef.current = L.layerGroup().addTo(map);
    corridorLayerRef.current = L.layerGroup().addTo(map);
    // The corridor band is filled in its own pane so overlapping parts (bends, crossing lines) don't darken
    const bandPane = map.createPane("corridorBand");
    bandPane.style.zIndex = 380;
    bandPane.style.opacity = 0.22;
    bandPane.style.pointerEvents = "none";

    map.on("click", (e) => {
      // If a marker popup just fired, ignore this map click entirely
      if (markerClickedRef.current) { markerClickedRef.current = false; return; }
      // In draw mode, single click adds a polygon vertex
      if (drawModeRef.current) {
        if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
        const { lat, lng } = e.latlng;
        clickTimerRef.current = setTimeout(() => {
          clickTimerRef.current = null;
          verticesRef.current = [...verticesRef.current, [lat, lng]];
          refreshSketch(map, sketchLayerRef.current, verticesRef.current, guideLineRef, drawKindRef.current, corridorWidthRef.current);
        }, 220);
      }
      // Non-draw mode: single click does nothing — boundary moves on double-click only
    });

    map.on("dblclick", (e) => {
      L.DomEvent.stopPropagation(e);
      if (drawModeRef.current) {
        // Draw mode: double-click closes the polygon
        if (clickTimerRef.current) { clearTimeout(clickTimerRef.current); clickTimerRef.current = null; }
        if (drawKindRef.current === "corridor") {
          // The double-click itself is the last point of the line
          // If the first click of the double-click was already saved as a point, replace it instead of adding a twin
          const pts = [...verticesRef.current];
          const last = pts[pts.length - 1];
          if (last && map.latLngToContainerPoint(last).distanceTo(e.containerPoint) < 10) pts.pop();
          const completed = [...pts, [e.latlng.lat, e.latlng.lng]];
          if (completed.length < 2) return;
          sketchLayerRef.current.clearLayers();
          guideLineRef.current = null;
          verticesRef.current = [];
          onCorridorCompleteRef.current?.(completed);
          return;
        }
        const verts = verticesRef.current;
        if (verts.length < 3) return;
        sketchLayerRef.current.clearLayers();
        guideLineRef.current = null;
        const completed = [...verts];
        verticesRef.current = [];
        onPolygonCompleteRef.current(completed);
      } else {
        // Normal mode: double-click moves the boundary center
        if (markerClickedRef.current) { markerClickedRef.current = false; return; }
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    map.on("mousemove", (e) => {
      if (!drawModeRef.current || verticesRef.current.length === 0) return;
      const sketch = sketchLayerRef.current;
      if (guideLineRef.current) sketch.removeLayer(guideLineRef.current);
      const last = verticesRef.current[verticesRef.current.length - 1];
      guideLineRef.current = L.polyline(
        [last, [e.latlng.lat, e.latlng.lng]],
        { color: "#f1c40f", weight: 1.5, opacity: 0.45, dashArray: "4 5" }
      );
      sketch.addLayer(guideLineRef.current);
    });

    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []); // eslint-disable-line

  // ── Basemap (follows the colour theme) ─────────────────────────────
  // CARTO Positron / Dark Matter when VITE_CARTO_KEY is set at build time: muted so the collision dots stand out,
  // and sharp at every zoom. If CARTO never loads (bad key, quota used up, blocked), or there is no key, Esri's
  // gray canvas is used (keyless, but its tiles stop at zoom 16 so it goes soft when zoomed in), plus its street-name
  // labels dimmed so they don't compete with the dots. If Esri never loads either, OpenStreetMap
  // (restyled dark in the dark theme).
  const basemapRef = useRef([]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    basemapRef.current.forEach(l => map.removeLayer(l));
    basemapRef.current = [];
    const dark = theme !== "light";
    const add = (layer) => { layer.addTo(map); layer.bringToBack?.(); basemapRef.current.push(layer); return layer; };
    const addOsmFallback = () => add(L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors", maxZoom: 19, className: dark ? "osm-dark-tiles" : "",
    }));
    const addEsri = () => {
    const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
    const kind = dark ? "World_Dark_Gray" : "World_Light_Gray";
    const attribution = "Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors, and the GIS user community";
    const esriBase = add(L.tileLayer(`${ESRI}/${kind}_Base/MapServer/tile/{z}/{y}/{x}`,
      { attribution, maxZoom: 19, maxNativeZoom: 16 }));
    const esriLabels = add(L.tileLayer(`${ESRI}/${kind}_Reference/MapServer/tile/{z}/{y}/{x}`,
      { maxZoom: 19, maxNativeZoom: 16, opacity: dark ? 0.5 : 0.65 }));
    let loaded = 0, failed = 0, switched = false;
    esriBase.on("tileload", () => { loaded++; });
    esriBase.on("tileerror", () => {
      failed++;
      if (!switched && loaded === 0 && failed >= 4) {   // nothing has ever loaded: use the fallback
        switched = true;
        map.removeLayer(esriBase);
        map.removeLayer(esriLabels);
        basemapRef.current = [];
        addOsmFallback();
      }
    });
    };
    const cartoKey = cleanKey(import.meta.env.VITE_CARTO_KEY);
    if (!cartoKey) { addEsri(); return; }
    // Try each CARTO address in turn; if none of them loads a single tile, use Esri.
    const urls = cartoLeafletUrls(cartoKey, dark);
    const tryCarto = (i) => {
      const layer = add(L.tileLayer(urls[i],
        { attribution: "© OpenStreetMap contributors © CARTO", maxZoom: CARTO_MAX_ZOOM, maxNativeZoom: CARTO_NATIVE_ZOOM }));
      let ok = 0, bad = 0, moved = false;
      layer.on("tileload", () => { ok++; });
      layer.on("tileerror", () => {
        bad++;
        if (moved || ok > 0 || bad < 4) return;          // nothing has ever loaded from this address
        moved = true;
        map.removeLayer(layer);
        basemapRef.current = basemapRef.current.filter(l => l !== layer);
        if (i + 1 < urls.length) tryCarto(i + 1);
        else { console.warn("Basemap: CARTO tiles did not load (check VITE_CARTO_KEY and its website restrictions); using Esri."); addEsri(); }
      });
    };
    tryCarto(0);
  }, [theme]);

  // ── Cursor + reset sketch when draw mode changes ──────────────────
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.style.cursor = drawMode ? "crosshair" : "";
    if (!drawMode) {
      if (clickTimerRef.current) { clearTimeout(clickTimerRef.current); clickTimerRef.current = null; }
      verticesRef.current = [];
      sketchLayerRef.current?.clearLayers();
      guideLineRef.current = null;
    }
  }, [drawMode]);

  // ── Committed polygon: editable handles ──────────────────────────
  useEffect(() => {
    if (!drawLayerRef.current || !mapRef.current) return;
    drawLayerRef.current.clearLayers();
    if (!polygon || polygon.length < 3) return;

    const map = mapRef.current;
    const layer = drawLayerRef.current;

    // Working copy of vertices (mutable during drag)
    let verts = polygon.map(v => [...v]);

    // ── Redraw the whole edit UI from verts ──────────────────────
    function redrawEdit() {
      layer.clearLayers();

      // Filled polygon outline
      const poly = L.polygon(verts, {
        color: "#f1c40f", fillColor: "#f1c40f",
        fillOpacity: 0.07, weight: 2, dashArray: "6 4",
        interactive: false,
      });
      layer.addLayer(poly);

      // ── Midpoint handles (click to insert vertex) ──────────────
      verts.forEach((v, i) => {
        const next = verts[(i + 1) % verts.length];
        const midLat = (v[0] + next[0]) / 2;
        const midLng = (v[1] + next[1]) / 2;

        const mid = L.circleMarker([midLat, midLng], {
          radius: 5,
          fillColor: "#0d0d1a",
          color: "#f1c40f",
          weight: 1.5,
          fillOpacity: 0.9,
          opacity: 0.6,
          className: "edit-midpoint",
        });
        mid.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          // Insert new vertex after index i
          verts.splice(i + 1, 0, [midLat, midLng]);
          redrawEdit();
          onPolygonChangeRef.current([...verts]);
        });
        mid.on("mouseover", () => mid.setStyle({ opacity: 1, fillOpacity: 1 }));
        mid.on("mouseout", () => mid.setStyle({ opacity: 0.6, fillOpacity: 0.9 }));
        mid.bindTooltip("Click to add point", { direction: "top", className: "draw-tip" });
        layer.addLayer(mid);
      });

      // ── Vertex handles (drag to move, right-click to delete) ────
      verts.forEach((v, i) => {
        const handle = L.marker([v[0], v[1]], {
          draggable: true,
          icon: L.divIcon({
            html: `<div style="
              width:12px;height:12px;
              background:#f1c40f;
              border:2px solid #fff;
              border-radius:50%;
              box-shadow:0 1px 4px rgba(0,0,0,0.5);
              cursor:grab;
            "></div>`,
            iconSize: [12, 12],
            iconAnchor: [6, 6],
            className: "",
          }),
          zIndexOffset: 500,
        });

        handle.on("drag", (e) => {
          verts[i] = [e.latlng.lat, e.latlng.lng];
          // Update polygon outline live without full redraw (cheaper)
          poly.setLatLngs(verts);
        });

        handle.on("dragend", () => {
          // Full redraw to reposition midpoints
          redrawEdit();
          onPolygonChangeRef.current([...verts]);
        });

        // Right-click or Ctrl+click to delete vertex (minimum 3)
        handle.on("contextmenu", (e) => {
          L.DomEvent.stopPropagation(e);
          if (verts.length <= 3) return;
          verts.splice(i, 1);
          redrawEdit();
          onPolygonChangeRef.current([...verts]);
        });

        // Disable map drag while dragging vertex
        handle.on("mousedown", () => map.dragging.disable());
        handle.on("mouseup", () => map.dragging.enable());

        handle.bindTooltip(
          verts.length > 3 ? "Drag · right-click to remove" : "Drag to move",
          { direction: "top", className: "draw-tip" }
        );
        layer.addLayer(handle);
      });
    }

    redrawEdit();
  }, [polygon]); // eslint-disable-line

  // ── Committed corridors: band, centre line and editable handles ──
  useEffect(() => {
    const layer = corridorLayerRef.current, map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    if (!corridors || corridors.length === 0) return;
    const work = corridors.map(v => v.map(p => [...p]));
    const emit = () => onCorridorsChangeRef.current?.(work.map(v => v.map(p => [...p])));

    function redraw() {
      layer.clearLayers();
      work.forEach((verts, ci) => {
        const band = L.layerGroup().addTo(layer);
        drawBand(band, verts, corridorWidthM);
        const line = L.polyline(verts, { color: "#f1c40f", weight: 2, dashArray: "6 4", interactive: false }).addTo(layer);

        // midpoints: click to add a bend
        for (let i = 0; i < verts.length - 1; i++) {
          const mLat = (verts[i][0] + verts[i + 1][0]) / 2, mLng = (verts[i][1] + verts[i + 1][1]) / 2;
          const mid = L.circleMarker([mLat, mLng], {
            radius: 5, fillColor: "#0d0d1a", color: "#f1c40f", weight: 1.5, fillOpacity: 0.9, opacity: 0.6,
          });
          mid.on("click", (e) => { L.DomEvent.stopPropagation(e); verts.splice(i + 1, 0, [mLat, mLng]); redraw(); emit(); });
          mid.on("mouseover", () => mid.setStyle({ opacity: 1, fillOpacity: 1 }));
          mid.on("mouseout", () => mid.setStyle({ opacity: 0.6, fillOpacity: 0.9 }));
          mid.bindTooltip("Click to add a bend", { direction: "top", className: "draw-tip" });
          layer.addLayer(mid);
        }

        // vertex handles: drag to move, right-click to remove (a line keeps at least 2 points)
        verts.forEach((v, i) => {
          const handle = L.marker([v[0], v[1]], {
            draggable: true,
            icon: L.divIcon({
              html: '<div style="width:12px;height:12px;background:#f1c40f;border:2px solid #fff;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,0.5);cursor:grab"></div>',
              iconSize: [12, 12], iconAnchor: [6, 6], className: "",
            }),
            zIndexOffset: 500,
          });
          handle.on("drag", (e) => {
            verts[i] = [e.latlng.lat, e.latlng.lng];
            line.setLatLngs(verts);
            band.clearLayers();
            drawBand(band, verts, corridorWidthM);
          });
          handle.on("dragend", () => { redraw(); emit(); });
          handle.on("contextmenu", (e) => {
            L.DomEvent.stopPropagation(e);
            if (verts.length <= 2) return;
            verts.splice(i, 1); redraw(); emit();
          });
          handle.on("mousedown", () => map.dragging.disable());
          handle.on("mouseup", () => map.dragging.enable());
          handle.bindTooltip(i === 0 ? `Corridor ${ci + 1}` : (verts.length > 2 ? "Drag · right-click to remove" : "Drag to move"),
            { direction: "top", className: "draw-tip", permanent: i === 0 });
          layer.addLayer(handle);
        });
      });
    }
    redraw();
  }, [corridors, corridorWidthM]); // eslint-disable-line

  // ── Leaflet.heat ──────────────────────────────────────────────────
  useEffect(() => {
    if (window.L?.heatLayer) return;
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet.heat/0.2.0/leaflet-heat.js";
    document.head.appendChild(s);
  }, []);

  // ── Collision markers / heatmap ───────────────────────────────────
  useEffect(() => {
    if (!layerGroupRef.current || !mapRef.current) return;
    layerGroupRef.current.clearLayers();
    if (heatLayerRef.current) { mapRef.current.removeLayer(heatLayerRef.current); heatLayerRef.current = null; }

    if (showHeatmap) {
      const pts = [];
      collisions.forEach(f => {
        const pos = getLatLng(f);
        if (!pos) return;
        const sev = collisionSeverity(f.properties || {});
        pts.push([pos.lat, pos.lng, sev === "Fatal" ? 1.0 : sev === "Major Injury" ? 0.8 : (sev === "Minor/Minimal Injury" || sev === "Injury (level unknown)") ? 0.5 : 0.3]);
      });
      const buildHeat = () => {
        if (window.L?.heatLayer && pts.length > 0) {
          heatLayerRef.current = window.L.heatLayer(pts, {
            radius: 22, blur: 18, maxZoom: 17,
            gradient: { 0.2: "#023e8a", 0.4: "#0077b6", 0.6: "#f1c40f", 0.8: "#e67e22", 1.0: "#e74c3c" },
          }).addTo(mapRef.current);
        }
      };
      buildHeat();
      if (!heatLayerRef.current) setTimeout(buildHeat, 1000);
    } else {
      collisions.forEach((feature) => {
        const pos = getLatLng(feature);
        if (!pos) return;
        const p = feature.properties || {};
        const sev = collisionSeverity(p);
        const color = SEVERITY_COLORS[sev] || "#95a5a6";
        const isFatal = sev === "Fatal";
        const involvement = involvementLabel(p);
        const hasPed = involvement?.includes("Pedestrian");
        const hasCyc = involvement?.includes("Cyclist");
        const isOutOfArea = outOfAreaIds?.size > 0 &&
          outOfAreaIds.has(featureKey(feature));

        let marker;
        if (hasPed || hasCyc) {
          const sz = isFatal ? 20 : 16;
          const pedSvg = `<svg width="${sz}" height="${sz}" viewBox="0 0 11 14" fill="${color}" xmlns="http://www.w3.org/2000/svg"><circle cx="5.5" cy="1.5" r="1.5"/><path d="M3 4.5h5l-1 3H8l1 4H6.5l-.5-2-.5 2H4L5 7.5H4L3 4.5z"/><path d="M3 8l-1 3M8 8l1 3" stroke="${color}" stroke-width="0.8" fill="none" stroke-linecap="round"/></svg>`;
          const cycSvg = `<svg width="${sz}" height="${sz}" viewBox="0 0 14 11" fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" xmlns="http://www.w3.org/2000/svg"><circle cx="2.5" cy="8" r="2.5"/><circle cx="11.5" cy="8" r="2.5"/><path d="M2.5 8 L5 4 L8 5.5 L6 2.5 L9 2.5" stroke-width="1.2"/><path d="M9 2.5 L11.5 8"/><circle cx="9" cy="2" r="0.9" fill="${color}" stroke="none"/></svg>`;
          const iconHtml = hasPed && hasCyc
            ? `<div style="display:flex;gap:1px;filter:drop-shadow(0 0 2px ${color});opacity:${isOutOfArea ? 0.5 : 1}">${pedSvg}${cycSvg}</div>`
            : `<div style="filter:drop-shadow(0 0 2px ${color});opacity:${isOutOfArea ? 0.5 : 1}">${hasPed ? pedSvg : cycSvg}</div>`;
          marker = L.marker([pos.lat, pos.lng], {
            icon: L.divIcon({
              html: iconHtml,
              iconSize: [hasPed && hasCyc ? sz * 2 + 2 : sz, sz],
              iconAnchor: [hasPed && hasCyc ? sz : sz / 2, sz / 2],
              className: "",
            })
          });
        } else {
          marker = L.circleMarker([pos.lat, pos.lng], {
            radius: isFatal ? 7 : 4,
            fillColor: color,
            // thin white outline so overlapping dots stay distinguishable
            color: isOutOfArea ? "#f1c40f" : "#fff",
            weight: isOutOfArea ? 1.5 : (isFatal ? 1.8 : 1),
            opacity: isOutOfArea ? 0.7 : (isFatal ? 1 : 0.85),
            fillOpacity: isOutOfArea ? 0.3 : 0.75,
            dashArray: isOutOfArea ? "3 3" : null,
          });
        }
        const outOfAreaLine = isOutOfArea
          ? `<div style="color:#f1c40f;font-size:10px;margin-bottom:2px">&#9888; Outside selected area</div>` : "";
        const involveLine = involvement
          ? `<div style="color:#2ecc71;font-weight:700">${involvement}</div>` : "";
        marker.bindPopup(`
          <div style="font-family:'Franklin Gothic Book','Franklin Gothic Medium','ITC Franklin Gothic','Arial Narrow',Arial,sans-serif;font-size:12px;min-width:200px;line-height:1.8">
            ${outOfAreaLine}
            <div style="color:${color};font-weight:700;font-size:13px;margin-bottom:4px">${sev}</div>
            ${maxInjuryRaw(p) ? `<div>Max injury: ${String(maxInjuryRaw(p)).replace(/</g, "&lt;")}</div>` : ""}
            <div>${p.Accident_Date || "N/A"}</div>
            <div>${p.Location || "N/A"}</div>
            <div>${collisionTypeLabel(p.Initial_Impact_Type)}</div>
            ${involveLine}
            <div>${environmentCondition(p) || "N/A"}</div>
            <div>${p.Road_1_Surface_Condition || "N/A"}</div>
          </div>
        `);
        marker.on("click", () => { markerClickedRef.current = true; });
        layerGroupRef.current.addLayer(marker);
      });
    }
  }, [collisions, showHeatmap, outOfAreaIds]);

  // ── Highlight repeat location ─────────────────────────────────────
  useEffect(() => {
    if (!highlightLayerRef.current) return;
    highlightLayerRef.current.clearLayers();
    if (!highlightIds || highlightIds.size === 0 || !mapRef.current) return;
    const matching = collisions.filter(f => highlightIds.has(featureKey(f)));
    matching.forEach(f => {
      const pos = getLatLng(f);
      if (!pos) return;
      const sev = collisionSeverity(f.properties || {});
      L.circleMarker([pos.lat, pos.lng], {
        radius: 10, fillColor: SEVERITY_COLORS[sev] || "#95a5a6",
        color: "#fff", weight: 2, opacity: 1, fillOpacity: 0.95,
      }).addTo(highlightLayerRef.current);
    });
    // Frame every record of the location (they can be spread over a block), never closer than zoom 16
    const points = matching.map(getLatLng).filter(Boolean).map(p => [p.lat, p.lng]);
    if (points.length > 0) {
      mapRef.current.fitBounds(L.latLngBounds(points), { padding: [70, 70], maxZoom: 16, animate: true });
    }
  }, [highlightIds, collisions]);

  // ── Hide the selection area (circle / polygon and their handles) while the heat map is shown ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    [searchLayerRef.current, drawLayerRef.current, corridorLayerRef.current].forEach(layer => {
      if (!layer) return;
      if (showHeatmap) map.removeLayer(layer);
      else if (!map.hasLayer(layer)) map.addLayer(layer);
    });
  }, [showHeatmap]);

  // ── Search marker + radius circle ─────────────────────────────────
  useEffect(() => {
    if (!searchLayerRef.current) return;
    searchLayerRef.current.clearLayers();
    if (!searchMarker) return;
    const { lat, lng } = searchMarker;
    L.marker([lat, lng], {
      icon: L.divIcon({
        html: `<div style="width:14px;height:14px;background:#f1c40f;border:2px solid #fff;border-radius:50%;box-shadow:0 0 10px 3px rgba(241,196,15,0.5)"></div>`,
        iconSize: [14, 14], iconAnchor: [7, 7], className: "",
      })
    }).addTo(searchLayerRef.current);
    const circle = L.circle([lat, lng], {
      radius: radiusKm * 1000,
      color: "#f1c40f", fillColor: "#f1c40f",
      fillOpacity: 0.04, weight: 1.5, dashArray: "6 5",
    }).addTo(searchLayerRef.current);
    // Frame the whole selection, whatever the screen size (a fixed zoom looks tiny on a small screen)
    mapRef.current?.fitBounds(circle.getBounds(), { padding: [48, 48], maxZoom: 17, animate: true });
  }, [searchMarker, radiusKm]);

  // ── Frame a polygon loaded from a link, a settings file or the last session ──
  useEffect(() => {
    if (!fitRequest || !mapRef.current) return;
    mapRef.current.fitBounds(fitRequest.bounds, { padding: [48, 48], maxZoom: 17, animate: true });
  }, [fitRequest]);

  return (
    <>
      <style>{`
        .draw-tip { background: rgba(13,13,26,0.9) !important; border: 1px solid rgba(241,196,15,0.4) !important; color: #f1c40f !important; font-size: 11px !important; }
        .edit-midpoint { cursor: cell !important; }
      `}</style>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
    </>
  );
}

// ── Pure helper: redraw in-progress sketch ────────────────────────────
// Filled band for a corridor (rectangles along each segment, a circle at each bend), in its own pane
function drawBand(group, verts, widthM) {
  const { rects, circles } = bandShapes(verts, widthM / 2);
  const style = { pane: "corridorBand", stroke: false, fillColor: "#f1c40f", fillOpacity: 1, interactive: false };
  rects.forEach(r => L.polygon(r, style).addTo(group));
  circles.forEach(c => L.circle(c, { ...style, radius: widthM / 2 }).addTo(group));
}

function refreshSketch(map, layer, verts, guideLineRef, kind = "polygon", widthM = 50) {
  if (!layer) return;
  layer.eachLayer(l => { if (l !== guideLineRef.current) layer.removeLayer(l); });
  if (verts.length === 0) return;
  if (verts.length >= 2) {
    layer.addLayer(L.polyline(verts, { color: "#f1c40f", weight: 2, dashArray: "5 4", opacity: 0.85 }));
    if (kind === "corridor") {
      const band = L.layerGroup();
      drawBand(band, verts, widthM);
      layer.addLayer(band);
    }
  }
  verts.forEach(([lat, lng], i) => {
    const isFirst = i === 0;
    const isLast = i === verts.length - 1;
    const dot = L.circleMarker([lat, lng], {
      radius: isFirst ? 7 : 5,
      fillColor: isFirst ? "#2ecc71" : "#f1c40f",
      color: "#fff", weight: 1.5, fillOpacity: 1,
    });
    if (kind === "corridor") {
      if (isLast && verts.length >= 1) {
        dot.bindTooltip(verts.length === 1 ? "Click along the street" : "Double-click to finish", { permanent: true, direction: "top", className: "draw-tip" });
      }
    } else if (isFirst && verts.length >= 3) {
      dot.bindTooltip("Double-click to finish", { permanent: true, direction: "top", className: "draw-tip" });
    }
    layer.addLayer(dot);
  });
}

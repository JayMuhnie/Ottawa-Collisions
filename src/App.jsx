import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import CollisionMap from "./CollisionMap";
import StatsPanel from "./StatsPanel";
import FilterBar from "./FilterBar";
import ShareMenu from "./ShareMenu";
import ExportExcelButton from "./ExportExcelButton";
import CorridorPanel from "./CorridorPanel";
import { DEFAULT_WIDTH_M, MAX_CORRIDORS, clampWidth, cleanLine } from "./corridor";
import ReportPage from "./ReportPage";
import { Icon } from "./icons";
import Brand from "./Brand";
import ThemePicker from "./ThemePicker";
import { normalizeThemeId, themeById, DEFAULT_THEME, THEME_STORAGE_KEY } from "./themes";
import { DEFAULT_HEAT_BASIS, heatGradientCss } from "./heat";
import { locationCircles, sizeLegendCounts, circleRadius, LIVE_CIRCLE_PX } from "./circles";
import {
  collisionSeverity, SEVERITY_ORDER, SEVERITY_COLORS,
  fetchDataYears,
  geocodeAddress, getUniqueYears, getUniqueTypes,
  namedLocationCount, locationFeatureKeys, normalizeLocationKey, saveFileAs,
} from "./utils";
import { DEFAULT_SEVERITY_OPTIONS } from "./FilterBar";
import { encodeState, decodeState, describeState, emptyFilters } from "./shareState";
import { defaultYearFilter } from "./screening";
import { selectInRadius, selectInPolygon, selectInCorridors, visibleCollisions, locationListFeatures, makeLatestGuard, outOfAreaKeys, OUT_OF_AREA_LEGEND, OUT_OF_AREA_HINT, outOfAreaStrip } from "./selection";

// True while the window is narrower than `px` (the side panel then becomes a slide-over).
function useNarrowScreen(px) {
  const q = `(max-width: ${px - 1}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return narrow;
}

const corridorLabel = (n, widthM) => `${n} corridor${n === 1 ? "" : "s"} · ${Math.round(widthM)} m wide`;

const LAST_SESSION_KEY = "ottawa-collisions-last-session";
const accent = "var(--accent)";
const border = "var(--border)";

// Top-bar controls share one height (--ctl-h in theme.css). A segmented group is that tall too, and its buttons are --ctl-inner-h.
const segGroup = { display: "flex", alignItems: "center", gap: 2, background: "var(--surface-1)", borderRadius: 6, padding: "0 3px", height: "var(--ctl-h)", boxSizing: "border-box", border: "1px solid var(--border)" };
const segBtn = { height: "var(--ctl-inner-h)", padding: "0 10px", fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center" };
const hdrBtn = { height: "var(--ctl-h)", boxSizing: "border-box", padding: "0 12px", fontSize: 12, borderRadius: 6, cursor: "pointer", display: "inline-flex", alignItems: "center" };

// The three ways to pick a study area, in the order they appear. Labels are plain words; the hover hint says how to use each.
export const SELECTION_MODES = [
  { id: "corridor", label: "Along a street",  hint: "Click along one or more streets to draw a line; collisions near the line are selected. Double-click to finish." },
  { id: "polygon",  label: "Draw an area",    hint: "Click points on the map to outline any shape; double-click to close it." },
  { id: "radius",   label: "Around a point",  hint: "Click the map or search an address; collisions within the chosen distance are selected." },
];
export const DEFAULT_SELECTION_MODE = "corridor";

// The wide side panel: about half the window, within sensible limits
export const WIDE_PANEL = "clamp(560px, 50vw, 900px)";
const PANEL_WIDE_KEY = "ottawa-collisions-panel-wide";

const RADIUS_PRESETS = [
  { label: "250m", km: 0.25 },
  { label: "500m", km: 0.5 },
  { label: "1km", km: 1 },
];

// Selection mode: "radius", "polygon" or "corridor"
export default function App() {
  const [collisions, setCollisions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Radius mode state
  const [searchMarker, setSearchMarker] = useState(null);
  // ── Look and layout ────────────────────────────────────────────────
  const [scheme, setScheme] = useState(() => {
    try { return normalizeThemeId(localStorage.getItem(THEME_STORAGE_KEY)); } catch { return DEFAULT_THEME; }
  });
  const theme = themeById(scheme).mode;       // "dark" or "light": what the map tiles and the report preview follow
  useEffect(() => {
    document.documentElement.dataset.scheme = scheme;
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_STORAGE_KEY, scheme); } catch { /* ignore */ }
  }, [scheme, theme]);
  const narrow = useNarrowScreen(1100);
  const [panelOpen, setPanelOpen] = useState(false);   // side panel as a slide-over (narrow windows only)
  // Wider side panel, toggled by the tab on its left edge (wide windows only); remembered in the browser
  const [panelWide, setPanelWide] = useState(() => { try { return localStorage.getItem(PANEL_WIDE_KEY) === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem(PANEL_WIDE_KEY, panelWide ? "1" : "0"); } catch { /* ignore */ } }, [panelWide]);
  const wide = panelWide && !narrow;
  const [legendOpen, setLegendOpen] = useState(() => window.innerWidth >= 1100);
  const [fitRequest, setFitRequest] = useState(null);   // ask the map to frame a polygon that was loaded, not drawn
  const [radiusKm, setRadiusKm] = useState(0.25);
  const [radiusInput, setRadiusInput] = useState("250");
  const [addressInput, setAddressInput] = useState("");
  const [geocoding, setGeocoding] = useState(false);
  const [locationLabel, setLocationLabel] = useState("");

  // Polygon mode state
  // Corridor is the default: the app opens ready to draw along a street.
  const [selectionMode, setSelectionMode] = useState(DEFAULT_SELECTION_MODE); // "corridor" | "polygon" | "radius"
  const [drawMode, setDrawMode] = useState(DEFAULT_SELECTION_MODE !== "radius");   // actively drawing
  const [corridors, setCorridors] = useState([]);                 // drawn lines [[[lat,lng],...],...]
  const [corridorWidth, setCorridorWidth] = useState(DEFAULT_WIDTH_M);   // total width, metres
  const [wholeIntersections, setWholeIntersections] = useState(true);
  const [polygon, setPolygon] = useState(null);      // committed polygon [[lat,lng],...]

  // Shared UI state
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showCircles, setShowCircles] = useState(false);       // one circle per location, sized by its collisions (not with the heatmap)
  const [heatBasis, setHeatBasis] = useState(DEFAULT_HEAT_BASIS);       // frequency | severity
  const [highlightGeoId, setHighlightGeoId] = useState(null);
  const [filters, setFilters] = useState({ years: [], types: [], severity: [], involvement: [] });
  const [excludedGeoIds, setExcludedGeoIds] = useState(new Set());
  const [showReport, setShowReport] = useState(false);
  const [savedMsg, setSavedMsg] = useState(""); // "" | "saved" | "loaded" | "error"

  // Which years the layer has data for, to find "the last 5 years of data" (null until known, or if it can't be read)
  const [dataYears, setDataYears] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchDataYears().then(ys => { if (!cancelled && ys) setDataYears(ys); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const dataYearsRef = useRef(null);
  useEffect(() => { dataYearsRef.current = dataYears; }, [dataYears]);
  // A fresh selection starts on the last 5 years of data (settings, links and the last session keep their own filters)
  const applyLastYears = (features) =>
    setFilters(f => ({ ...f, years: defaultYearFilter(dataYearsRef.current, features) }));
  const defaultYears = useMemo(() => defaultYearFilter(dataYears, collisions), [dataYears, collisions]);

  const allYears = useMemo(() => getUniqueYears(collisions), [collisions]);
  // severities present in this selection; "Injury (level unknown)" only appears when some collision needs it
  const severitiesPresent = useMemo(() => new Set(collisions.map(f => collisionSeverity(f.properties || {}))), [collisions]);
  const severityOptions = useMemo(
    () => severitiesPresent.has("Injury (level unknown)") ? [...DEFAULT_SEVERITY_OPTIONS.slice(0, 3), "Injury (level unknown)", ...DEFAULT_SEVERITY_OPTIONS.slice(3)] : DEFAULT_SEVERITY_OPTIONS,
    [severitiesPresent]
  );
  const allTypes = useMemo(() => getUniqueTypes(collisions), [collisions]);
  const filteredCollisions = useMemo(
    () => visibleCollisions(collisions, filters, excludedGeoIds),
    [collisions, filters, excludedGeoIds]
  );
  const locationFeatures = useMemo(
    () => locationListFeatures(collisions, filters, excludedGeoIds),
    [collisions, filters, excludedGeoIds]
  );
  const screeningFeatures = useMemo(
    () => visibleCollisions(collisions, emptyFilters(), excludedGeoIds),
    [collisions, excludedGeoIds]
  );
  // Does a map filter narrow things beyond the last 5 years of data? (Only then does screening differ from the map.)
  const sameYears = filters.years.length === defaultYears.length && defaultYears.every(y => filters.years.includes(y));
  const filtersActive = filters.types.length + filters.severity.length + filters.involvement.length > 0
    || (filters.years.length > 0 && !sameYears);
  const boundary = useMemo(
    () => selectionMode === "radius" && searchMarker
      ? { type: "radius", lat: searchMarker.lat, lng: searchMarker.lng, radiusKm }
      : selectionMode === "polygon" && polygon
      ? { type: "polygon", vertices: polygon }
      : selectionMode === "corridor" && corridors.length > 0
      ? { type: "corridor", corridors, widthM: corridorWidth, wholeIntersections }
      : null,
    [selectionMode, searchMarker, radiusKm, polygon, corridors, corridorWidth, wholeIntersections]
  );
  // Out-of-area = shown on the map but outside the boundary that is drawn right now.
  const outOfAreaSet = useMemo(() => outOfAreaKeys(collisions, boundary), [collisions, boundary]);
  const highlightIds = useMemo(
    () => (highlightGeoId ? locationFeatureKeys(collisions, highlightGeoId) : null),
    [collisions, highlightGeoId]
  );
  const latestRef = useRef(makeLatestGuard());

  const resetState = () => {
    setFilters({ years: [], types: [], severity: [], involvement: [] });
    setHighlightGeoId(null);
    setExcludedGeoIds(new Set());
  };

  // ── Load via radius ───────────────────────────────────────────────
  const loadCollisions = useCallback(async (lat, lng, km, restore = null) => {
    const isCurrent = latestRef.current();
    setLoading(true);
    setError(null);
    if (restore) {
      // Restoring from saved settings — apply saved state instead of resetting
      setFilters(restore.filters || { years: [], types: [], severity: [], involvement: [] });
      setExcludedGeoIds(new Set((restore.excludedGeoIds || []).map(normalizeLocationKey)));
      setHighlightGeoId(null);
    } else {
      resetState();
    }
    try {
      const { features } = await selectInRadius(lat, lng, km);
      if (!isCurrent()) return;
      setCollisions(features);
      if (!restore) applyLastYears(features);
    } catch (err) {
      if (!isCurrent()) return;
      setError(`Failed to load data: ${err.message}`);
      setCollisions([]);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []); // eslint-disable-line

  // ── Load via polygon ──────────────────────────────────────────────
  const loadCollisionsInPolygon = useCallback(async (poly, restore = null) => {
    const isCurrent = latestRef.current();
    setLoading(true);
    setError(null);
    if (restore) {
      setFilters(restore.filters || { years: [], types: [], severity: [], involvement: [] });
      setExcludedGeoIds(new Set((restore.excludedGeoIds || []).map(normalizeLocationKey)));
      setHighlightGeoId(null);
    } else {
      resetState();
    }
    try {
      const { features } = await selectInPolygon(poly);
      if (!isCurrent()) return;
      setCollisions(features);
      if (!restore) applyLastYears(features);
    } catch (err) {
      if (!isCurrent()) return;
      setError(`Failed to load data: ${err.message}`);
      setCollisions([]);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []); // eslint-disable-line

  // ── Load via corridors ────────────────────────────────────────────
  const loadCollisionsInCorridors = useCallback(async (lines, widthM, whole, restore = null) => {
    const isCurrent = latestRef.current();
    setLoading(true);
    setError(null);
    if (restore) {
      setFilters(restore.filters || { years: [], types: [], severity: [], involvement: [] });
      setExcludedGeoIds(new Set((restore.excludedGeoIds || []).map(normalizeLocationKey)));
      setHighlightGeoId(null);
    } else {
      resetState();
    }
    try {
      const { features } = await selectInCorridors(lines, widthM, { wholeIntersections: whole });
      if (!isCurrent()) return;
      setCollisions(features);
      if (!restore) applyLastYears(features);
    } catch (err) {
      if (!isCurrent()) return;
      setError(`Failed to load data: ${err.message}`);
      setCollisions([]);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []); // eslint-disable-line

  // ── Save / load settings ─────────────────────────────────────────
  const saveSettings = useCallback(async () => {
    try {
      const settings = {
        version: 1,
        savedAt: new Date().toISOString(),
        selectionMode,
        filters,
        excludedGeoIds: [...excludedGeoIds],
        ...(selectionMode === "radius" && searchMarker
          ? { boundary: { type: "radius", lat: searchMarker.lat, lng: searchMarker.lng, radiusKm } }
          : selectionMode === "polygon" && polygon
          ? { boundary: { type: "polygon", vertices: polygon } }
          : selectionMode === "corridor" && corridors.length > 0
          ? { boundary: { type: "corridor", corridors, widthM: corridorWidth, wholeIntersections } }
          : {}),
      };
      const date = new Date().toISOString().slice(0, 10);
      const result = await saveFileAs(JSON.stringify(settings, null, 2), `ottawa-collisions-settings-${date}.json`,
        { mime: "application/json", ext: ".json", description: "Collision settings" });
      if (result === "cancelled") return;   // user closed the Save dialog
      setSavedMsg("saved");
      setTimeout(() => setSavedMsg(""), 2000);
    } catch { setSavedMsg("error"); setTimeout(() => setSavedMsg(""), 2000); }
  }, [selectionMode, filters, excludedGeoIds, searchMarker, radiusKm, polygon, corridors, corridorWidth, wholeIntersections]);

  // Apply a settings object ({ boundary, filters, excludedGeoIds }) — from a settings file, a shared link
  // or the remembered last session. Loads the data for the boundary.
  const applySettings = useCallback((s) => {
    const restore = {
      filters: s.filters || emptyFilters(),
      excludedGeoIds: s.excludedGeoIds || [],
    };
    if (s.boundary?.type === "radius") {
      const { lat, lng, radiusKm: km } = s.boundary;
      setSelectionMode("radius");
      setDrawMode(false);
      setPolygon(null);
      setCorridors([]);
      setSearchMarker({ lat, lng });
      setRadiusKm(km);
      setRadiusInput(String(Math.round(km * 1000)));
      setLocationLabel(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      loadCollisions(lat, lng, km, restore);
    } else if (s.boundary?.type === "polygon") {
      const verts = s.boundary.vertices;
      setSelectionMode("polygon");
      setDrawMode(false);
      setCorridors([]);
      setPolygon(verts);
      setSearchMarker(null);
      setFitRequest({ bounds: [[Math.min(...verts.map(v => v[0])), Math.min(...verts.map(v => v[1]))],
                               [Math.max(...verts.map(v => v[0])), Math.max(...verts.map(v => v[1]))]] });
      setLocationLabel(`Polygon · ${verts.length} vertices`);
      loadCollisionsInPolygon(verts, restore);
    } else if (s.boundary?.type === "corridor") {
      // Validate (a settings file or link is untrusted): the share-link round trip drops anything malformed
      const clean = decodeState(encodeState({ boundary: s.boundary, filters: emptyFilters(), excluded: [] }))?.boundary;
      if (!clean) throw new Error("Invalid corridor settings");
      const all = clean.corridors.flat();
      setSelectionMode("corridor");
      setDrawMode(false);
      setPolygon(null);
      setSearchMarker(null);
      setCorridors(clean.corridors);
      setCorridorWidth(clean.widthM);
      setWholeIntersections(clean.wholeIntersections);
      setFitRequest({ bounds: [[Math.min(...all.map(v => v[0])), Math.min(...all.map(v => v[1]))],
                               [Math.max(...all.map(v => v[0])), Math.max(...all.map(v => v[1]))]] });
      setLocationLabel(corridorLabel(clean.corridors.length, clean.widthM));
      loadCollisionsInCorridors(clean.corridors, clean.widthM, clean.wholeIntersections, restore);
    } else {
      // No boundary — just restore filters/exclusions to current data
      if (s.filters) setFilters(s.filters);
      if (s.excludedGeoIds) setExcludedGeoIds(new Set(s.excludedGeoIds.map(normalizeLocationKey)));
    }
  }, [loadCollisions, loadCollisionsInPolygon, loadCollisionsInCorridors]); // eslint-disable-line

  const loadSettings = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          applySettings(JSON.parse(ev.target.result));
          setSavedMsg("loaded");
          setTimeout(() => setSavedMsg(""), 2000);
        } catch { setSavedMsg("error"); setTimeout(() => setSavedMsg(""), 2000); }
      };
      reader.readAsText(file);
    };
    input.click();
  }, [applySettings]);

  // ── Shareable link + last session ─────────────────────────────────
  // The address bar always holds a link to the current selection, filters and exclusions
  // (copy it, or use the Copy Link button). The same state is remembered in this browser so the
  // next visit can offer to restore it.
  const urlStateRef = useRef(null);
  if (urlStateRef.current === null) {
    urlStateRef.current = { state: decodeState(window.location.search), last: null, applied: false };
    if (!urlStateRef.current.state) {
      try {
        const saved = JSON.parse(localStorage.getItem(LAST_SESSION_KEY) || "null");
        urlStateRef.current.last = saved?.search ? decodeState(saved.search) : null;
      } catch { /* storage unavailable: no remembered session */ }
    }
  }
  const [restoreOffer, setRestoreOffer] = useState(urlStateRef.current.last);
  const skipSyncRef = useRef(false);

  // The map view and how collisions are drawn travel with the link too (the colour theme does not).
  // The view lives in a ref: the map reports it on every pan or zoom, which should not redraw the page.
  const viewRef = useRef(null);
  const [viewRequest, setViewRequest] = useState(null);     // a view the map should open at (from a link or the last session)
  const display = showHeatmap ? { mode: "heat", basis: heatBasis } : showCircles ? { mode: "circles" } : null;
  const linkSearch = () => encodeState({ boundary, filters, excluded: [...excludedGeoIds], view: viewRef.current, display });

  const applyLinkState = useCallback((st) => {
    applySettings({ boundary: st.boundary, filters: st.filters, excludedGeoIds: st.excluded });
    const d = st.display;
    setShowHeatmap(d?.mode === "heat");
    setShowCircles(d?.mode === "circles");
    setHeatBasis(d?.basis || DEFAULT_HEAT_BASIS);
    viewRef.current = st.view || null;
    setViewRequest(st.view || null);
  }, [applySettings]);

  const syncLink = () => {
    const search = linkSearch();
    try { window.history.replaceState(null, "", window.location.pathname + search); } catch { /* ignore */ }
    if (search) {
      try { localStorage.setItem(LAST_SESSION_KEY, JSON.stringify({ search, savedAt: Date.now() })); } catch { /* ignore */ }
    }
  };
  const syncLinkRef = useRef(syncLink);
  syncLinkRef.current = syncLink;
  const handleViewChange = useCallback((v) => { viewRef.current = v; syncLinkRef.current(); }, []);

  useEffect(() => {
    const u = urlStateRef.current;
    if (!u.state || u.applied) return;
    u.applied = true;
    skipSyncRef.current = true;     // don't overwrite the link before the state has been applied
    applyLinkState(u.state);
  }, [applyLinkState]);

  useEffect(() => {
    if (skipSyncRef.current) { skipSyncRef.current = false; return; }
    syncLinkRef.current();
  }, [boundary, filters, excludedGeoIds, showHeatmap, showCircles, heatBasis]);

  const copyLink = useCallback(async () => {
    const link = window.location.origin + window.location.pathname + linkSearch();
    try {
      await navigator.clipboard.writeText(link);
      setSavedMsg("copied");
      setTimeout(() => setSavedMsg(""), 2000);
    } catch {
      window.prompt("Copy this link:", link);   // clipboard blocked: let the user copy it by hand
    }
  }, [boundary, filters, excludedGeoIds, showHeatmap, showCircles, heatBasis]);

  // ── Polygon drawn callback ────────────────────────────────────────
  const handlePolygonComplete = useCallback((verts) => {
    setPolygon(verts);
    setDrawMode(false);
    setSearchMarker(null);
    setLocationLabel(`Polygon · ${verts.length} vertices`);
    loadCollisionsInPolygon(verts);
  }, [loadCollisionsInPolygon]);

  const handlePolygonChange = useCallback((verts) => {
    setPolygon(verts);
    setLocationLabel(`Polygon · ${verts.length} vertices`);
    loadCollisionsInPolygon(verts);
  }, [loadCollisionsInPolygon]);

  // ── Corridor handlers ─────────────────────────────────────────────
  const runCorridors = useCallback((lines, widthM, whole) => {
    if (lines.length === 0) { latestRef.current(); setCollisions([]); setLocationLabel(""); return; }
    setLocationLabel(corridorLabel(lines.length, widthM));
    loadCollisionsInCorridors(lines, widthM, whole);
  }, [loadCollisionsInCorridors]);

  const handleCorridorComplete = useCallback((rawVerts) => {
    const verts = cleanLine(rawVerts);
    if (verts.length < 2) return;     // a double-click in one spot is not a line
    const next = [...corridors, verts];
    setCorridors(next);
    setDrawMode(false);
    runCorridors(next, corridorWidth, wholeIntersections);
  }, [corridors, corridorWidth, wholeIntersections, runCorridors]);

  const handleCorridorsChange = useCallback((lines) => {
    setCorridors(lines);
    runCorridors(lines, corridorWidth, wholeIntersections);
  }, [corridorWidth, wholeIntersections, runCorridors]);

  const removeCorridor = (i) => {
    const next = corridors.filter((_, k) => k !== i);
    setCorridors(next);
    runCorridors(next, corridorWidth, wholeIntersections);
  };
  const clearCorridors = () => { setCorridors([]); setDrawMode(true); runCorridors([], corridorWidth, wholeIntersections); };
  const addCorridor = () => { if (corridors.length < MAX_CORRIDORS) setDrawMode(true); };
  const applyCorridorWidth = (w) => {
    const width = clampWidth(w);
    setCorridorWidth(width);
    if (corridors.length > 0) runCorridors(corridors, width, wholeIntersections);
  };
  const applyWhole = (b) => {
    setWholeIntersections(b);
    if (corridors.length > 0) runCorridors(corridors, corridorWidth, b);
  };

  // ── Switch selection modes ────────────────────────────────────────
  const switchToRadius = () => {
    setSelectionMode("radius");
    setDrawMode(false);
    setPolygon(null);
    setCorridors([]);
    setCollisions([]);
    setLocationLabel("");
  };

  const switchToCorridor = () => {
    setSelectionMode("corridor");
    setSearchMarker(null);
    setPolygon(null);
    setCorridors([]);
    setCollisions([]);
    setLocationLabel("");
    setDrawMode(true);  // start drawing the first line immediately
  };

  const switchToPolygon = () => {
    setSelectionMode("polygon");
    setSearchMarker(null);
    setPolygon(null);
    setCorridors([]);
    setCollisions([]);
    setLocationLabel("");
    setDrawMode(true);  // start drawing immediately
  };

  const clearPolygon = () => {
    setPolygon(null);
    setCollisions([]);
    setLocationLabel("");
    setDrawMode(true);  // let them draw a new one
  };

  // Clear mid-draw or committed polygon, reset to blank draw state
  const clearDraw = () => {
    setPolygon(null);
    setCollisions([]);
    setLocationLabel("");
    setDrawMode(false);
    // Brief timeout so drawMode=false clears sketch, then re-enable
    setTimeout(() => setDrawMode(true), 50);
  };

  // ── Radius helpers ────────────────────────────────────────────────
  const applyRadius = (km) => {
    setRadiusKm(km);
    setRadiusInput(String(Math.round(km * 1000)));
    if (searchMarker) loadCollisions(searchMarker.lat, searchMarker.lng, km);
  };

  const handleRadiusCommit = () => {
    const n = parseFloat(radiusInput);
    if (isNaN(n) || n <= 0) { setRadiusInput(String(Math.round(radiusKm * 1000))); return; }
    const km = Math.min(Math.max(n / 1000, 0.05), 20);
    setRadiusKm(km);
    if (searchMarker) loadCollisions(searchMarker.lat, searchMarker.lng, km);
  };

  const handleMapClick = useCallback((lat, lng) => {
    if (selectionMode !== "radius") return;
    setSearchMarker({ lat, lng });
    setLocationLabel(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    loadCollisions(lat, lng, radiusKm);
  }, [selectionMode, radiusKm, loadCollisions]);

  const handleSearch = useCallback(async () => {
    if (!addressInput.trim()) return;
    setGeocoding(true);
    setError(null);
    try {
      const { lat, lng, label } = await geocodeAddress(addressInput);
      setSearchMarker({ lat, lng });
      setLocationLabel(label);
      setSelectionMode("radius");
      setDrawMode(false);
      setPolygon(null);
      setCorridors([]);
      loadCollisions(lat, lng, radiusKm);
    } catch {
      setError("Address not found. Try a more specific Ottawa address or intersection.");
    } finally {
      setGeocoding(false);
    }
  }, [addressInput, radiusKm, loadCollisions]);

  const isCustomRadius = !RADIUS_PRESETS.some(p => p.km === radiusKm);
  const radiusLabel = radiusKm < 1 ? `${Math.round(radiusKm * 1000)}m` : `${radiusKm % 1 === 0 ? radiusKm : radiusKm.toFixed(2)}km`;

  if (showReport) {
    document.body.style.overflow = "auto";
    document.documentElement.style.overflow = "auto";
    document.getElementById("root").style.overflow = "auto";
    document.getElementById("root").style.height = "auto";

    return (
      <ReportPage
        theme={theme}
        scheme={scheme}
        collisions={filteredCollisions}
        locationLabel={locationLabel}
        boundary={boundary}
        onBack={() => {
          document.body.style.overflow = "";
          document.documentElement.style.overflow = "";
          document.getElementById("root").style.overflow = "";
          document.getElementById("root").style.height = "";
          setShowReport(false);
        }}
      />
    );
  }
  document.body.style.overflow = "";
  document.documentElement.style.overflow = "";
  document.getElementById("root").style.overflow = "";
  document.getElementById("root").style.height = "";

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", background: "var(--bg)" }}>

      {/* ── Header ───────────────────────────────────────────────── */}
      <header style={{
        background: "var(--bg-panel)", borderBottom: `1px solid ${border}`,
        padding: "10px 18px", display: "flex", alignItems: "center",
        gap: 10, flexShrink: 0, flexWrap: "wrap",
      }}>
        <Brand />
        <div style={{ flex: 1 }} />

        {/* Search */}
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            value={addressInput}
            onChange={e => setAddressInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSearch()}
            placeholder="Search address or intersection…"
            style={{
              background: "var(--surface-2)", border: `1px solid ${border}`,
              borderRadius: 6, color: "var(--text-strong)", padding: "0 12px",
              height: "var(--ctl-h)", boxSizing: "border-box", fontSize: 12, width: 200, outline: "none",
            }}
            onFocus={e => e.target.style.borderColor = accent}
            onBlur={e => e.target.style.borderColor = border}
          />
          <button onClick={handleSearch} disabled={geocoding || loading} style={{
            background: accent, border: "none", borderRadius: 6, color: "var(--on-accent)",
            padding: "0 16px", height: "var(--ctl-h)", boxSizing: "border-box", fontSize: 12, fontWeight: 700, cursor: "pointer",
            letterSpacing: "0.06em", opacity: geocoding ? 0.7 : 1,
          }}>{geocoding ? "…" : "SEARCH"}</button>

          <ShareMenu
            onCopyLink={copyLink} onSave={saveSettings} onLoad={loadSettings}
            canShare={!!boundary} message={savedMsg}
          />
          <ThemePicker value={scheme} onChange={setScheme} />
          {/* Signs out this browser (handled by functions/_middleware.js) */}
          <form method="POST" action="/logout" style={{ margin: 0 }}>
            <button type="submit" data-testid="logout" title="Sign out of this browser" style={{
              background: "none", border: "none", padding: "0 4px", height: "var(--ctl-h)",
              color: "var(--text-dim)", fontSize: 11, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 3,
            }}>Log out</button>
          </form>
        </div>

        {/* How to pick the study area: corridor (default), drawn area, or a circle around a point */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }} role="group" aria-label="Choose how to select the study area">
          <span style={{ fontSize: 10, letterSpacing: "0.1em", color: "var(--text-dim)", fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif" }}>SELECT AREA</span>
          <div style={segGroup}>
            {SELECTION_MODES.map(m => {
              const on = selectionMode === m.id;
              const drawing = on && drawMode && m.id !== "radius";
              const onClick = m.id === "radius" ? switchToRadius
                : m.id === "polygon" ? (on ? (drawMode ? undefined : clearPolygon) : switchToPolygon)
                : (on ? undefined : switchToCorridor);
              return (
                <button key={m.id} data-mode={m.id} aria-pressed={on} onClick={onClick} title={drawing ? `Drawing now. ${m.hint}` : m.hint} style={{
                  background: on ? (drawing ? "var(--green)" : accent) : "none",
                  border: "none", borderRadius: 4,
                  color: on ? "var(--on-accent)" : "var(--text)",
                  ...segBtn,
                  fontWeight: on ? 700 : 400,
                }}>{drawing ? `✎ ${m.label}` : m.label}</button>
              );
            })}
          </div>
        </div>

        {/* Radius controls — only in radius mode */}
        {selectionMode === "radius" && (
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ fontSize: 10, letterSpacing: "0.1em", color: "var(--text-dim)", fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif" }}>DISTANCE</span>
            <div style={segGroup}>
              {RADIUS_PRESETS.map(({ label, km }) => (
                <button key={km} onClick={() => applyRadius(km)} style={{
                  background: !isCustomRadius && radiusKm === km ? accent : "none",
                  border: "none", borderRadius: 4,
                  color: !isCustomRadius && radiusKm === km ? "var(--on-accent)" : "var(--text)",
                  ...segBtn,
                  fontWeight: !isCustomRadius && radiusKm === km ? 700 : 400,
                }}>{label}</button>
              ))}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
              <input
                value={radiusInput}
                onChange={e => setRadiusInput(e.target.value)}
                onBlur={handleRadiusCommit}
                onKeyDown={e => e.key === "Enter" && handleRadiusCommit()}
                placeholder="e.g. 750"
                title="Custom radius in metres"
                style={{
                  background: "var(--surface-2)",
                  border: `1px solid ${isCustomRadius ? accent : border}`,
                  borderRadius: 6, color: "var(--text-strong)",
                  padding: "0 8px", height: "var(--ctl-h)", boxSizing: "border-box", fontSize: 12, width: 64,
                  outline: "none", textAlign: "right",
                  fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
                }}
                onFocus={e => e.target.style.borderColor = accent}
              />
              <span style={{ fontSize: 11, color: "var(--text-dim)" }}>m</span>
            </div>
          </div>
        )}

        {/* Polygon hint + controls */}
        {selectionMode === "polygon" && drawMode && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ fontSize: 11, color: "var(--green)", fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif" }}>
              Click to add points · Double-click to finish
            </div>
            <button onClick={clearDraw} style={{
              background: "rgba(231,76,60,0.15)", border: "1px solid rgba(231,76,60,0.4)",
              ...hdrBtn, color: "var(--red)",
            }}>✕ Clear</button>
          </div>
        )}
        {selectionMode === "polygon" && !drawMode && polygon && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={clearDraw} style={{
              background: "none", border: `1px solid ${border}`,
              color: "var(--text)", ...hdrBtn,
            }}>~ Redraw</button>
            <button onClick={clearDraw} style={{
              background: "rgba(231,76,60,0.12)", border: "1px solid rgba(231,76,60,0.35)",
              ...hdrBtn, color: "var(--red)",
            }}>✕ Clear</button>
          </div>
        )}
      </header>

      {/* ── Error ────────────────────────────────────────────────── */}
      {error && (
        <div style={{
          background: "rgba(231,76,60,0.12)", borderBottom: "1px solid rgba(231,76,60,0.25)",
          padding: "8px 18px", fontSize: 12, color: "var(--red)",
          display: "flex", justifyContent: "space-between", alignItems: "center",
        }}>
          <span>⚠ {error}</span>
          <button onClick={() => setError(null)} style={{ background: "none", border: "none", color: "var(--red)", cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
      )}

      {/* ── Restore last session ─────────────────────────────────── */}
      {restoreOffer && !boundary && !loading && (
        <div style={{
          background: "color-mix(in srgb, var(--accent) 10%, transparent)", borderBottom: "1px solid color-mix(in srgb, var(--accent) 20%, transparent)",
          padding: "7px 18px", fontSize: 12, color: "var(--text)",
          display: "flex", alignItems: "center", gap: 12,
        }}>
          <span>Last time you were looking at <b>{describeState(restoreOffer)}</b>.</span>
          <button onClick={() => { applyLinkState(restoreOffer); setRestoreOffer(null); }} style={{
            background: accent, border: "none", borderRadius: 5, color: "var(--on-accent)", padding: "4px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer",
          }}>Restore</button>
          <button onClick={() => setRestoreOffer(null)} style={{
            background: "none", border: `1px solid ${border}`, borderRadius: 5, color: "var(--text)", padding: "4px 12px", fontSize: 11, cursor: "pointer",
          }}>Dismiss</button>
        </div>
      )}

      {/* ── Location bar ─────────────────────────────────────────── */}
      {locationLabel && (
        <div style={{
          background: "color-mix(in srgb, var(--accent) 8%, transparent)", borderBottom: "1px solid color-mix(in srgb, var(--accent) 15%, transparent)",
          padding: "5px 18px", fontSize: 11, color: accent, display: "flex", gap: 12,
        }}>
          <span style={{display:"flex",alignItems:"center",gap:5}}><svg width="8" height="10" viewBox="0 0 8 10" fill="currentColor"><path d="M4 0C2.3 0 1 1.3 1 3c0 2.5 3 6.5 3 6.5s3-4 3-6.5C7 1.3 5.7 0 4 0zm0 4.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3z"/></svg>{locationLabel}</span>
          <span style={{ color: "color-mix(in srgb, var(--accent) 40%, transparent)" }}>·</span>
          {selectionMode === "radius" && <span>{radiusLabel} radius ·</span>}
          <span><b>{filteredCollisions.length.toLocaleString()}</b> collisions</span>
          {excludedGeoIds.size > 0 && (
            <>
              <span style={{ color: "color-mix(in srgb, var(--accent) 40%, transparent)" }}>·</span>
              <span style={{ color: "var(--red)" }}>{excludedGeoIds.size} location{excludedGeoIds.size !== 1 ? "s" : ""} excluded</span>
            </>
          )}
          {outOfAreaSet.size > 0 && (
            <>
              <span style={{ color: "color-mix(in srgb, var(--accent) 40%, transparent)" }}>·</span>
              <span style={{ color: "var(--yellow)" }} title={OUT_OF_AREA_HINT}>
                {outOfAreaStrip(outOfAreaSet.size)}
              </span>
            </>
          )}
        </div>
      )}

      {/* ── Filter bar ───────────────────────────────────────────── */}
      {collisions.length > 0 && (
        <FilterBar
          allYears={allYears}
          defaultYears={defaultYears}
          allTypes={allTypes}
          severityOptions={severityOptions}
          filters={filters}
          onFiltersChange={setFilters}
          showHeatmap={showHeatmap}
          onHeatmapToggle={() => { setShowHeatmap(h => !h); setShowCircles(false); }}
          showCircles={showCircles}
          onCirclesToggle={() => { setShowCircles(c => !c); setShowHeatmap(false); }}
          filteredCount={filteredCollisions.length}
          totalCount={collisions.length}
        />
      )}

      {/* ── Main ─────────────────────────────────────────────────── */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", position: "relative" }}>
        <div style={{ flex: 1, minWidth: 0, position: "relative" }}>
          <CollisionMap
            collisions={filteredCollisions}
            onMapClick={handleMapClick}
            searchMarker={selectionMode === "radius" ? searchMarker : null}
            fitRequest={fitRequest}
            viewRequest={viewRequest}
            onViewChange={handleViewChange}
            theme={theme}
            radiusKm={radiusKm}
            showHeatmap={showHeatmap}
            showCircles={showCircles}
            heatBasis={heatBasis}
            highlightGeoId={highlightGeoId}
            drawMode={drawMode}
            onPolygonComplete={handlePolygonComplete}
            onPolygonChange={handlePolygonChange}
            polygon={selectionMode === "polygon" ? polygon : null}
            drawKind={selectionMode === "corridor" ? "corridor" : "polygon"}
            corridors={selectionMode === "corridor" ? corridors : null}
            corridorWidthM={corridorWidth}
            onCorridorComplete={handleCorridorComplete}
            onCorridorsChange={handleCorridorsChange}
            outOfAreaIds={outOfAreaSet}
            highlightIds={highlightIds}
          />

          {selectionMode === "corridor" && (
            <CorridorPanel
              corridors={corridors} drawing={drawMode} widthM={corridorWidth} wholeIntersections={wholeIntersections}
              onAdd={addCorridor} onCancelDraw={() => setDrawMode(false)} onRemove={removeCorridor}
              onClear={clearCorridors} onWidth={applyCorridorWidth} onWhole={applyWhole}
            />
          )}

          {/* Dot legend (collapsible) */}
          {!showHeatmap && !showCircles && !legendOpen && (
            <button onClick={() => setLegendOpen(true)} aria-label="Show legend" style={{
              position: "absolute", bottom: 24, left: 12, zIndex: 1000,
              background: "var(--bg-overlay)", border: `1px solid ${border}`, borderRadius: 16,
              color: "var(--text)", padding: "5px 12px", fontSize: 11, cursor: "pointer",
              backdropFilter: "blur(4px)", display: "flex", alignItems: "center", gap: 6,
            }}>
              {["#e74c3c", "#e67e22", "#3498db", "#8e44ad"].map(c => <span key={c} style={{ width: 7, height: 7, borderRadius: "50%", background: c }} />)}
              Legend ▴
            </button>
          )}
          {!showHeatmap && !showCircles && legendOpen && (
            <div style={{
              position: "absolute", bottom: 24, left: 12,
              background: "var(--bg-overlay)", border: `1px solid ${border}`,
              borderRadius: 8, padding: "8px 14px 10px", fontSize: 11,
              backdropFilter: "blur(4px)", zIndex: 1000,
            }}>
              <button onClick={() => setLegendOpen(false)} aria-label="Hide legend" style={{
                display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center",
                background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer",
                fontSize: 10, letterSpacing: "0.1em", padding: "0 0 6px", textTransform: "uppercase",
              }}><span>Legend</span><span aria-hidden="true">▾</span></button>
              {SEVERITY_ORDER.filter(k => DEFAULT_SEVERITY_OPTIONS.includes(k) || k === "Unknown" || severitiesPresent.has(k)).map(k => [k, SEVERITY_COLORS[k]]).map(([label, color]) => (
                <div key={label} style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 4 }}>
                  <div style={{ width: 9, height: 9, borderRadius: "50%", background: color, flexShrink: 0 }} />
                  <span style={{ color: "var(--text)" }}>{label}</span>
                </div>
              ))}
              <div style={{ borderTop: `1px solid ${border}`, marginTop: 6, paddingTop: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3 }}>
                  <Icon kind="pedestrian" size={13} color="var(--green)" style={{ marginRight: 6 }} /><span style={{ color: "var(--green)" }}>Pedestrian involved</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 4 }}>
                  <Icon kind="cyclist" size={12} color="var(--green)" style={{ marginRight: 6 }} /><span style={{ color: "var(--green)" }}>Cyclist involved</span>
                </div>
                {outOfAreaSet.size > 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 4 }}>
                    <div style={{ width: 9, height: 9, borderRadius: "50%", border: "1.5px dashed var(--yellow)", flexShrink: 0, opacity: 0.7 }} />
                    <span style={{ color: "var(--yellow)" }} title={OUT_OF_AREA_HINT}>{OUT_OF_AREA_LEGEND}</span>
                  </div>
                )}
                <div style={{ color: "var(--text-dim)", fontSize: 10 }}>
                  {selectionMode === "radius" ? "Around a point · click the map or search an address" : selectionMode === "corridor" ? "Along a street · click along the street, double-click to finish" : "Draw an area · click to outline, double-click to close"}
                </div>
              </div>
            </div>
          )}

          {/* Circles legend */}
          {showCircles && <CirclesLegend collisions={filteredCollisions} border={border} />}

          {/* Heatmap legend */}
          {showHeatmap && (
            <div style={{
              position: "absolute", bottom: 24, left: 12,
              background: "var(--bg-overlay)", border: `1px solid ${border}`,
              borderRadius: 8, padding: "10px 14px", fontSize: 11,
              backdropFilter: "blur(4px)", zIndex: 1000,
            }}>
              <div style={{ fontSize: 10, color: "var(--text-dim)", letterSpacing: "0.1em", marginBottom: 8 }}>COLLISION DENSITY</div>
              <div style={{ width: 80, height: 8, borderRadius: 4, background: heatGradientCss(), marginBottom: 3 }} />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 9, color: "var(--text-dim)" }}>
                <span>Low</span><span>High</span>
              </div>
              <div role="radiogroup" aria-label="Heatmap basis" style={{ display: "flex", marginTop: 8, border: "1px solid var(--border)", borderRadius: 5, overflow: "hidden" }}>
                {[["frequency", "By frequency", "Every collision counts the same: shows where collisions are concentrated"], ["severity", "By severity", "Serious collisions count more: fatal and major 100, minor 10, property damage only 1"]].map(([id, label, tip]) => (
                  <button key={id} role="radio" aria-checked={heatBasis === id} data-heat-basis={id} title={tip} onClick={() => setHeatBasis(id)} style={{
                    flex: 1, border: "none", padding: "3px 7px", fontSize: 10, cursor: "pointer", whiteSpace: "nowrap",
                    background: heatBasis === id ? "var(--accent)" : "transparent", color: heatBasis === id ? "var(--on-accent)" : "var(--text-dim)",
                  }}>{label}</button>
                ))}
              </div>
              <div style={{ marginTop: 6, fontSize: 9, color: "var(--text-dim)", maxWidth: 150 }}>
                {heatBasis === "severity" ? "Weighted by severity: fatal and major count 100, minor 10, property damage only 1. Red = highest score in view" : "By collision frequency: every collision counts the same. Red = most collisions in view"}
              </div>
            </div>
          )}

          {/* Empty state */}
          {!searchMarker && !polygon && !(selectionMode === "corridor" && (corridors.length > 0 || drawMode)) && !loading && (
            <div style={{
              position: "absolute", top: "50%", left: "50%",
              transform: "translate(-50%, -50%)",
              background: "var(--bg-overlay)", border: `1px solid ${border}`,
              borderRadius: 12, padding: "18px 28px", fontSize: 13,
              color: "var(--text-dim)", textAlign: "center", pointerEvents: "none", lineHeight: 2, zIndex: 1000,
            }}>
              {selectionMode === "radius"
                ? <>Click anywhere on the map<br />or search an address above</>
                : selectionMode === "corridor"
                ? <>Click along a street to draw a line<br />Double-click to finish</>
                : <>Click on the map to start drawing<br />Double-click to close the polygon</>
              }
            </div>
          )}

          {/* Wide windows: tab on the panel's edge that widens / narrows it */}
          {!narrow && (
            <button data-testid="panel-expand" onClick={() => setPanelWide(w => !w)} aria-expanded={wide}
              aria-label={wide ? "Shrink the side panel" : "Expand the side panel"} title={wide ? "Shrink panel" : "Expand panel"} style={{
                position: "absolute", right: 0, top: "50%", transform: "translateY(-50%)", zIndex: 1100,
                width: 20, height: 56, padding: 0, cursor: "pointer",
                background: "var(--bg-panel)", color: "var(--text)", fontSize: 16, lineHeight: 1,
                border: `1px solid ${border}`, borderRight: "none", borderRadius: "8px 0 0 8px",
                boxShadow: "-2px 0 8px var(--shadow)", display: "flex", alignItems: "center", justifyContent: "center",
              }}>{wide ? "›" : "‹"}</button>
          )}

          {/* Narrow windows: button that opens the statistics panel */}
          {narrow && !panelOpen && (
            <button onClick={() => setPanelOpen(true)} aria-label="Open statistics panel" style={{
              position: "absolute", top: 12, right: 12, zIndex: 1000,
              background: "var(--accent)", color: "var(--on-accent)", border: "none", borderRadius: 16,
              padding: "7px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer",
              boxShadow: "0 2px 10px var(--shadow)",
            }}>
              Stats{filteredCollisions.length > 0 ? ` · ${filteredCollisions.length.toLocaleString()}` : ""} ‹
            </button>
          )}
        </div>

        {/* Sidebar */}
        <aside aria-label="Statistics" style={{
          width: narrow ? "min(340px, 92vw)" : wide ? WIDE_PANEL : 340, background: "var(--bg-panel)",
          transition: narrow ? undefined : "width 0.2s ease",
          borderLeft: `1px solid ${border}`,
          padding: "14px 12px",
          overflow: "hidden",
          display: "flex", flexDirection: "column", flexShrink: 0,
          // Narrow windows: the panel slides over the map instead of squeezing it
          ...(narrow ? {
            position: "absolute", top: 0, right: 0, bottom: 0, zIndex: 2000,
            transform: panelOpen ? "translateX(0)" : "translateX(105%)",
            transition: "transform 0.22s ease",
            boxShadow: panelOpen ? "-8px 0 28px var(--shadow)" : "none",
            visibility: panelOpen ? "visible" : "hidden",
          } : {}),
        }}>
          {narrow && (
            <button onClick={() => setPanelOpen(false)} aria-label="Close statistics panel" style={{
              alignSelf: "flex-end", background: "none", border: "none", color: "var(--text-dim)",
              cursor: "pointer", fontSize: 12, padding: "0 2px 8px", flexShrink: 0,
            }}>Close ✕</button>
          )}
          {filteredCollisions.length > 0 && (
            <div style={{ marginBottom: 12, flexShrink: 0 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => setShowReport(true)} style={{
                  flex: 1, background: "var(--accent)",
                  border: "none", borderRadius: 7, color: "var(--on-accent)",
                  padding: "9px 14px", fontSize: 12, fontWeight: 600,
                  cursor: "pointer", letterSpacing: "0.04em",
                }}>Print Report</button>
                <ExportExcelButton features={filteredCollisions} outOfAreaKeys={outOfAreaSet} boundary={boundary} />
              </div>
              <div style={{ fontSize: 11, color: "var(--text-dim)", textAlign: "center", marginTop: 6 }}>
                {filteredCollisions.length.toLocaleString()} collisions · {namedLocationCount(filteredCollisions)} locations
              </div>
            </div>
          )}
          <StatsPanel
            wide={wide}
            collisions={filteredCollisions}
            allCollisions={collisions}
            loading={loading}
            onHighlightLocation={(k) => { setHighlightGeoId(k); if (k && narrow) setPanelOpen(false); }}
            highlightGeoId={highlightGeoId}
            excludedGeoIds={excludedGeoIds}
            onExcludedChange={setExcludedGeoIds}
            screeningFeatures={screeningFeatures}
            locationFeatures={locationFeatures}
            dataYears={dataYears}
            filtersActive={filtersActive}
          />
        </aside>
      </div>
    </div>
  );
}

// Key for the live map's circles style: what size and colour mean
function CirclesLegend({ collisions, border }) {
  const info = useMemo(() => locationCircles(collisions), [collisions]);
  const max = info.circles.length ? info.circles[0].count : 0;
  const present = [...new Set(info.circles.map(c => c.sev))];
  const sevs = SEVERITY_ORDER.filter(k => present.includes(k));
  return (
    <div data-testid="circles-legend" style={{
      position: "absolute", bottom: 24, left: 12, background: "var(--bg-overlay)", border: `1px solid ${border}`,
      borderRadius: 8, padding: "10px 14px", fontSize: 11, backdropFilter: "blur(4px)", zIndex: 1000, maxWidth: 190,
    }}>
      <div style={{ fontSize: 10, color: "var(--text-dim)", letterSpacing: "0.1em", marginBottom: 6 }}>COLLISIONS PER LOCATION</div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, marginBottom: 6 }}>
        {sizeLegendCounts(max).map(n => {
          const d = circleRadius(n, max, LIVE_CIRCLE_PX) * 2;
          return (
            <div key={n} style={{ textAlign: "center" }}>
              <div style={{ width: d, height: d, borderRadius: "50%", border: "1.5px solid var(--text-dim)", margin: "0 auto" }} />
              <div style={{ fontSize: 9, color: "var(--text-dim)" }}>{n}</div>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 9, color: "var(--text-dim)", marginBottom: 6 }}>Circle area = number of collisions at the location</div>
      {sevs.map(k => (
        <div key={k} style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3 }}>
          <div style={{ width: 9, height: 9, borderRadius: "50%", background: SEVERITY_COLORS[k], flexShrink: 0 }} />
          <span style={{ color: "var(--text)" }}>{k}</span>
        </div>
      ))}
      <div style={{ fontSize: 9, color: "var(--text-dim)", marginTop: 4 }}>Colour = most serious collision there</div>
      {info.unplaced > 0 && <div style={{ fontSize: 9, color: "var(--orange)", marginTop: 4 }}>{info.unplaced} without a location not shown</div>}
    </div>
  );
}

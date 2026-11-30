import { useEffect, useMemo, useState } from "react";
import { collisionSeverity, collisionTypeLabel, extractYear, involvementFlags, getAllLocations, namedLocationCount } from "./utils";
import { summaryTables, mostFrequentLabel, dataPeriodLabel, PED_CYC_NOTE } from "./reportTables";
import { SEV_ORDER, getTypes, buildCrossTab } from "./crossTab";
import { renderStaticMap } from "./staticMap";
import { heatBasisOf, DEFAULT_HEAT_BASIS, EPDO_FACTORS } from "./heat";
import { outOfAreaKeys as computeOutOfArea } from "./selection";

// ── Constants ───────────────────────────────────────────────────────
const SEV_COLORS  = { "Fatal": "var(--r-sev-fatal)", "Major Injury": "var(--r-sev-major)", "Minor/Minimal Injury": "var(--r-sev-minor)", "Injury (level unknown)": "var(--r-sev-unk)", "Property Damage Only": "var(--r-sev-pdo)", "Non-Reportable": "var(--r-sev-nr)", "Unknown": "var(--r-sev-other)" };

// Colours for the on-screen preview: one palette per app colour scheme (src/themes.js, theme.css), so the report
// looks like the rest of the app. Printing is always black on white (see the print rules below).
const SEV_DARK = { "--r-sev-fatal": "#e74c3c", "--r-sev-major": "#e67e22", "--r-sev-minor": "#f1c40f", "--r-sev-unk": "#d98c5f", "--r-sev-pdo": "#5dade2", "--r-sev-nr": "#8e44ad", "--r-sev-other": "#7f8c8d" };
const SEV_LIGHT = { "--r-sev-fatal": "#c0392b", "--r-sev-major": "#d35400", "--r-sev-minor": "#a67c00", "--r-sev-unk": "#b9693a", "--r-sev-pdo": "#2475b0", "--r-sev-nr": "#7d3c98", "--r-sev-other": "#6b7280" };
export const REPORT_PALETTES = {
  graphite: {
    "--r-bg": "#121417", "--r-text": "#d7dde3", "--r-strong": "#eef2f5", "--r-muted": "#aab4be", "--r-dim": "#8b95a1", "--r-soft": "#9aa4af",
    "--r-border": "#262b31", "--r-border2": "#343a42", "--r-rowline": "#1d2126", "--r-head": "#1a1d21", "--r-total": "#171a1e", "--r-zero": "#4d5661",
    "--r-stripe": "rgba(255,255,255,0.012)", "--r-tile": "rgba(255,255,255,0.03)", "--r-bar": "rgba(18,20,23,0.96)", "--r-bar-line": "rgba(255,255,255,0.07)",
    "--r-btn": "rgba(255,255,255,0.06)", "--r-btn-line": "rgba(255,255,255,0.12)", "--r-green": "#2ecc71",
    "--r-accent": "#2dd4bf", "--r-on-accent": "#04201c", ...SEV_DARK,
  },
  espresso: {
    "--r-bg": "#17120e", "--r-text": "#eadfcf", "--r-strong": "#f6eddc", "--r-muted": "#c0b39e", "--r-dim": "#a0937f", "--r-soft": "#aea18c",
    "--r-border": "#2e251c", "--r-border2": "#3d3226", "--r-rowline": "#241c15", "--r-head": "#201913", "--r-total": "#1c150f", "--r-zero": "#5b5043",
    "--r-stripe": "rgba(255,240,215,0.012)", "--r-tile": "rgba(255,240,215,0.03)", "--r-bar": "rgba(23,18,14,0.96)", "--r-bar-line": "rgba(255,240,215,0.07)",
    "--r-btn": "rgba(255,240,215,0.06)", "--r-btn-line": "rgba(255,240,215,0.14)", "--r-green": "#2ecc71",
    "--r-accent": "#ecdcb8", "--r-on-accent": "#1b140c", ...SEV_DARK,
  },
  spruce: {
    "--r-bg": "#0d1311", "--r-text": "#d9e3df", "--r-strong": "#eef5f2", "--r-muted": "#b0c0b9", "--r-dim": "#8a9b94", "--r-soft": "#98a8a1",
    "--r-border": "#1f2a26", "--r-border2": "#2c3a35", "--r-rowline": "#18221e", "--r-head": "#141c19", "--r-total": "#111915", "--r-zero": "#4a5953",
    "--r-stripe": "rgba(220,255,240,0.012)", "--r-tile": "rgba(220,255,240,0.03)", "--r-bar": "rgba(13,19,17,0.96)", "--r-bar-line": "rgba(220,255,240,0.07)",
    "--r-btn": "rgba(220,255,240,0.06)", "--r-btn-line": "rgba(220,255,240,0.13)", "--r-green": "#2ecc71",
    "--r-accent": "#9fd0b8", "--r-on-accent": "#0c1d16", ...SEV_DARK,
  },
  sand: {
    "--r-bg": "#f4efe5", "--r-text": "#25231f", "--r-strong": "#14130f", "--r-muted": "#4d4940", "--r-dim": "#6a655a", "--r-soft": "#6a655a",
    "--r-border": "#d8d0be", "--r-border2": "#bdb39d", "--r-rowline": "#e6dfd0", "--r-head": "#ece5d6", "--r-total": "#e3dbc9", "--r-zero": "#aaa28f",
    "--r-stripe": "rgba(40,30,10,0.025)", "--r-tile": "rgba(40,30,10,0.03)", "--r-bar": "rgba(244,239,229,0.96)", "--r-bar-line": "rgba(40,30,10,0.1)",
    "--r-btn": "rgba(40,30,10,0.04)", "--r-btn-line": "rgba(40,30,10,0.18)", "--r-green": "#16895a",
    "--r-accent": "#0f766e", "--r-on-accent": "#ffffff", ...SEV_LIGHT,
  },
};
// With no scheme given (older callers) the app's dark or light mode picks the default palette of that mode.
export const REPORT_THEMES = { ...REPORT_PALETTES, dark: REPORT_PALETTES.graphite, light: REPORT_PALETTES.sand };

// ── Monochromatic SVG icons ──────────────────────────────────────────
const Icon = {
  print: (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" style={{ display: "inline", verticalAlign: "middle", marginRight: 5 }}>
      <rect x="2" y="5" width="9" height="6" rx="1"/>
      <path d="M4 5V2h5v3"/>
      <path d="M4 9h5M4 11h3"/>
      <rect x="9" y="6" width="1.2" height="1.2" fill="currentColor" stroke="none"/>
    </svg>
  ),
  back: (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }}>
      <path d="M7 5H3M3 5L5 3M3 5L5 7"/>
    </svg>
  ),
};

// ── Helpers ─────────────────────────────────────────────────────────

// Shorten type labels for column headers
function shortType(t) {
  return t
    .replace(" Collision", "")
    .replace("Cyclist Collisions", "Cyclist")
    .replace("Pedestrian Collisions", "Pedestrian");
}

// ── Shared styles ────────────────────────────────────────────────────
const css = {
  th: {
    background: "var(--r-head)",
    color: "var(--r-muted)",
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    padding: "6px 5px",
    textAlign: "center",
    border: "1px solid var(--r-border)",
    // Allow wrapping ONLY at spaces/hyphens, never mid-word
    whiteSpace: "normal",
    wordBreak: "keep-all",
    overflowWrap: "normal",
    hyphens: "none",
    verticalAlign: "bottom",
    lineHeight: 1.3,
  },
  thLeft: { textAlign: "left" },
  td: {
    padding: "6px 6px",
    color: "var(--r-text)",
    border: "1px solid var(--r-rowline)",
    fontSize: 12,
    textAlign: "center",
    fontVariantNumeric: "tabular-nums",
    fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
  },
  tdLabel: {
    textAlign: "left",
    fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
    fontSize: 12,
    fontWeight: 600,
    whiteSpace: "nowrap",
  },
  tdTotal: {
    fontWeight: 700,
    background: "var(--r-head)",
  },
  zero: { color: "var(--r-zero)" },
};

// Rotated column headers (collision types): text runs bottom-to-top. Full names, never abbreviated;
// two-word names wrap onto a second line within a fixed height so the header row stays short.
const ROT_HEIGHT = 92;
const rotTh = (extra = {}) => ({
  ...css.th,
  padding: "6px 2px 10px",
  verticalAlign: "bottom",
  textAlign: "center",
  ...extra,
});
const rotText = {
  writingMode: "vertical-rl",
  transform: "rotate(180deg)",
  height: ROT_HEIGHT,
  width: "fit-content",     // shrink to the text so margin:auto really centres it in the column
  margin: "0 auto",
  whiteSpace: "normal",
  textAlign: "left",
  lineHeight: 1.15,
  letterSpacing: "0.02em",
  textTransform: "uppercase",
};

// ── Cross-tab matrix table ───────────────────────────────────────────
// globalTypes: fixed column set derived from the entire report dataset
function CrossTab({ features, globalTypes }) {
  const ct = buildCrossTab(features, globalTypes);
  const types = ct.types;
  const grandTotal = ct.grand;
  const pedTotal = ct.totals.ped, cycTotal = ct.totals.cyc;
  const colTotals = ct.totals.counts;

  const cellBg = (val, rowTotal) => {
    if (!val || !rowTotal) return "transparent";
    const pct = val / rowTotal;
    if (pct > 0.5) return "rgba(61,125,232,0.18)";
    if (pct > 0.25) return "rgba(0,120,200,0.09)";
    return "transparent";
  };


  return (
    <div>
      <table className="xtab" style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, tableLayout: "fixed" }}>
        <colgroup>
          <col style={{ width: "21%" }} />
          {types.map(t => <col key={t} />)}
          <col style={{ width: "5%" }} /><col style={{ width: "5%" }} />
          <col style={{ width: "7.5%" }} /><col style={{ width: "6.5%" }} />
        </colgroup>
        <thead>
          <tr>
            <th style={{ ...css.th, ...css.thLeft, whiteSpace: "nowrap" }}>Severity</th>
            {types.map(t => (
              <th key={t} className="rot" style={rotTh()}><div style={rotText}>{shortType(t)}</div></th>
            ))}
            <th className="rot" style={rotTh({ borderLeft: "2px solid var(--r-border2)", color: "var(--r-green)" })}><div style={rotText}>Pedestrian</div></th>
            <th className="rot" style={rotTh({ color: "var(--r-green)" })}><div style={rotText}>Cyclist</div></th>
            <th style={{ ...css.th, borderLeft: "2px solid var(--r-border2)", background: "var(--r-total)", whiteSpace: "nowrap" }}>Total</th>
            <th style={{ ...css.th, background: "var(--r-total)", fontStyle: "italic", color: "var(--r-dim)", whiteSpace: "nowrap" }}>%</th>
          </tr>
        </thead>
        <tbody>
          {ct.rows.map((r, si) => {
            const sev = r.sev;
            const rowTotal = r.total;
            const rowPct = grandTotal ? Math.round(rowTotal / grandTotal * 100) : 0;
            return (
              <tr key={sev} style={{ background: si % 2 === 0 ? "transparent" : "var(--r-stripe)" }}>
                <td style={{ ...css.td, ...css.tdLabel, color: SEV_COLORS[sev] || "var(--r-text)" }}>{sev}</td>
                {types.map(t => {
                  const val = r.counts[t] || 0;
                  return (
                    <td key={t} style={{ ...css.td, background: cellBg(val, rowTotal), color: val ? "var(--r-strong)" : css.zero.color }}>
                      {val || "—"}
                    </td>
                  );
                })}
                <td style={{ ...css.td, borderLeft: "2px solid var(--r-border2)", color: r.ped ? "var(--r-green)" : css.zero.color }}>
                  {r.ped || "—"}
                </td>
                <td style={{ ...css.td, color: r.cyc ? "var(--r-green)" : css.zero.color }}>
                  {r.cyc || "—"}
                </td>
                <td style={{ ...css.td, ...css.tdTotal, borderLeft: "2px solid var(--r-border2)", color: SEV_COLORS[sev] || "var(--r-strong)" }}>{rowTotal}</td>
                <td style={{ ...css.td, color: "var(--r-soft)", fontSize: 10, fontStyle: "italic" }}>{rowPct ? `${rowPct}%` : "—"}</td>
              </tr>
            );
          })}
          <tr style={{ borderTop: "2px solid var(--r-border2)" }}>
            <td style={{ ...css.td, ...css.tdLabel, ...css.tdTotal, color: "var(--r-muted)" }}>Total</td>
            {types.map(t => (
              <td key={t} style={{ ...css.td, ...css.tdTotal, color: colTotals[t] ? "var(--r-strong)" : css.zero.color }}>{colTotals[t] || "—"}</td>
            ))}
            <td style={{ ...css.td, ...css.tdTotal, borderLeft: "2px solid var(--r-border2)", color: pedTotal ? "var(--r-green)" : css.zero.color }}>{pedTotal || "—"}</td>
            <td style={{ ...css.td, ...css.tdTotal, color: cycTotal ? "var(--r-green)" : css.zero.color }}>{cycTotal || "—"}</td>
            <td style={{ ...css.td, ...css.tdTotal, borderLeft: "2px solid var(--r-border2)", color: "var(--r-strong)", fontSize: 13, fontWeight: 700 }}>{grandTotal}</td>
            <td style={{ ...css.td, ...css.tdTotal, color: "var(--r-soft)", fontSize: 10, fontStyle: "italic" }}>100%</td>
          </tr>
          <tr>
            <td style={{ ...css.td, ...css.tdLabel, color: "var(--r-dim)", fontSize: 10, fontStyle: "italic" }}>% of total</td>
            {types.map(t => {
              const pct = grandTotal ? Math.round((colTotals[t] || 0) / grandTotal * 100) : 0;
              return (
                <td key={t} style={{ ...css.td, color: pct ? "var(--r-soft)" : css.zero.color, fontSize: 10, fontStyle: "italic" }}>
                  {pct ? `${pct}%` : "—"}
                </td>
              );
            })}
            <td style={{ ...css.td, borderLeft: "2px solid var(--r-border2)", color: pedTotal ? "var(--r-soft)" : css.zero.color, fontSize: 10, fontStyle: "italic" }}>
              {pedTotal && grandTotal ? `${Math.round(pedTotal / grandTotal * 100)}%` : "—"}
            </td>
            <td style={{ ...css.td, color: cycTotal ? "var(--r-soft)" : css.zero.color, fontSize: 10, fontStyle: "italic" }}>
              {cycTotal && grandTotal ? `${Math.round(cycTotal / grandTotal * 100)}%` : "—"}
            </td>
            <td style={{ ...css.td, borderLeft: "2px solid var(--r-border2)", color: "var(--r-soft)", fontSize: 10, fontStyle: "italic" }}>—</td>
            <td style={{ ...css.td, color: css.zero.color, fontSize: 10 }}>—</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ── Location summary tables (intersections and mid-block) ────────────
// Both tables share one layout so they line up with each other.
function LocationSummaryTable({ rows, firstHeader, title }) {
  if (!rows.length) return null;
  const green = { color: "var(--r-green)" };
  return (
    <div style={{ marginBottom: 36 }} className="summary-block">
      <h2 style={{ fontSize: 13, fontWeight: 700, color: "var(--r-muted)", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 12, marginTop: 0 }}>
        {title}
      </h2>
      <div className="summary-card" style={{ border: "1px solid var(--r-border)", borderRadius: 8, overflow: "hidden", padding: "12px 14px" }}>
        <table className="sumtab" style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, tableLayout: "fixed" }}>
          <colgroup>
            <col style={{ width: "25%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "12%" }} />
            <col style={{ width: "14%" }} />
            <col style={{ width: "12%" }} />
            <col style={{ width: "24%" }} />
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2} style={{ ...css.th, ...css.thLeft }}>{firstHeader}</th>
              <th rowSpan={2} style={css.th}>Collisions</th>
              <th rowSpan={2} style={css.th}>% Causing Injury</th>
              <th colSpan={2} style={{ ...css.th, ...green }}>Collisions with</th>
              <th rowSpan={2} style={css.th}>Most Frequent Type</th>
            </tr>
            <tr>
              <th style={{ ...css.th, ...green }}>Pedestrians</th>
              <th style={{ ...css.th, ...green }}>Cyclists</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td style={{ ...css.td, textAlign: "left", fontWeight: 600, wordBreak: "break-word" }}>{r.name}</td>
                <td style={css.td}>{r.total}</td>
                <td style={css.td}>{r.injuryPct}%</td>
                <td style={css.td}>{r.ped}</td>
                <td style={css.td}>{r.cyc}</td>
                <td style={css.td}>{mostFrequentLabel(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="table-note" data-testid="ped-cyc-note" style={{ marginTop: 8, fontSize: 10, fontStyle: "italic", color: "var(--r-dim)" }}>{PED_CYC_NOTE}</div>
      </div>
    </div>
  );
}

// ── Per-location section ─────────────────────────────────────────────
function LocationDetail({ loc, index, globalTypes }) {
  const name = loc.name.replace(/\s*\([^)]*\)\s*$/, "");
  return (
    <div className="location-block" style={{ marginBottom: 36 }}>
      <div style={{
        display: "flex", alignItems: "center", gap: 12,
        borderBottom: "2px solid var(--r-border)", paddingBottom: 8, marginBottom: 14,
      }}>
        <span style={{
          fontSize: 10, fontWeight: 700, color: "var(--r-accent)",
          background: "color-mix(in srgb, var(--r-accent) 14%, transparent)", borderRadius: 4, padding: "2px 7px",
        }}>#{index + 1}</span>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--r-strong)", flex: 1 }}>{name}</h3>
      </div>
      <CrossTab features={loc.features} globalTypes={globalTypes} />
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────────────
export default function ReportPage({ collisions, locationLabel, boundary, onBack, theme = "dark", scheme }) {
  const locations = useMemo(() => getAllLocations(collisions), [collisions]);
  const tables = useMemo(() => summaryTables(locations), [locations]);
  const groupedCount = useMemo(() => locations.reduce((sum, l) => sum + l.features.length, 0), [locations]);

  // Compute a single global type list from ALL collisions — used by every table
  const globalTypes = useMemo(() => getTypes(collisions), [collisions]);

  const totalBySev  = (sev) => collisions.filter(f => collisionSeverity(f.properties || {}) === sev).length;
  const totalFatal  = totalBySev("Fatal");
  const totalMajor  = totalBySev("Major Injury");
  const totalMinor  = totalBySev("Minor/Minimal Injury");        // the City's minimal + minor, grouped for reporting
  const totalInjuryUnknown = totalBySev("Injury (level unknown)");
  const totalPed    = collisions.filter(f => involvementFlags(f.properties || {}).ped).length;
  const totalCyc    = collisions.filter(f => involvementFlags(f.properties || {}).cyc).length;
  const generated   = new Date().toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });

  // ── Optional map of the selection (drawn here, so it prints the same on any screen) ──
  const [mapOn, setMapOn] = useState(() => {
    try { return localStorage.getItem("ottawa-collisions-report-map") !== "off"; } catch { return true; }
  });
  // Heatmap (default), one circle per location sized by its collisions, or the individual collisions as dots
  const [mapStyle, setMapStyle] = useState(() => {
    try { const v = localStorage.getItem("ottawa-collisions-report-map-style"); return v === "points" || v === "circles" ? v : "heat"; } catch { return "heat"; }
  });
  useEffect(() => {
    try { localStorage.setItem("ottawa-collisions-report-map-style", mapStyle); } catch { /* ignore */ }
  }, [mapStyle]);
  // What the heat is made of: every collision the same (default), or weighted by severity
  const [heatBasis, setHeatBasis] = useState(() => {
    try { return heatBasisOf(localStorage.getItem("ottawa-collisions-report-heat-basis") || DEFAULT_HEAT_BASIS); } catch { return DEFAULT_HEAT_BASIS; }
  });
  useEffect(() => {
    try { localStorage.setItem("ottawa-collisions-report-heat-basis", heatBasis); } catch { /* ignore */ }
  }, [heatBasis]);
  const [map, setMap] = useState({ state: "idle", image: null });   // idle | loading | ready
  useEffect(() => {
    try { localStorage.setItem("ottawa-collisions-report-map", mapOn ? "on" : "off"); } catch { /* ignore */ }
  }, [mapOn]);
  useEffect(() => {
    if (!mapOn) { setMap({ state: "idle", image: null }); return; }
    let live = true;
    setMap(m => ({ ...m, state: "loading" }));
    renderStaticMap({ features: collisions, boundary, mode: mapStyle, heatBasis, outOfAreaKeys: computeOutOfArea(collisions, boundary) })
      .then(image => { if (live) setMap({ state: "ready", image }); })
      .catch(() => { if (live) setMap({ state: "idle", image: null }); });
    return () => { live = false; };
  }, [mapOn, mapStyle, heatBasis, collisions, boundary]);

  return (
    <div data-report-theme={theme === "light" ? "light" : "dark"} data-report-scheme={REPORT_PALETTES[scheme] ? scheme : undefined} style={{
      ...(REPORT_PALETTES[scheme] || REPORT_THEMES[theme] || REPORT_THEMES.dark),
      minHeight: "100vh",
      background: "var(--r-bg)",
      fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
      color: "var(--r-text)",
    }}>
      <style>{`
        * { box-sizing: border-box; }
        body { font-family: 'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif !important; }
        @media print {
          /* ── Hide screen chrome ── */
          .no-print { display: none !important; }

          /* ── Page setup ── */
          @page {
            size: letter portrait;
            margin: 14mm 18mm 22mm 18mm;
            background: #ffffff;
            /* Empty top boxes stop Chrome adding its own date / title header */
            @top-left { content: ""; }
            @top-center { content: ""; }
            @top-right { content: ""; }
            /* Footer on every page: data source on the left, page numbers on the right.
               6mm side padding lines them up with the content, which is inset by 6mm. */
            @bottom-left {
              content: "Source: City of Ottawa Open Data, Traffic Collisions · Generated ${generated}";
              font: 8pt Arial, sans-serif; color: #666666; vertical-align: top; padding: 6mm 0 0 6mm;
            }
            @bottom-right {
              content: "Page " counter(page) " of " counter(pages);
              font: 8pt Arial, sans-serif; color: #666666; vertical-align: top; padding: 6mm 6mm 0 0;
            }
          }

          /* ── White background everywhere — saves ink ── */
          html, body, #root { overflow: visible !important; height: auto !important; }
          * {
            background: #ffffff !important;
            color: #111111 !important;
            box-shadow: none !important;
            border-color: #cccccc !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          /* ── Content area ── */
          .report-content { max-width: 100% !important; padding: 8mm 6mm 0 6mm !important; }

          /* ── Typography ── */
          h1 { font-size: 16pt !important; }
          h2 { font-size: 11pt !important; }
          h3 { font-size: 9pt !important; }

          /* ── Tables ── */
          table {
            width: 100% !important;
            page-break-inside: auto !important;
            table-layout: auto !important;
            font-size: 8pt !important;
            border-collapse: collapse !important;
          }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; page-break-after: auto; }
          td, th { padding: 4px 6px !important; font-size: 8pt !important; border: 1px solid #cccccc !important; }
          thead th { background: #eeeeee !important; font-weight: 700 !important; }

          .summary-block tr { page-break-inside: avoid; }
          /* keep each section heading with the start of its table */
          .summary-block h2, .section-heading { break-after: avoid; page-break-after: avoid; }
          .report-title { border-top-color: #0078C8 !important; }
          .map-block, .keep-together { break-inside: avoid; page-break-inside: avoid; }
          img.report-map { width: 100% !important; border: 1px solid #999999 !important; }
          .summary-card { break-before: avoid; page-break-before: avoid; }
          /* Same width for every table: no card border/padding around the summary tables */
          .summary-card { border: none !important; padding: 0 !important; border-radius: 0 !important; overflow: visible !important; }
          table.xtab, table.sumtab { table-layout: fixed !important; }
          .xtab td { padding: 4px 2px !important; }
          .xtab th.rot { padding: 4px 2px 10px 2px !important; }
          .xtab th:not(.rot), .sumtab th { padding-bottom: 8px !important; }
          .xtab th.rot div { background: transparent !important; }
          .xtab th, .sumtab th { letter-spacing: 0.02em !important; }
          .sumtab td, .sumtab th { padding: 4px 4px !important; }
          /* ── Location blocks ── */
          .location-block { page-break-inside: avoid; }
        }
      `}</style>

      {/* Toolbar */}
      <div className="no-print" style={{
        position: "sticky", top: 0, zIndex: 100,
        background: "var(--r-bar)", backdropFilter: "blur(8px)",
        borderBottom: "1px solid var(--r-bar-line)",
        padding: "10px 28px", display: "flex", alignItems: "center", gap: 12,
      }}>
        <button onClick={onBack} style={{
          background: "var(--r-btn)", border: "1px solid var(--r-btn-line)",
          borderRadius: 6, color: "var(--r-muted)", padding: "6px 14px",
          fontSize: 12, cursor: "pointer",
        }}>{Icon.back} Back to Map</button>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: "var(--r-dim)" }}>
          {collisions.length} collisions · {locations.length} locations
        </span>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--r-muted)", cursor: "pointer" }}
          title="Show a map of the selection area at the top of the report">
          <input type="checkbox" checked={mapOn} onChange={e => setMapOn(e.target.checked)} style={{ accentColor: "var(--r-accent)" }} />
          Include map
        </label>
        {mapOn && (
          <span role="radiogroup" aria-label="Map style" style={{ display: "inline-flex", border: "1px solid var(--r-btn-line)", borderRadius: 6, overflow: "hidden" }}>
            {[["heat", "Heatmap", "Show where collisions are concentrated"], ["circles", "Circles", "One circle per location, its area showing how many collisions happened there"], ["points", "Points", "Show each collision as a dot coloured by severity"]].map(([id, label, tip]) => (
              <button key={id} role="radio" aria-checked={mapStyle === id} title={tip} data-map-style={id} onClick={() => setMapStyle(id)} style={{
                border: "none", padding: "5px 11px", fontSize: 12, cursor: "pointer",
                background: mapStyle === id ? "var(--r-accent)" : "var(--r-btn)", color: mapStyle === id ? "var(--r-on-accent)" : "var(--r-muted)", fontWeight: mapStyle === id ? 600 : 400,
              }}>{label}</button>
            ))}
          </span>
        )}
        {mapOn && mapStyle === "heat" && (
          <span role="radiogroup" aria-label="Heatmap basis" style={{ display: "inline-flex", border: "1px solid var(--r-btn-line)", borderRadius: 6, overflow: "hidden" }}>
            {[["frequency", "By frequency", "Every collision counts the same: shows where collisions are concentrated"], ["severity", "By severity", "Serious collisions count more: fatal and major 100, minor 10, property damage only 1"]].map(([id, label, tip]) => (
              <button key={id} role="radio" aria-checked={heatBasis === id} title={tip} data-heat-basis={id} onClick={() => setHeatBasis(id)} style={{
                border: "none", padding: "5px 11px", fontSize: 12, cursor: "pointer",
                background: heatBasis === id ? "var(--r-accent)" : "var(--r-btn)", color: heatBasis === id ? "var(--r-on-accent)" : "var(--r-muted)", fontWeight: heatBasis === id ? 600 : 400,
              }}>{label}</button>
            ))}
          </span>
        )}
        <button onClick={() => window.print()} disabled={map.state === "loading"} style={{
          background: "var(--r-accent)", border: "none", borderRadius: 6,
          color: "var(--r-on-accent)", padding: "6px 18px", fontSize: 12,
          fontWeight: 600, cursor: map.state === "loading" ? "default" : "pointer",
          opacity: map.state === "loading" ? 0.6 : 1,
        }}>{map.state === "loading" ? "Preparing map…" : <>{Icon.print} Print / Save PDF</>}</button>
      </div>

      {/* Page content */}
      <div className="report-content" style={{ maxWidth: 960, margin: "0 auto", padding: "32px 28px" }}>

        {/* Report title */}
        <div className="report-title" style={{ marginBottom: 28, paddingBottom: 20, paddingTop: 16, borderTop: "4px solid var(--r-accent)", borderBottom: "1px solid var(--r-border)" }}>
          <div style={{ fontSize: 9, letterSpacing: "0.2em", color: "var(--r-accent)", marginBottom: 6, textTransform: "uppercase" }}>
            City of Ottawa Collisions (Open Data) · {generated}
          </div>
          <h1 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 700, color: "var(--r-strong)" }}>
            Collision Summary Report
          </h1>
          <div style={{ fontSize: 11, color: "var(--r-dim)" }}>
            Data period: <span style={{ color: "var(--r-muted)", fontWeight: 600 }}>{dataPeriodLabel(collisions)}</span>
          </div>

          {/* KPI row */}
          <div style={{ display: "flex", gap: 8, marginTop: 18, flexWrap: "wrap" }}>
            {[
              { label: "Total",     value: collisions.length, color: "var(--r-strong)" },
              { label: "Fatal",     value: totalFatal,         color: SEV_COLORS["Fatal"] },
              { label: "Major",     value: totalMajor,         color: SEV_COLORS["Major Injury"] },
              { label: "Minor",     value: totalMinor,         color: SEV_COLORS["Minor/Minimal Injury"] },
              { label: "Locations", value: locations.length,   color: "var(--r-accent)" },
              { label: "Pedestrians", value: totalPed,            color: "var(--r-green)" },
              { label: "Cyclists",  value: totalCyc,            color: "var(--r-green)" },
            ].map(({ label, value, color }) => (
              <div key={label} style={{
                background: "var(--r-tile)", border: "1px solid var(--r-border)",
                borderRadius: 8, padding: "10px 12px", flex: "1 1 80px", minWidth: 0, boxSizing: "border-box",
              }}>
                <div style={{ fontSize: 20, fontWeight: 700, color }}>{value}</div>
                <div style={{ fontSize: 9, color: "var(--r-dim)", letterSpacing: "0.1em", marginTop: 2, textTransform: "uppercase" }}>{label}</div>
              </div>
            ))}
          </div>

          {/* Data integrity notice */}
          <div style={{ marginTop: 14, fontSize: 11, color: "var(--r-dim)" }}>
            {collisions.length} collision{collisions.length !== 1 ? "s" : ""} across {locations.length} named location{locations.length !== 1 ? "s" : ""}
            {groupedCount < collisions.length && (
              <span style={{ color: "var(--r-sev-major)" }}> · {collisions.length - groupedCount} without location data (included in totals only)</span>
            )}
            <span> · Minor includes minimal injuries</span>
            {totalInjuryUnknown > 0 && (
              <span style={{ color: "var(--r-sev-major)" }}> · {totalInjuryUnknown} injury collision{totalInjuryUnknown !== 1 ? "s" : ""} with no readable Max_Injury (shown as "Injury (level unknown)")</span>
            )}
          </div>
        </div>

        {/* ── Map of the selection (optional) ── */}
        {mapOn && (
          <div className="map-block" style={{ marginBottom: 36 }}>
            <h2 className="section-heading" style={{ fontSize: 13, fontWeight: 700, color: "var(--r-muted)", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 12, marginTop: 0 }}>
              Selection Area
            </h2>
            {map.image ? (
              <>
                <img className="report-map" src={map.image.dataUrl} alt={map.image.mode === "heat" ? "Heatmap of collisions in the selection area" : map.image.mode === "circles" ? "Map of the selection area with a circle at each location, sized by its number of collisions" : "Map of the selection area with collisions coloured by severity"}
                  style={{ display: "block", width: "100%", height: "auto", border: "1px solid var(--r-border)" }} />
                <div style={{ fontSize: 10, color: "var(--r-dim)", marginTop: 6 }}>
                  {map.image.mode === "heat"
                    ? (map.image.heatBasis === "severity"
                        ? `Heatmap of collision density, weighted by severity: fatal and major count ${EPDO_FACTORS["Fatal"]}, minor ${EPDO_FACTORS["Minor/Minimal Injury"]}, property damage only ${EPDO_FACTORS["Property Damage Only"]}. Colours are relative to this area: red is its highest-scoring spot`
                        : "Heatmap by collision frequency (a count of collisions; severity is not considered). Colours are relative to this area: red is its busiest spot")
                    : map.image.mode === "circles"
                      ? `One circle per location: its area shows the number of collisions there, and its colour the most serious collision there${map.image.circles?.unplaced ? `. ${map.image.circles.unplaced} collision${map.image.circles.unplaced === 1 ? " has" : "s have"} no location and ${map.image.circles.unplaced === 1 ? "is" : "are"} not shown` : ""}`
                      : "Collisions are coloured by severity"}{boundary?.type === "corridor" ? "; the shaded bands are the corridors" : ""}.
                  {!map.image.tilesUsed && " The basemap could not be loaded, so only the collisions and selection area are shown."}
                </div>
              </>
            ) : (
              <div style={{ height: 180, display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed var(--r-border2)", color: "var(--r-dim)", fontSize: 12 }}>
                Preparing map…
              </div>
            )}
          </div>
        )}

        {/* ── Section 1: All locations combined cross-tab ── */}
        <div className="keep-together" style={{ marginBottom: 36 }}>
          <h2 style={{ fontSize: 13, fontWeight: 700, color: "var(--r-muted)", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 12, marginTop: 0 }}>
            All Locations — Summary
          </h2>
          <div className="summary-card" style={{ border: "1px solid var(--r-border)", borderRadius: 8, overflow: "hidden", padding: "12px 14px" }}>
            <CrossTab features={collisions} globalTypes={globalTypes} />
          </div>
        </div>

        {/* ── Location summary tables ── */}
        <LocationSummaryTable rows={tables.intersections} firstHeader="Intersection"
          title="Summary of Collision Locations and Injury Causing Collisions" />
        <LocationSummaryTable rows={tables.midblocks} firstHeader="Mid-Block Location"
          title="Summary of Mid-Block Collisions and Injury Causing Collisions" />

        <div style={{ borderTop: "1px solid var(--r-border)", marginBottom: 32 }} />

        {/* ── Section 2: Per-location cross-tabs ── */}
        <h2 className="section-heading" style={{ fontSize: 13, fontWeight: 700, color: "var(--r-muted)", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 24, marginTop: 0 }}>
          Location Breakdown
        </h2>
        {locations.map((loc, i) => (
          <LocationDetail key={loc.key} loc={loc} index={i} globalTypes={globalTypes} />
        ))}

      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { collisionSeverity, collisionTypeLabel, extractYear, involvementFlags, getAllLocations, namedLocationCount } from "./utils";
import { summaryTables, mostFrequentLabel, dataPeriodLabel } from "./reportTables";
import { SEV_ORDER, getTypes, buildCrossTab } from "./crossTab";
import { renderStaticMap } from "./staticMap";
import { outOfAreaKeys as computeOutOfArea } from "./selection";

// ── Constants ───────────────────────────────────────────────────────
const SEV_COLORS  = { "Fatal": "#e74c3c", "Major Injury": "#e67e22", "Minor/Minimal Injury": "#f1c40f", "Injury (level unknown)": "#d98c5f", "Property Damage Only": "#5dade2", "Non-Reportable": "#8e44ad", "Unknown": "#7f8c8d" };

// ── Monochromatic SVG icons ──────────────────────────────────────────
const Icon = {
  pedestrian: (
    <svg width="11" height="14" viewBox="0 0 11 14" fill="currentColor" style={{ display: "inline", verticalAlign: "middle" }}>
      <circle cx="5.5" cy="1.5" r="1.5"/>
      <path d="M3 4.5h5l-1 3H8l1 4H6.5l-.5-2-.5 2H4L5 7.5H4L3 4.5z"/>
      <path d="M3 8l-1 3M8 8l1 3" stroke="currentColor" strokeWidth="0.8" fill="none" strokeLinecap="round"/>
    </svg>
  ),
  cyclist: (
    <svg width="14" height="11" viewBox="0 0 14 11" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" style={{ display: "inline", verticalAlign: "middle" }}>
      <circle cx="2.5" cy="8" r="2.5"/>
      <circle cx="11.5" cy="8" r="2.5"/>
      <path d="M2.5 8 L5 4 L8 5.5 L6 2.5 L9 2.5" strokeWidth="1.1"/>
      <path d="M9 2.5 L11.5 8"/>
      <circle cx="9" cy="2" r="0.9" fill="currentColor" stroke="none"/>
    </svg>
  ),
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
    background: "#141920",
    color: "#a8b8cc",
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    padding: "6px 5px",
    textAlign: "center",
    border: "1px solid #1e2535",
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
    color: "#dce4f0",
    border: "1px solid #1a2030",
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
    background: "#141920",
  },
  zero: { color: "#4a5a6a" },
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
            <th className="rot" style={rotTh({ borderLeft: "2px solid #2a3350", color: "#2ecc71" })}><div style={rotText}>Pedestrian</div></th>
            <th className="rot" style={rotTh({ color: "#2ecc71" })}><div style={rotText}>Cyclist</div></th>
            <th style={{ ...css.th, borderLeft: "2px solid #2a3350", background: "#111620", whiteSpace: "nowrap" }}>Total</th>
            <th style={{ ...css.th, background: "#111620", fontStyle: "italic", color: "#7a8fa8", whiteSpace: "nowrap" }}>%</th>
          </tr>
        </thead>
        <tbody>
          {ct.rows.map((r, si) => {
            const sev = r.sev;
            const rowTotal = r.total;
            const rowPct = grandTotal ? Math.round(rowTotal / grandTotal * 100) : 0;
            return (
              <tr key={sev} style={{ background: si % 2 === 0 ? "transparent" : "rgba(255,255,255,0.012)" }}>
                <td style={{ ...css.td, ...css.tdLabel, color: SEV_COLORS[sev] || "#dce4f0" }}>{sev}</td>
                {types.map(t => {
                  const val = r.counts[t] || 0;
                  return (
                    <td key={t} style={{ ...css.td, background: cellBg(val, rowTotal), color: val ? "#e8ecf8" : css.zero.color }}>
                      {val || "—"}
                    </td>
                  );
                })}
                <td style={{ ...css.td, borderLeft: "2px solid #2a3350", color: r.ped ? "#2ecc71" : css.zero.color }}>
                  {r.ped || "—"}
                </td>
                <td style={{ ...css.td, color: r.cyc ? "#2ecc71" : css.zero.color }}>
                  {r.cyc || "—"}
                </td>
                <td style={{ ...css.td, ...css.tdTotal, borderLeft: "2px solid #2a3350", color: SEV_COLORS[sev] || "#e8ecf8" }}>{rowTotal}</td>
                <td style={{ ...css.td, color: "#9aa8b8", fontSize: 10, fontStyle: "italic" }}>{rowPct ? `${rowPct}%` : "—"}</td>
              </tr>
            );
          })}
          <tr style={{ borderTop: "2px solid #2a3350" }}>
            <td style={{ ...css.td, ...css.tdLabel, ...css.tdTotal, color: "#a8b8cc" }}>Total</td>
            {types.map(t => (
              <td key={t} style={{ ...css.td, ...css.tdTotal, color: colTotals[t] ? "#e8ecf8" : css.zero.color }}>{colTotals[t] || "—"}</td>
            ))}
            <td style={{ ...css.td, ...css.tdTotal, borderLeft: "2px solid #2a3350", color: pedTotal ? "#2ecc71" : css.zero.color }}>{pedTotal || "—"}</td>
            <td style={{ ...css.td, ...css.tdTotal, color: cycTotal ? "#2ecc71" : css.zero.color }}>{cycTotal || "—"}</td>
            <td style={{ ...css.td, ...css.tdTotal, borderLeft: "2px solid #2a3350", color: "#e8ecf8", fontSize: 13, fontWeight: 700 }}>{grandTotal}</td>
            <td style={{ ...css.td, ...css.tdTotal, color: "#9aa8b8", fontSize: 10, fontStyle: "italic" }}>100%</td>
          </tr>
          <tr>
            <td style={{ ...css.td, ...css.tdLabel, color: "#7a8fa8", fontSize: 10, fontStyle: "italic" }}>% of total</td>
            {types.map(t => {
              const pct = grandTotal ? Math.round((colTotals[t] || 0) / grandTotal * 100) : 0;
              return (
                <td key={t} style={{ ...css.td, color: pct ? "#9aa8b8" : css.zero.color, fontSize: 10, fontStyle: "italic" }}>
                  {pct ? `${pct}%` : "—"}
                </td>
              );
            })}
            <td style={{ ...css.td, borderLeft: "2px solid #2a3350", color: pedTotal ? "#9aa8b8" : css.zero.color, fontSize: 10, fontStyle: "italic" }}>
              {pedTotal && grandTotal ? `${Math.round(pedTotal / grandTotal * 100)}%` : "—"}
            </td>
            <td style={{ ...css.td, color: cycTotal ? "#9aa8b8" : css.zero.color, fontSize: 10, fontStyle: "italic" }}>
              {cycTotal && grandTotal ? `${Math.round(cycTotal / grandTotal * 100)}%` : "—"}
            </td>
            <td style={{ ...css.td, borderLeft: "2px solid #2a3350", color: "#9aa8b8", fontSize: 10, fontStyle: "italic" }}>—</td>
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
  const green = { color: "#2ecc71" };
  return (
    <div style={{ marginBottom: 36 }} className="summary-block">
      <h2 style={{ fontSize: 13, fontWeight: 700, color: "#a8b8cc", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 12, marginTop: 0 }}>
        {title}
      </h2>
      <div className="summary-card" style={{ border: "1px solid #1e2535", borderRadius: 8, overflow: "hidden", padding: "12px 14px" }}>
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
        borderBottom: "2px solid #1e2535", paddingBottom: 8, marginBottom: 14,
      }}>
        <span style={{
          fontSize: 10, fontWeight: 700, color: "#0078C8",
          background: "rgba(0,120,200,0.12)", borderRadius: 4, padding: "2px 7px",
        }}>#{index + 1}</span>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#e8ecf8", flex: 1 }}>{name}</h3>
      </div>
      <CrossTab features={loc.features} globalTypes={globalTypes} />
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────────────
export default function ReportPage({ collisions, locationLabel, boundary, onBack }) {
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
  const [map, setMap] = useState({ state: "idle", image: null });   // idle | loading | ready
  useEffect(() => {
    try { localStorage.setItem("ottawa-collisions-report-map", mapOn ? "on" : "off"); } catch { /* ignore */ }
  }, [mapOn]);
  useEffect(() => {
    if (!mapOn) { setMap({ state: "idle", image: null }); return; }
    let live = true;
    setMap(m => ({ ...m, state: "loading" }));
    renderStaticMap({ features: collisions, boundary, outOfAreaKeys: computeOutOfArea(collisions, boundary) })
      .then(image => { if (live) setMap({ state: "ready", image }); })
      .catch(() => { if (live) setMap({ state: "idle", image: null }); });
    return () => { live = false; };
  }, [mapOn, collisions, boundary]);

  return (
    <div style={{
      minHeight: "100vh",
      background: "#0d1117",
      fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
      color: "#dce4f0",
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
        background: "rgba(13,17,23,0.96)", backdropFilter: "blur(8px)",
        borderBottom: "1px solid rgba(255,255,255,0.07)",
        padding: "10px 28px", display: "flex", alignItems: "center", gap: 12,
      }}>
        <button onClick={onBack} style={{
          background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)",
          borderRadius: 6, color: "#a8b8cc", padding: "6px 14px",
          fontSize: 12, cursor: "pointer",
        }}>{Icon.back} Back to Map</button>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: "#7a8fa8" }}>
          {collisions.length} collisions · {locations.length} locations
        </span>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "#a8b8cc", cursor: "pointer" }}
          title="Show a map of the selection area at the top of the report">
          <input type="checkbox" checked={mapOn} onChange={e => setMapOn(e.target.checked)} style={{ accentColor: "#0078C8" }} />
          Include map
        </label>
        <button onClick={() => window.print()} disabled={map.state === "loading"} style={{
          background: "#0078C8", border: "none", borderRadius: 6,
          color: "#fff", padding: "6px 18px", fontSize: 12,
          fontWeight: 600, cursor: map.state === "loading" ? "default" : "pointer",
          opacity: map.state === "loading" ? 0.6 : 1,
        }}>{map.state === "loading" ? "Preparing map…" : <>{Icon.print} Print / Save PDF</>}</button>
      </div>

      {/* Page content */}
      <div className="report-content" style={{ maxWidth: 960, margin: "0 auto", padding: "32px 28px" }}>

        {/* Report title */}
        <div className="report-title" style={{ marginBottom: 28, paddingBottom: 20, paddingTop: 16, borderTop: "4px solid #0078C8", borderBottom: "1px solid #1e2535" }}>
          <div style={{ fontSize: 9, letterSpacing: "0.2em", color: "#0078C8", marginBottom: 6, textTransform: "uppercase" }}>
            City of Ottawa Collisions (Open Data) · {generated}
          </div>
          <h1 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 700, color: "#e8ecf8" }}>
            Collision Summary Report
          </h1>
          <div style={{ fontSize: 11, color: "#7a8fa8" }}>
            Data period: <span style={{ color: "#a8b8cc", fontWeight: 600 }}>{dataPeriodLabel(collisions)}</span>
          </div>

          {/* KPI row */}
          <div style={{ display: "flex", gap: 8, marginTop: 18, flexWrap: "wrap" }}>
            {[
              { label: "Total",     value: collisions.length, color: "#e8ecf8" },
              { label: "Fatal",     value: totalFatal,         color: "#e74c3c" },
              { label: "Major",     value: totalMajor,         color: "#e67e22" },
              { label: "Minor",     value: totalMinor,         color: "#f1c40f" },
              { label: "Locations", value: locations.length,   color: "#0078C8" },
              { label: "Ped",       value: totalPed,            color: "#2ecc71" },
              { label: "Cyc",       value: totalCyc,            color: "#2ecc71" },
            ].map(({ label, value, color }) => (
              <div key={label} style={{
                background: "rgba(255,255,255,0.03)", border: "1px solid #1e2535",
                borderRadius: 8, padding: "10px 12px", flex: "1 1 80px", minWidth: 0, boxSizing: "border-box",
              }}>
                <div style={{ fontSize: 20, fontWeight: 700, color }}>{value}</div>
                <div style={{ fontSize: 9, color: "#7a8fa8", letterSpacing: "0.1em", marginTop: 2, textTransform: "uppercase" }}>{label}</div>
              </div>
            ))}
          </div>

          {/* Data integrity notice */}
          <div style={{ marginTop: 14, fontSize: 11, color: "#7a8fa8" }}>
            {collisions.length} collision{collisions.length !== 1 ? "s" : ""} across {locations.length} named location{locations.length !== 1 ? "s" : ""}
            {groupedCount < collisions.length && (
              <span style={{ color: "#e67e22" }}> · {collisions.length - groupedCount} without location data (included in totals only)</span>
            )}
            <span> · Minor includes minimal injuries</span>
            {totalInjuryUnknown > 0 && (
              <span style={{ color: "#e67e22" }}> · {totalInjuryUnknown} injury collision{totalInjuryUnknown !== 1 ? "s" : ""} with no readable Max_Injury (shown as "Injury (level unknown)")</span>
            )}
          </div>
        </div>

        {/* ── Map of the selection (optional) ── */}
        {mapOn && (
          <div className="map-block" style={{ marginBottom: 36 }}>
            <h2 className="section-heading" style={{ fontSize: 13, fontWeight: 700, color: "#a8b8cc", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 12, marginTop: 0 }}>
              Selection Area
            </h2>
            {map.image ? (
              <>
                <img className="report-map" src={map.image.dataUrl} alt="Map of the selection area with collisions coloured by severity"
                  style={{ display: "block", width: "100%", height: "auto", border: "1px solid #1e2535" }} />
                <div style={{ fontSize: 10, color: "#7a8fa8", marginTop: 6 }}>
                  Collisions are coloured by severity{boundary?.type === "corridor" ? "; the shaded bands are the corridors" : ""}.
                  {!map.image.tilesUsed && " The basemap could not be loaded, so only the collisions and selection area are shown."}
                </div>
              </>
            ) : (
              <div style={{ height: 180, display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed #2a3350", color: "#7a8fa8", fontSize: 12 }}>
                Preparing map…
              </div>
            )}
          </div>
        )}

        {/* ── Section 1: All locations combined cross-tab ── */}
        <div className="keep-together" style={{ marginBottom: 36 }}>
          <h2 style={{ fontSize: 13, fontWeight: 700, color: "#a8b8cc", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 12, marginTop: 0 }}>
            All Locations — Summary
          </h2>
          <div className="summary-card" style={{ border: "1px solid #1e2535", borderRadius: 8, overflow: "hidden", padding: "12px 14px" }}>
            <CrossTab features={collisions} globalTypes={globalTypes} />
          </div>
        </div>

        {/* ── Location summary tables ── */}
        <LocationSummaryTable rows={tables.intersections} firstHeader="Intersection"
          title="Summary of Collision Locations and Injury Causing Collisions" />
        <LocationSummaryTable rows={tables.midblocks} firstHeader="Mid-Block Location"
          title="Summary of Mid-Block Collisions and Injury Causing Collisions" />

        <div style={{ borderTop: "1px solid #1e2535", marginBottom: 32 }} />

        {/* ── Section 2: Per-location cross-tabs ── */}
        <h2 className="section-heading" style={{ fontSize: 13, fontWeight: 700, color: "#a8b8cc", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 24, marginTop: 0 }}>
          Location Breakdown
        </h2>
        {locations.map((loc, i) => (
          <LocationDetail key={loc.key} loc={loc} index={i} globalTypes={globalTypes} />
        ))}

      </div>
    </div>
  );
}

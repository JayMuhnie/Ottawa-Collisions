import { useState } from "react";
import {
  BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer,
} from "recharts";
import { collisionSeverity, collisionTypeLabel, extractYear, getAllLocations, involvementFlags } from "./utils";
import RepeatLocations from "./RepeatLocations";
import ScreeningPanel from "./ScreeningPanel";
import SeverityPatterns from "./SeverityPatterns";

const S = {
  card: {
    background: "var(--surface-1)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "14px 16px",
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 10,
    letterSpacing: "0.12em",
    textTransform: "uppercase",
    color: "var(--text-dim)",
    marginBottom: 10,
    fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
  },
};

const tooltipStyle = {
  contentStyle: { background: "var(--bg-tooltip)", border: "1px solid var(--border-strong)", borderRadius: 6, fontSize: 11 },
  labelStyle: { color: "var(--text-strong)" },
  itemStyle: { color: "var(--text)" },
};

const accent = "var(--accent)";
const border = "var(--border)";

// Tab ids are used in the code; the labels are what people read.
const TABS = [
  { id: "patterns", label: "Collision Patterns" },
  { id: "stats", label: "Stats" },
  { id: "locations", label: "Filter Locations" },
];

export default function StatsPanel({ collisions, allCollisions, loading, onHighlightLocation, highlightGeoId, onExcludedChange, excludedGeoIds, screeningFeatures, locationFeatures, dataYears, filtersActive }) {
  const [tab, setTab] = useState("patterns");

  if (loading) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1, flexDirection: "column", gap: 12, color: "var(--text-dim)" }}>
        <div style={{ width:28, height:28, border:"3px solid var(--border-strong)", borderTop:"3px solid var(--text-dim)", borderRadius:"50%", animation:"spin 1s linear infinite" }} />
        <div style={{ fontSize: 12 }}>Loading collision data…</div>
        <style>{`@keyframes spin { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }`}</style>
      </div>
    );
  }

  if (!(allCollisions || collisions).length) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1, padding: 24 }}>
        <div style={{ textAlign: "center", color: "var(--text-dim)" }}>
          <svg width="36" height="44" viewBox="0 0 36 44" fill="var(--text-dim)" style={{ marginBottom: 14 }}><path d="M18 0C11 0 5 6 5 13c0 10 13 27 13 27s13-17 13-27C31 6 25 0 18 0zm0 18a5 5 0 110-10 5 5 0 010 10z"/></svg>
          <div style={{ fontSize: 12, lineHeight: 1.7 }}>Click anywhere on the map<br />or search an address to load<br />collision data for that area.</div>
        </div>
      </div>
    );
  }

  const props = collisions.map((f) => f.properties || {});
  // The Filter Locations list follows the map filters, but keeps locations the user excluded so they can be put back
  const allLocations = getAllLocations(locationFeatures || allCollisions || collisions);
  const repeatCount = allLocations.filter(l => l.features.length > 1).length;

  // Involvement counts
  let pedCount = 0, cycCount = 0, pedFatal = 0, cycFatal = 0;
  props.forEach(p => {
    const { ped, cyc } = involvementFlags(p);
    const sev = collisionSeverity(p);
    if (ped) { pedCount++; if (sev === "Fatal") pedFatal++; }
    if (cyc) { cycCount++; if (sev === "Fatal") cycFatal++; }
  });

  // Severity
  const severityCounts = {};
  props.forEach((p) => {
    const sv = collisionSeverity(p);
    severityCounts[sv] = (severityCounts[sv] || 0) + 1;
  });

  // Year
  const yearCounts = {};
  props.forEach((p) => {
    const yr = extractYear(p);
    if (yr) yearCounts[yr] = (yearCounts[yr] || 0) + 1;
  });
  const yearData = Object.entries(yearCounts)
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => a.year.localeCompare(b.year));

  // Collision type
  const typeCounts = {};
  props.forEach((p) => {
    const t = collisionTypeLabel(p.Initial_Impact_Type);
    if (t && t !== "Unknown") typeCounts[t] = (typeCounts[t] || 0) + 1;
  });
  const typeData = Object.entries(typeCounts)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const fatal = severityCounts["Fatal"] || 0;
  const major = severityCounts["Major Injury"] || 0;
  const minor = severityCounts["Minor/Minimal Injury"] || 0;         // the City's minimal + minor
  const injuryUnknown = severityCounts["Injury (level unknown)"] || 0;

  return (
    // Fill the space left under the report buttons (flex: 1), not the panel's full height: with height 100% the
    // bottom of every tab sat below the panel's edge and could not be scrolled to.
    <div data-testid="stats-panel" style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {/* Tabs */}
      <div style={{ display: "flex", borderBottom: `1px solid ${border}`, marginBottom: 12, flexShrink: 0, alignItems: "center" }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} aria-pressed={tab === t.id} style={{
            background: "none",
            border: "none",
            borderBottom: tab === t.id ? `2px solid ${accent}` : "2px solid transparent",
            color: tab === t.id ? accent : "var(--text-dim)",
            padding: "6px 8px",
            fontSize: 11,
            cursor: "pointer",
            fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
            letterSpacing: "0.03em",
            whiteSpace: "nowrap",
            marginBottom: -1,
          }}>
            {t.label}
            {t.id === "locations" && allLocations.length > 0 && (
              <span style={{ marginLeft: 5, background: accent, color: "var(--on-accent)", borderRadius: 10, padding: "0 5px", fontSize: 10 }}>
                {allLocations.length}
              </span>
            )}
          </button>
        ))}
      </div>

      <div data-testid="stats-scroll" style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 2, paddingBottom: 12 }}>
        {tab === "patterns" ? (
          <ScreeningPanel
            features={screeningFeatures || allCollisions || collisions}
            dataYears={dataYears}
            filtersActive={!!filtersActive}
            onHighlightLocation={onHighlightLocation}
            highlightGeoId={highlightGeoId}
          />
        ) : tab === "stats" ? (
          <>
            {/* KPIs */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: injuryUnknown > 0 ? 4 : 10 }}>
              {[
                { label: "Total", value: collisions.length, color: "var(--text-strong)" },
                { label: "Fatal", value: fatal, color: "var(--red)" },
                { label: "Major", value: major, color: "var(--orange)" },
                { label: "Minor", value: minor, color: "var(--yellow)", title: "Minor and minimal injuries" },
              ].map(({ label, value, color, title }) => (
                <div key={label} title={title} style={{ ...S.card, padding: "12px 6px", marginBottom: 0, textAlign: "center" }}>
                  <div style={{ ...S.sectionTitle, marginBottom: 4 }}>{label}</div>
                  <div style={{ fontSize: 22, fontWeight: 700, color, fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif" }}>
                    {value.toLocaleString()}
                  </div>
                </div>
              ))}
            </div>

            {injuryUnknown > 0 && (
              <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 10 }}>
                {injuryUnknown} injury collision{injuryUnknown === 1 ? " has" : "s have"} no readable Max_Injury, so {injuryUnknown === 1 ? "isn't" : "aren't"} in Major or Minor.
              </div>
            )}

            {/* Pedestrian / Cyclist KPIs */}
            {(pedCount > 0 || cycCount > 0) && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                {[
                  { label: "Pedestrian", value: pedCount, fatal: pedFatal, color: "var(--green)" },
                  { label: "Cyclist", value: cycCount, fatal: cycFatal, color: "var(--green)" },
                ].map(({ label, value, fatal: f, color }) => (
                  <div key={label} style={{ ...S.card, padding: "10px 12px", marginBottom: 0 }}>
                    <div style={{ ...S.sectionTitle, marginBottom: 4 }}>{label}</div>
                    <div style={{ fontSize: 20, fontWeight: 700, color, fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif" }}>
                      {value.toLocaleString()}
                    </div>
                    {f > 0 && (
                      <div style={{ fontSize: 10, color: "var(--red)", marginTop: 2 }}>{f} fatal</div>
                    )}
                    <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
                      {collisions.length > 0 ? `${((value / collisions.length) * 100).toFixed(1)}% of total` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Year trend */}
            {yearData.length > 1 && (
              <div style={S.card}>
                <div style={S.sectionTitle}>Year-over-Year Trend</div>
                <ResponsiveContainer width="100%" height={130}>
                  <LineChart data={yearData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-2)" />
                    <XAxis dataKey="year" tick={{ fontSize: 10, fill: "var(--text-dim)" }} />
                    <YAxis tick={{ fontSize: 10, fill: "var(--text-dim)" }} />
                    <Tooltip {...tooltipStyle} />
                    <Line type="monotone" dataKey="count" stroke={accent} strokeWidth={2} dot={{ fill: accent, r: 3 }} activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Collision type */}
            {typeData.length > 0 && (
              <div style={S.card}>
                <div style={S.sectionTitle}>Collision Type</div>
                <ResponsiveContainer width="100%" height={Math.max(100, typeData.length * 26)}>
                  <BarChart data={typeData} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-2)" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 10, fill: "var(--text-dim)" }} />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fill: "var(--text)" }} width={120} />
                    <Tooltip {...tooltipStyle} />
                    <Bar dataKey="value" fill={accent} radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {collisions.length > 0 && <SeverityPatterns collisions={collisions} />}

            <div style={{ fontSize: 10, color: "var(--text-dim)", textAlign: "center", paddingBottom: 16, lineHeight: 1.7 }}>
              Source: City of Ottawa Open Data · Traffic Collisions 2017–present
              {collisions.length >= 2000 && <><br /><span style={{ color: "var(--orange)" }}>Map shows first 2,000 results</span></>}
            </div>
          </>
        ) : (
          <RepeatLocations
            allLocations={allLocations}
            onHighlight={onHighlightLocation}
            highlightedGeoId={highlightGeoId}
            excludedGeoIds={excludedGeoIds}
            onExcludedChange={onExcludedChange}
          />
        )}
      </div>
    </div>
  );
}

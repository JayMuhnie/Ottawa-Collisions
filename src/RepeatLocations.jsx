import { useState } from "react";
import { collisionSeverity, SEVERITY_COLORS, collisionTypeLabel, extractYear } from "./utils";

const border = "var(--border)";
const accent = "var(--accent)";

function LocationCard({ loc, i, isHighlighted, onHighlight, isExcluded, onToggleExclude }) {
  const [expanded, setExpanded] = useState(false);
  const years = [...new Set(loc.features.map(f => extractYear(f.properties || {})).filter(Boolean))].sort();
  const isRepeat = loc.features.length > 1;

  return (
    <div style={{
      background: isExcluded
        ? "var(--surface-1)"
        : isHighlighted ? "color-mix(in srgb, var(--accent) 8%, transparent)" : "var(--surface-1)",
      border: `1px solid ${isExcluded ? "var(--surface-1)" : isHighlighted ? "color-mix(in srgb, var(--accent) 30%, transparent)" : border}`,
      borderRadius: 6,
      marginBottom: 6,
      overflow: "hidden",
      transition: "all 0.15s",
      opacity: isExcluded ? 0.45 : 1,
    }}>
      {/* Header row */}
      <div style={{ padding: "8px 10px", display: "flex", alignItems: "center", gap: 8 }}>

        {/* Include/exclude toggle */}
        <button
          onClick={(e) => { e.stopPropagation(); onToggleExclude(loc.key); }}
          title={isExcluded ? "Click to include this location" : "Click to exclude this location"}
          style={{
            width: 16, height: 16,
            borderRadius: 3,
            border: `1.5px solid ${isExcluded ? "var(--border-strong)" : accent}`,
            background: isExcluded ? "transparent" : accent,
            cursor: "pointer",
            flexShrink: 0,
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: 0,
          }}
        >
          {!isExcluded && (
            <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
              <path d="M1.5 4.5L3.5 6.5L7.5 2.5" stroke="var(--on-accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          )}
        </button>

        {/* Rank */}
        <div style={{ fontSize: 10, color: "var(--text-dim)", width: 18, textAlign: "center", flexShrink: 0 }}>
          #{i + 1}
        </div>

        {/* Count badge */}
        <div
          onClick={() => { onHighlight(isHighlighted ? null : (loc.key)); if (isRepeat) setExpanded(e => !e); }}
          style={{
            background: loc.fatal > 0 ? "#e74c3c" : loc.major > 0 ? "#e67e22" : (loc.minor > 0 || loc.injuryUnknown > 0) ? "#f1c40f" : isRepeat ? "#3498db" : "var(--border-strong)",
            borderRadius: 4, padding: "2px 7px",
            fontSize: 12, fontWeight: 700, color: "#fff",
            flexShrink: 0, fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
            minWidth: 24, textAlign: "center", cursor: "pointer",
          }}
        >
          {loc.features.length}
        </div>

        {/* Location name */}
        <div
          onClick={() => { onHighlight(isHighlighted ? null : (loc.key)); if (isRepeat) setExpanded(e => !e); }}
          style={{ fontSize: 11, color: "var(--text-strong)", flex: 1, lineHeight: 1.4, cursor: "pointer" }}
        >
          {loc.name.replace(/\s*\([^)]*\)\s*$/, "")}
        </div>

        {/* Expand arrow — only for repeat locations */}
        {isRepeat && (
          <div
            onClick={() => setExpanded(e => !e)}
            style={{ color: "var(--text-dim)", fontSize: 10, cursor: "pointer", padding: "0 2px" }}
          >
            {expanded ? "▲" : "▼"}
          </div>
        )}
      </div>

      {/* Severity pills */}
      <div style={{ padding: "0 10px 8px 52px", display: "flex", gap: 6, flexWrap: "wrap" }}>
        {loc.fatal > 0 && <span style={{ fontSize: 10, background: "rgba(231,76,60,0.2)", color: "var(--red)", padding: "1px 6px", borderRadius: 3 }}>{loc.fatal} fatal</span>}
        {loc.major > 0 && <span style={{ fontSize: 10, background: "rgba(230,126,34,0.2)", color: "var(--orange)", padding: "1px 6px", borderRadius: 3 }}>{loc.major} major</span>}
        {loc.minor > 0 && <span style={{ fontSize: 10, background: "rgba(241,196,15,0.2)", color: "var(--yellow)", padding: "1px 6px", borderRadius: 3 }} title="Minor and minimal injuries">{loc.minor} minor</span>}
        {loc.injuryUnknown > 0 && <span style={{ fontSize: 10, background: "rgba(217,140,95,0.2)", color: "#d98c5f", padding: "1px 6px", borderRadius: 3 }} title="Classified as an injury, but Max_Injury is blank or unreadable">{loc.injuryUnknown} injury (level unknown)</span>}
        {loc.pdo > 0 && <span style={{ fontSize: 10, background: "rgba(52,152,219,0.2)", color: "#3498db", padding: "1px 6px", borderRadius: 3 }}>{loc.pdo} PDO</span>}
        {loc.nearbyCount > 0 && <span style={{ fontSize: 10, background: "var(--surface-2)", color: "var(--text-dim)", padding: "1px 6px", borderRadius: 3 }} title="Collisions with no location ID snapped to this intersection by proximity">+{loc.nearbyCount} nearby match{loc.nearbyCount !== 1 ? "es" : ""}</span>}
        <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{years.join(", ")}</span>
      </div>

      {/* Expanded detail */}
      {isRepeat && expanded && (
        <div style={{ borderTop: `1px solid ${border}`, padding: "8px 10px" }}>
          {loc.features.map((f, j) => {
            const p = f.properties || {};
            const sev = collisionSeverity(p);
            const sevColors = SEVERITY_COLORS;
            return (
              <div key={j} style={{
                display: "flex", gap: 8, alignItems: "center",
                padding: "4px 0",
                borderBottom: j < loc.features.length - 1 ? `1px solid var(--surface-1)` : "none",
                fontSize: 11,
              }}>
                <div style={{ width: 6, height: 6, borderRadius: "50%", background: sevColors[sev] || "#95a5a6", flexShrink: 0 }} />
                <span style={{ color: "var(--text-dim)", width: 70, flexShrink: 0 }}>{p.Accident_Date || "N/A"}</span>
                <span style={{ color: "var(--text)" }}>{collisionTypeLabel(p.Initial_Impact_Type)}</span>
                <span style={{ color: sevColors[sev] || "#95a5a6", marginLeft: "auto", flexShrink: 0 }}>{sev}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function RepeatLocations({ allLocations, onHighlight, highlightedGeoId, excludedGeoIds, onExcludedChange }) {
  const [repeatOnly, setRepeatOnly] = useState(false);

  const base = repeatOnly
    ? allLocations.filter(l => l.features.length > 1)
    : allLocations;

  // Excluded locations sink to the bottom
  const displayed = [
    ...base.filter(l => !excludedGeoIds.has(l.key)),
    ...base.filter(l => excludedGeoIds.has(l.key)),
  ];

  const repeatCount = allLocations.filter(l => l.features.length > 1).length;
  const excludedCount = excludedGeoIds.size;

  const handleToggleExclude = (key) => {
    const next = new Set(excludedGeoIds);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onExcludedChange(next);
  };

  const handleSelectAll = () => onExcludedChange(new Set());
  const handleDeselectAll = () => {
    const allKeys = new Set(allLocations.map(l => l.key));
    onExcludedChange(allKeys);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Controls row */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, flexShrink: 0, flexWrap: "wrap" }}>
        <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--text-dim)", fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif", flex: 1 }}>
          {displayed.length.toLocaleString()} location{displayed.length !== 1 ? "s" : ""}
          {excludedCount > 0 && <span style={{ color: "var(--red)" }}> · {excludedCount} excluded</span>}
        </div>

        {/* All / None shortcuts */}
        {excludedCount > 0 && (
          <button onClick={handleSelectAll} style={{
            background: "none", border: `1px solid ${border}`, borderRadius: 4,
            color: accent, padding: "2px 7px", fontSize: 10, cursor: "pointer",
            fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
          }} title="Include every location again">Select all</button>
        )}
        {excludedCount < allLocations.length && (
          <button onClick={handleDeselectAll} style={{
            background: "none", border: `1px solid ${border}`, borderRadius: 4,
            color: "var(--text-dim)", padding: "2px 7px", fontSize: 10, cursor: "pointer",
            fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
          }} title="Leave out every location, then tick the ones you want back">Deselect all</button>
        )}

        <button onClick={() => setRepeatOnly(r => !r)} style={{
          background: repeatOnly ? accent : "var(--surface-2)",
          border: `1px solid ${repeatOnly ? accent : border}`,
          borderRadius: 4,
          color: repeatOnly ? "var(--on-accent)" : "var(--text)",
          padding: "3px 9px", fontSize: 10, cursor: "pointer",
          fontWeight: repeatOnly ? 700 : 400,
          fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
          whiteSpace: "nowrap", transition: "all 0.15s",
        }}>🔁 Repeats only</button>
      </div>

      {/* List */}
      <div style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
        {displayed.length === 0 ? (
          <div style={{ padding: "24px 0", color: "var(--text-dim)", fontSize: 12, textAlign: "center" }}>
            {repeatOnly ? "No repeat collision locations found." : "No locations found."}
          </div>
        ) : (
          displayed.map((loc, i) => (
            <LocationCard
              key={loc.key}
              loc={loc}
              i={i}
              isHighlighted={highlightedGeoId === (loc.key)}
              onHighlight={onHighlight}
              isExcluded={excludedGeoIds.has(loc.key)}
              onToggleExclude={handleToggleExclude}
            />
          ))
        )}
      </div>
    </div>
  );
}

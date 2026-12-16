import { useState } from "react";
import { collisionSeverity, SEVERITY_COLORS, collisionTypeLabel, extractYear } from "./utils";
import { isMidblock } from "./reportTables.js";

const border = "var(--border)";
const accent = "var(--accent)";

// The collisions at a location, one line each (date, type, severity)
function CollisionList({ loc }) {
  return (
    <div style={{ borderTop: `1px solid ${border}`, padding: "8px 10px" }}>
      {loc.features.map((f, j) => {
        const p = f.properties || {};
        const sev = collisionSeverity(p);
        return (
          <div key={j} style={{
            display: "flex", gap: 8, alignItems: "center", padding: "4px 0",
            borderBottom: j < loc.features.length - 1 ? `1px solid var(--surface-1)` : "none", fontSize: 11,
          }}>
            <div style={{ width: 6, height: 6, borderRadius: "50%", background: SEVERITY_COLORS[sev] || "#95a5a6", flexShrink: 0 }} />
            <span style={{ color: "var(--text-dim)", width: 70, flexShrink: 0 }}>{p.Accident_Date || "N/A"}</span>
            <span style={{ color: "var(--text)" }}>{collisionTypeLabel(p.Initial_Impact_Type)}</span>
            <span style={{ color: SEVERITY_COLORS[sev] || "#95a5a6", marginLeft: "auto", flexShrink: 0 }}>{sev}</span>
          </div>
        );
      })}
    </div>
  );
}

function IncludeBox({ isExcluded, onClick }) {
  return (
    <button onClick={(e) => { e.stopPropagation(); onClick(); }}
      title={isExcluded ? "Click to include this location" : "Click to exclude this location"}
      aria-label={isExcluded ? "Include this location" : "Exclude this location"}
      style={{
        width: 16, height: 16, borderRadius: 3, border: `1.5px solid ${isExcluded ? "var(--border-strong)" : accent}`,
        background: isExcluded ? "transparent" : accent, cursor: "pointer", flexShrink: 0,
        display: "flex", alignItems: "center", justifyContent: "center", padding: 0,
      }}>
      {!isExcluded && (
        <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
          <path d="M1.5 4.5L3.5 6.5L7.5 2.5" stroke="var(--on-accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      )}
    </button>
  );
}

// Wide panel: the locations as a table, sorted by any column (click a header; click again to reverse)
export const TABLE_COLUMNS = [
  { id: "name", label: "Location", value: l => l.name.replace(/\s*\([^)]*\)\s*$/, ""), text: true },
  { id: "kind", label: "Type", value: l => (isMidblock(l) ? "Mid-Block" : "Intersection"), text: true },
  { id: "total", label: "Collisions", value: l => l.features.length },
  { id: "fatal", label: "Fatal", value: l => l.fatal, color: "var(--red)" },
  { id: "major", label: "Major", value: l => l.major, color: "var(--orange)" },
  { id: "minor", label: "Minor", value: l => l.minor, color: "var(--yellow)", title: "Minor and minimal injuries" },
  { id: "injuryUnknown", label: "Unknown Injury", value: l => l.injuryUnknown, title: "Injury, level unknown" },
  { id: "pdo", label: "PDO", value: l => l.pdo, title: "Property damage only" },
  { id: "injuryPct", label: "% Injury", value: l => (l.features.length ? (l.fatal + l.major + l.minor + l.injuryUnknown) / l.features.length : 0), pct: true },
];

export function sortLocations(locs, sort, excludedKeys) {
  const col = TABLE_COLUMNS.find(c => c.id === sort.key) || TABLE_COLUMNS[2];
  const dir = sort.dir === "asc" ? 1 : -1;
  const sorted = [...locs].sort((a, b) => {
    const va = col.value(a), vb = col.value(b);
    const d = col.text ? String(va).localeCompare(String(vb)) : va - vb;
    return d * dir || b.features.length - a.features.length || a.name.localeCompare(b.name);
  });
  // excluded locations stay at the bottom, as in the card list
  return [...sorted.filter(l => !excludedKeys.has(l.key)), ...sorted.filter(l => excludedKeys.has(l.key))];
}

function LocationTable({ locations, highlightedGeoId, onHighlight, excludedGeoIds, onToggleExclude }) {
  const [sort, setSort] = useState({ key: "total", dir: "desc" });
  const [open, setOpen] = useState(null);
  const rows = sortLocations(locations, sort, excludedGeoIds);
  const th = { position: "sticky", top: 0, background: "var(--bg-panel)", fontSize: 10, fontWeight: 600, color: "var(--text-dim)",
    padding: "6px 6px", borderBottom: `1px solid ${border}`, cursor: "pointer", whiteSpace: "nowrap", userSelect: "none", zIndex: 1 };
  const td = { padding: "6px 6px", borderBottom: `1px solid ${border}`, fontSize: 11, verticalAlign: "top" };
  const clickSort = (id) => setSort(s => ({ key: id, dir: s.key === id ? (s.dir === "asc" ? "desc" : "asc") : (TABLE_COLUMNS.find(c => c.id === id).text ? "asc" : "desc") }));
  return (
    <table data-testid="location-table" style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
      <thead>
        <tr>
          <th style={{ ...th, cursor: "default", width: 22 }} />
          {TABLE_COLUMNS.map(c => (
            <th key={c.id} onClick={() => clickSort(c.id)} title={c.title || `Sort by ${c.label.toLowerCase()}`} data-sort={sort.key === c.id ? sort.dir : undefined}
              aria-sort={sort.key === c.id ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
              style={{ ...th, textAlign: c.text ? "left" : "right", color: sort.key === c.id ? "var(--accent)" : th.color }}>
              {c.label}{sort.key === c.id ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(loc => {
          const isExcluded = excludedGeoIds.has(loc.key);
          const hl = highlightedGeoId === loc.key;
          const years = [...new Set(loc.features.map(f => extractYear(f.properties || {})).filter(Boolean))].sort();
          return [
            <tr key={loc.key} data-location={loc.key} onClick={() => { onHighlight(hl ? null : loc.key); setOpen(open === loc.key ? null : loc.key); }}
              style={{ cursor: "pointer", opacity: isExcluded ? 0.45 : 1, background: hl ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent" }}>
              <td style={td}><IncludeBox isExcluded={isExcluded} onClick={() => onToggleExclude(loc.key)} /></td>
              {TABLE_COLUMNS.map(c => {
                const v = c.value(loc);
                return (
                  <td key={c.id} style={{ ...td, textAlign: c.text ? "left" : "right", color: c.color && v ? c.color : c.id === "name" ? "var(--text-strong)" : "var(--text)",
                    fontWeight: c.id === "name" || c.id === "total" ? 600 : 400 }}>
                    {c.pct ? `${Math.round(v * 100)}%` : c.text ? v : v === 0 ? <span style={{ color: "var(--text-dim)" }}>—</span> : v}
                    {c.id === "name" && (
                      <div style={{ fontSize: 10, fontWeight: 400, color: "var(--text-dim)", marginTop: 2 }}>
                        {years.join(", ")}{loc.nearbyCount > 0 ? ` · +${loc.nearbyCount} nearby match${loc.nearbyCount !== 1 ? "es" : ""}` : ""}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>,
            open === loc.key && (
              <tr key={loc.key + ":list"}><td colSpan={TABLE_COLUMNS.length + 1} style={{ padding: 0, background: "var(--surface-1)" }}><CollisionList loc={loc} /></td></tr>
            ),
          ];
        })}
      </tbody>
    </table>
  );
}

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
      {isRepeat && expanded && <CollisionList loc={loc} />}
    </div>
  );
}

export default function RepeatLocations({ wide = false, allLocations, onHighlight, highlightedGeoId, excludedGeoIds, onExcludedChange }) {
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
          }} title="Include every location again">Select All</button>
        )}
        {excludedCount < allLocations.length && (
          <button onClick={handleDeselectAll} style={{
            background: "none", border: `1px solid ${border}`, borderRadius: 4,
            color: "var(--text-dim)", padding: "2px 7px", fontSize: 10, cursor: "pointer",
            fontFamily: "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif",
          }} title="Leave out every location, then tick the ones you want back">Deselect All</button>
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
        }}>Repeat Locations</button>
      </div>

      {/* List */}
      <div style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
        {displayed.length === 0 ? (
          <div style={{ padding: "24px 0", color: "var(--text-dim)", fontSize: 12, textAlign: "center" }}>
            {repeatOnly ? "No repeat collision locations found." : "No locations found."}
          </div>
        ) : wide ? (
          <LocationTable locations={base} highlightedGeoId={highlightedGeoId} onHighlight={onHighlight}
            excludedGeoIds={excludedGeoIds} onToggleExclude={handleToggleExclude} />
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

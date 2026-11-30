import { useEffect, useRef, useState } from "react";

const border = "var(--border)";
const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";

// A selected chip is solid-filled and carries a ✕, so the active state is obvious at a glance.
function Chip({ active, onClick, children, color = "var(--accent)", title }) {
  return (
    <button onClick={onClick} title={title} aria-pressed={active} style={{
      background: active ? color : "var(--surface-2)",
      border: `1px solid ${active ? color : border}`,
      borderRadius: 4, color: active ? "var(--on-accent)" : "var(--text)",
      padding: "3px 8px", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap",
      fontWeight: active ? 700 : 400, fontFamily: FONT, transition: "all 0.15s",
      display: "inline-flex", alignItems: "center", gap: 5,
    }}>
      {children}
      {active && <span aria-hidden="true" style={{ fontSize: 9, opacity: 0.75 }}>✕</span>}
    </button>
  );
}

// Minor/Minimal groups the City's minimal and minor injury levels. "Injury (level unknown)" is added by the app
// only when some collision has no readable Max_Injury.
export const DEFAULT_SEVERITY_OPTIONS = ["Fatal", "Major Injury", "Minor/Minimal Injury", "Property Damage Only", "Non-Reportable"];

const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

// What ticking or unticking one box does. An empty selection means "no filter", which the dropdown SHOWS as
// every box ticked, so unticking one box narrows the filter to the rest. Ticking the last unticked box goes
// back to "no filter" (empty). At least one box always stays ticked, so a filter can never hide everything.
export function nextSelection(options, selected, opt) {
  const current = selected.length === 0 ? [...options] : selected;
  const next = current.includes(opt) ? current.filter(x => x !== opt) : [...current, opt];
  if (next.length === 0) return selected;                       // keep one ticked
  return options.every(o => next.includes(o)) ? [] : next;
}

// A dropdown with checkboxes, for the long lists (years, collision types).
// selected: the values that are filtered to; [] = no filter (shown as everything ticked).
// `quick` adds a one-click preset: { label, values, summary }.
export function Dropdown({ label, options, selected, onChange, width = 210, quick, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const active = selected.length > 0;
  const isQuick = !!quick && quick.values.length > 0 && sameSet(selected, quick.values);
  const summary = !active ? "All"
    : isQuick ? quick.summary
    : selected.length <= 2 ? selected.join(", ")
    : `${selected.length} selected`;
  const ticked = (opt) => !active || selected.includes(opt);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button onClick={() => setOpen(o => !o)} aria-haspopup="listbox" aria-expanded={open} style={{
        background: active ? "var(--accent)" : "var(--surface-2)",
        border: `1px solid ${active ? "var(--accent)" : border}`,
        borderRadius: 4, color: active ? "var(--on-accent)" : "var(--text)",
        padding: "3px 8px", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap",
        fontWeight: active ? 700 : 400, fontFamily: FONT,
        display: "inline-flex", alignItems: "center", gap: 6,
      }}>
        <span>{summary}</span>
        {active && (
          <span role="button" aria-label={`Clear ${label}`} title={`Show all ${label}`}
            onClick={(e) => { e.stopPropagation(); onChange([]); }}
            style={{ fontSize: 9, opacity: 0.8 }}>✕</span>
        )}
        <span aria-hidden="true" style={{ fontSize: 8, opacity: 0.7 }}>▾</span>
      </button>
      {open && (
        <div role="listbox" aria-multiselectable="true" style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0, zIndex: 3000, width,
          background: "var(--bg-panel)", border: `1px solid var(--border-strong)`, borderRadius: 8,
          boxShadow: "0 10px 28px var(--shadow)", padding: 6,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "2px 6px 6px", fontSize: 10 }}>
            <button onClick={() => onChange([])} style={linkBtn}>Select all</button>
            {quick && quick.values.length > 0 && <button onClick={() => onChange([...quick.values])} style={linkBtn}>{quick.label}</button>}
          </div>
          <div style={{ maxHeight: 280, overflowY: "auto" }}>
            {options.map(opt => (
              <label key={opt} style={{
                display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", borderRadius: 4,
                fontSize: 12, color: "var(--text-strong)", cursor: "pointer",
                background: active && selected.includes(opt) ? "var(--surface-2)" : "transparent",
              }}>
                <input type="checkbox" checked={ticked(opt)} onChange={() => onChange(nextSelection(options, selected, opt))}
                  style={{ accentColor: "var(--accent)" }} />
                {opt}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
const linkBtn = { background: "none", border: "none", color: "var(--accent)", cursor: "pointer", fontSize: 10, fontFamily: FONT, padding: 0 };

export default function FilterBar({
  allYears, allTypes, defaultYears = [], severityOptions = DEFAULT_SEVERITY_OPTIONS,
  filters, onFiltersChange,
  showHeatmap, onHeatmapToggle, showCircles = false, onCirclesToggle,
  filteredCount, totalCount,
}) {
  const S = {
    group: { display: "flex", alignItems: "center", gap: 8 },
    label: { fontSize: 10, letterSpacing: "0.1em", color: "var(--text-dim)", textTransform: "uppercase", whiteSpace: "nowrap", fontFamily: FONT },
    divider: { width: 1, background: border, alignSelf: "stretch", margin: "0 4px" },
  };
  const set = (patch) => onFiltersChange({ ...filters, ...patch });
  const toggleIn = (key, v) => set({ [key]: filters[key].includes(v) ? filters[key].filter(x => x !== v) : [...filters[key], v] });
  const hasFilters = filters.years.length > 0 || filters.types.length > 0 || filters.severity.length > 0 || filters.involvement.length > 0;

  return (
    <div style={{
      background: "var(--bg-bar)", borderBottom: `1px solid ${border}`,
      padding: "7px 18px", display: "flex", alignItems: "center",
      gap: 14, flexWrap: "wrap", flexShrink: 0,
    }}>
      <div style={S.group}>
        <span style={S.label}>Year</span>
        <Dropdown label="years" options={allYears} selected={filters.years} onChange={v => set({ years: v })} width={210}
          quick={{ label: "Last 5 years", values: defaultYears, summary: "Last 5 years of data" }} />
      </div>

      <div style={S.divider} />

      <div style={S.group}>
        <span style={S.label}>Severity</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {severityOptions.map(opt => (
            <Chip key={opt} active={filters.severity.includes(opt)} onClick={() => toggleIn("severity", opt)}>{opt}</Chip>
          ))}
        </div>
      </div>

      <div style={S.divider} />

      <div style={S.group}>
        <span style={S.label}>Type</span>
        <Dropdown label="types" options={allTypes} selected={filters.types} onChange={v => set({ types: v })} width={230} />
      </div>

      <div style={S.divider} />

      <div style={S.group}>
        <span style={S.label}>Involves</span>
        <div style={{ display: "flex", gap: 4 }}>
          {[["Pedestrian", "pedestrian"], ["Cyclist", "cyclist"]].map(([label, val]) => (
            <Chip key={val} active={filters.involvement.includes(val)} color="var(--green)" onClick={() => toggleIn("involvement", val)}>{label}</Chip>
          ))}
        </div>
      </div>

      <div style={S.divider} />

      <Chip active={showHeatmap} onClick={onHeatmapToggle} title="Show collision density instead of individual dots">Heatmap</Chip>
      {onCirclesToggle && <Chip active={showCircles} onClick={onCirclesToggle} title="One circle per location, sized by its number of collisions">Circles</Chip>}

      {hasFilters && (
        <button onClick={() => onFiltersChange({ years: [], types: [], severity: [], involvement: [] })} style={{
          background: "none", border: `1px solid ${border}`, borderRadius: 4,
          color: "var(--text-dim)", padding: "3px 10px", fontSize: 11, cursor: "pointer",
          fontFamily: FONT, whiteSpace: "nowrap",
        }}>Clear all</button>
      )}

      <div style={{ flex: 1 }} />

      {hasFilters && (
        <div style={{ fontSize: 11, color: "var(--accent)", fontFamily: FONT, whiteSpace: "nowrap" }}>
          {filteredCount.toLocaleString()} / {totalCount.toLocaleString()} shown
        </div>
      )}
    </div>
  );
}

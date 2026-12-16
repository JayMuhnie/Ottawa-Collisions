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


// What ticking or unticking one box does. An empty selection means "no filter", which the dropdown SHOWS as
// every box ticked, so unticking one box narrows the filter to the rest. Ticking the last unticked box goes
// back to "no filter" (empty). At least one box always stays ticked, so a filter can never hide everything.
export function nextSelection(options, selected, opt) {
  const current = selected.length === 0 ? [...options] : selected;
  const next = current.includes(opt) ? current.filter(x => x !== opt) : [...current, opt];
  if (next.length === 0) return selected;                       // keep one ticked
  return options.every(o => next.includes(o)) ? [] : next;
}

// "Deselect all" empties the ticks so you can pick just the few you want. A filter that hides everything is never
// applied, so the filter itself stays as it was until the first box is ticked: that box then becomes the whole filter.
export const pickFromNone = (options, opt) => (options.length === 1 ? [] : [opt]);

// What a dropdown's button says. kind: { all: "All Years", none: "Choose Years", unit: "Years", ranges: true }.
// Years are shown as ranges of the years the City's data has (kind.sequence; else the options): 2023 is not in it,
// so 2022 and 2024 are next to each other and 2019, 2020, 2021, 2022, 2024 reads "2019–2024". More than three
// separate pieces (or, for types, more than two names) becomes a count: "4 Years", "3 Types".
export function dropdownSummary(options, selected, cleared, kind) {
  if (cleared) return kind.none;
  if (!selected.length) return kind.all;
  if (kind.ranges) {
    const picked = new Set(selected);
    const runs = [];
    // the order that decides what is "next to" what: the City's own list of years when known, else the options
    const seq = kind.sequence?.length ? [...new Set([...kind.sequence, ...options].map(String))].sort() : options;
    seq.forEach((o, i) => {
      if (!picked.has(o)) return;
      const last = runs[runs.length - 1];
      if (last && last.endIndex === i - 1) { last.end = o; last.endIndex = i; }
      else runs.push({ start: o, end: o, endIndex: i });
    });
    if (runs.length && runs.length <= 3) return runs.map(r => (r.start === r.end ? r.start : `${r.start}–${r.end}`)).join(", ");
    return `${selected.length} ${kind.unit}`;
  }
  return selected.length <= 2 ? selected.join(", ") : `${selected.length} ${kind.unit}`;
}
const KIND_GENERIC = { all: "All", none: "Choose…", unit: "Selected" };
export const YEAR_KIND = { all: "All Years", none: "Choose Years", unit: "Years", ranges: true };
export const TYPE_KIND = { all: "All Types", none: "Choose Types", unit: "Types" };

// A dropdown with checkboxes, for the long lists (years, collision types).
// selected: the values that are filtered to; [] = no filter (shown as everything ticked).
// `quick` adds a one-click preset: { label, values }. `kind` sets the button's wording (see dropdownSummary).
export function Dropdown({ label, options, selected, onChange, width = 210, quick, kind = KIND_GENERIC, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [cleared, setCleared] = useState(false);       // "Deselect all" was pressed and nothing is ticked yet (only while open)
  const ref = useRef(null);
  const selectedKey = selected.join("\u0001");
  useEffect(() => { setCleared(false); }, [selectedKey]);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) { setOpen(false); setCleared(false); } };
    const esc = (e) => { if (e.key === "Escape") { setOpen(false); setCleared(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const active = selected.length > 0;
  const summary = dropdownSummary(options, selected, cleared, kind);
  const ticked = (opt) => !cleared && (!active || selected.includes(opt));
  const allTicked = !cleared && !active;

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button onClick={() => { setOpen(o => !o); setCleared(false); }} aria-haspopup="listbox" aria-expanded={open} style={{
        background: active ? "var(--accent)" : "var(--surface-2)",
        border: `1px solid ${active ? "var(--accent)" : border}`,
        borderRadius: 4, color: active ? "var(--on-accent)" : "var(--text)",
        padding: "3px 8px", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap",
        fontWeight: active ? 700 : 400, fontFamily: FONT,
        display: "inline-flex", alignItems: "center", gap: 6,
      }}>
        <span>{summary}</span>
        {active && !cleared && (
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
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "2px 6px 6px", fontSize: 10 }}>
            <span style={{ display: "inline-flex", gap: 10 }}>
              {!allTicked && <button onClick={() => { setCleared(false); onChange([]); }} style={linkBtn}>Select All</button>}
              {!cleared && <button onClick={() => setCleared(true)} style={linkBtn}>Deselect All</button>}
            </span>
            {quick && quick.values.length > 0 && <button onClick={() => { setCleared(false); onChange([...quick.values]); }} style={linkBtn}>{quick.label}</button>}
          </div>
          {cleared && <div style={{ padding: "0 6px 6px", fontSize: 10, color: "var(--text-dim)" }}>Tick the ones to show. Nothing changes until you do.</div>}
          <div style={{ maxHeight: 280, overflowY: "auto" }}>
            {options.map(opt => (
              <label key={opt} style={{
                display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", borderRadius: 4,
                fontSize: 12, color: "var(--text-strong)", cursor: "pointer",
                background: !cleared && active && selected.includes(opt) ? "var(--surface-2)" : "transparent",
              }}>
                <input type="checkbox" checked={ticked(opt)} onChange={() => { if (cleared) { setCleared(false); onChange(pickFromNone(options, opt)); } else onChange(nextSelection(options, selected, opt)); }}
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
  allYears, allTypes, defaultYears = [], dataYears = null, severityOptions = DEFAULT_SEVERITY_OPTIONS,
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
        <Dropdown label="years" options={allYears} selected={filters.years} onChange={v => set({ years: v })} width={250}
          quick={{ label: "Last 5 Years", values: defaultYears }} kind={{ ...YEAR_KIND, sequence: (dataYears || []).map(String) }} />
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
        <span style={S.label}>Impact Type</span>
        <Dropdown label="impact types" options={allTypes} selected={filters.types} onChange={v => set({ types: v })} width={230} kind={TYPE_KIND} />
      </div>

      <div style={S.divider} />

      <div style={S.group}>
        <span style={S.label}>Road Users</span>
        <div style={{ display: "flex", gap: 4 }}>
          {[["Pedestrian", "pedestrian"], ["Cyclist", "cyclist"]].map(([label, val]) => (
            <Chip key={val} active={filters.involvement.includes(val)} color="var(--green)" onClick={() => toggleIn("involvement", val)}>{label}</Chip>
          ))}
        </div>
      </div>

      <div style={S.divider} />

      <div style={S.group} role="group" aria-label="Map display">
        <span style={S.label}>Map Display</span>
        <Chip active={showHeatmap} onClick={onHeatmapToggle} title="Show collision density instead of individual dots">Heat Map</Chip>
        {onCirclesToggle && <Chip active={showCircles} onClick={onCirclesToggle} title="One circle per location, sized by its number of collisions">Circles</Chip>}
      </div>

      {hasFilters && (
        <button onClick={() => onFiltersChange({ years: [], types: [], severity: [], involvement: [] })} style={{
          background: "none", border: `1px solid ${border}`, borderRadius: 4,
          color: "var(--text-dim)", padding: "3px 10px", fontSize: 11, cursor: "pointer",
          fontFamily: FONT, whiteSpace: "nowrap",
        }}>Clear All</button>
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

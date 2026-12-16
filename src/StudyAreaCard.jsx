import { useEffect, useState } from "react";

const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";
const small = { fontSize: 10, letterSpacing: "0.1em", color: "var(--text-dim)", textTransform: "uppercase", fontFamily: FONT };
export const STUDY_CARD_KEY = "ottawa-collisions-study-card-collapsed";

// The card at the top left of the map where the study area is set up: search, the three ways to select an
// area, and the controls for the chosen one (passed in as children). It collapses to one line.
//   modes: [{ id, label, hint }]; mode: current id; onMode(id); drawing: a line or shape is being drawn
export default function StudyAreaCard({ modes, mode, onMode, drawing, search, children }) {
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(STUDY_CARD_KEY) === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem(STUDY_CARD_KEY, collapsed ? "1" : "0"); } catch { /* ignore */ } }, [collapsed]);
  const current = modes.find(m => m.id === mode);

  const shell = {
    position: "absolute", top: 12, left: 12, zIndex: 1000, width: collapsed ? "auto" : 318,
    background: "var(--bg-overlay)", border: "1px solid var(--border)", borderRadius: 10,
    boxShadow: "0 4px 18px var(--shadow)", backdropFilter: "blur(4px)", fontFamily: FONT, color: "var(--text)",
  };

  if (collapsed) {
    return (
      <button data-testid="study-card" data-collapsed="yes" onClick={() => setCollapsed(false)} aria-expanded="false"
        title="Show the study area controls" style={{ ...shell, display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", cursor: "pointer" }}>
        <span style={small}>Study Area</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-strong)" }}>{current?.label}</span>
        <span aria-hidden="true" style={{ fontSize: 10, color: "var(--text-dim)" }}>▾</span>
      </button>
    );
  }

  return (
    <section data-testid="study-card" data-collapsed="no" aria-label="Study area" style={{ ...shell, padding: "10px 12px 12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <span style={small}>Study Area</span>
        <button onClick={() => setCollapsed(true)} aria-expanded="true" aria-label="Hide the study area controls" title="Hide" style={{
          background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer", fontSize: 11, padding: "0 2px",
        }}>▴</button>
      </div>

      {/* Search: places a Point Radius at an address */}
      <form onSubmit={e => { e.preventDefault(); search.onSubmit(); }} style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <div style={{ position: "relative", flex: 1 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-dim)" strokeWidth="2" strokeLinecap="round" aria-hidden="true"
            style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <circle cx="10" cy="10" r="7" /><path d="m21 21-6-6" />
          </svg>
          <input data-testid="address-search" value={search.value} onChange={e => search.onChange(e.target.value)}
            placeholder="Search address or intersection…" aria-label="Search address or intersection" style={{
              width: "100%", boxSizing: "border-box", height: 30, padding: "0 10px 0 28px", fontSize: 12,
              background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text-strong)", outline: "none", fontFamily: FONT,
            }}
            onFocus={e => { e.target.style.borderColor = "var(--accent)"; }} onBlur={e => { e.target.style.borderColor = "var(--border)"; }} />
        </div>
        <button type="submit" disabled={search.busy} style={{
          height: 30, padding: "0 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: FONT,
          background: "none", border: "1px solid var(--border-strong)", borderRadius: 6, color: "var(--text)", opacity: search.busy ? 0.7 : 1,
        }}>{search.busy ? "…" : "Search"}</button>
      </form>

      {/* The three ways to select an area */}
      <div role="group" aria-label="How to select the study area" style={{
        display: "flex", gap: 2, padding: 2, borderRadius: 7,
        background: "var(--surface-1)", border: "1px solid var(--border)",
      }}>
        {modes.map(m => {
          const on = m.id === mode;
          const isDrawing = on && drawing && m.id !== "radius";
          return (
            <button key={m.id} data-mode={m.id} aria-pressed={on} onClick={() => onMode(m.id)} title={isDrawing ? `Drawing now. ${m.hint}` : m.hint} style={{
              flex: "1 1 auto", height: 26, padding: "0 6px", border: "none", borderRadius: 5, cursor: "pointer", fontSize: 11.5, fontFamily: FONT, whiteSpace: "nowrap",
              background: on ? (isDrawing ? "var(--green)" : "var(--accent)") : "none",
              color: on ? "var(--on-accent)" : "var(--text)", fontWeight: on ? 700 : 400,
            }}>{isDrawing ? `✎ ${m.label}` : m.label}</button>
          );
        })}
      </div>

      {/* The chosen mode's own controls */}
      {children && <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>{children}</div>}
    </section>
  );
}

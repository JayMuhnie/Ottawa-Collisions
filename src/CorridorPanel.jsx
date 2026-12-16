import { useEffect, useState } from "react";
import { corridorLengthM, MIN_WIDTH_M, MAX_WIDTH_M } from "./corridor";

const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";
const WIDTH_PRESETS = [30, 50, 100];

const small = { fontSize: 10, letterSpacing: "0.1em", color: "var(--text-dim)", textTransform: "uppercase", fontFamily: FONT };

// Floating control card for the corridor tool: the list of lines, the width, and the intersection option.
export default function CorridorPanel({
  corridors, drawing, widthM, wholeIntersections,
  onAdd, onCancelDraw, onRemove, onClear, onWidth, onWhole,
}) {
  const [widthInput, setWidthInput] = useState(String(widthM));
  useEffect(() => { setWidthInput(String(widthM)); }, [widthM]);
  const commit = () => {
    const n = parseFloat(widthInput);
    if (!Number.isFinite(n)) { setWidthInput(String(widthM)); return; }
    onWidth(Math.min(Math.max(Math.round(n), MIN_WIDTH_M), MAX_WIDTH_M));
  };

  const chip = (active) => ({
    background: active ? "var(--accent)" : "var(--surface-2)", border: "none", borderRadius: 4,
    color: active ? "var(--on-accent)" : "var(--text)", padding: "4px 9px", fontSize: 11,
    cursor: "pointer", fontWeight: active ? 700 : 400, fontFamily: FONT,
  });

  return (
    <div role="group" aria-label="Corridor tool" style={{
      position: "absolute", top: 12, left: 60, zIndex: 1000, width: 248,
      background: "var(--bg-overlay)", border: "1px solid var(--border)", borderRadius: 10,
      padding: "10px 12px", backdropFilter: "blur(4px)", fontFamily: FONT, color: "var(--text)",
    }}>
      <div style={{ ...small, marginBottom: 6 }}>Corridors</div>

      {corridors.length === 0 && !drawing && (
        <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 8 }}>No lines yet.</div>
      )}
      {drawing && (
        <div style={{ fontSize: 12, color: "var(--green)", marginBottom: 8, lineHeight: 1.4 }}>
          Click along the street. Double-click to finish the line.
        </div>
      )}

      {corridors.map((v, i) => (
        <div key={i} style={{
          display: "flex", alignItems: "center", gap: 8, padding: "4px 0",
          borderBottom: "1px solid var(--border)", fontSize: 12,
        }}>
          <span style={{ color: "var(--yellow)", fontWeight: 700, minWidth: 16 }}>{i + 1}</span>
          <span style={{ flex: 1 }}>{Math.round(corridorLengthM(v)).toLocaleString()} m long</span>
          <button onClick={() => onRemove(i)} aria-label={`Remove corridor ${i + 1}`} title="Remove this corridor" style={{
            background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer", fontSize: 12, padding: "0 2px",
          }}>✕</button>
        </div>
      ))}

      <div style={{ display: "flex", gap: 6, margin: "8px 0 10px" }}>
        {drawing ? (
          <button onClick={onCancelDraw} style={{ ...chip(false), flex: 1, padding: "6px 9px" }}>Cancel Line</button>
        ) : (
          <button onClick={onAdd} style={{ ...chip(true), flex: 1, padding: "6px 9px" }}>Add Corridor</button>
        )}
        {corridors.length > 0 && (
          <button onClick={onClear} style={{ ...chip(false), padding: "6px 9px" }}>Clear All</button>
        )}
      </div>

      <div style={{ ...small, marginBottom: 5 }}>Corridor Width</div>
      <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 10 }}>
        {WIDTH_PRESETS.map(w => (
          <button key={w} onClick={() => onWidth(w)} style={chip(widthM === w)}>{w} m</button>
        ))}
        <input
          value={widthInput}
          onChange={e => setWidthInput(e.target.value)}
          onBlur={commit}
          onKeyDown={e => e.key === "Enter" && commit()}
          aria-label="Corridor width in metres"
          title="Custom corridor width in metres (10 to 500)"
          style={{
            background: "var(--surface-2)", border: `1px solid ${WIDTH_PRESETS.includes(widthM) ? "var(--border)" : "var(--accent)"}`,
            borderRadius: 4, color: "var(--text-strong)", padding: "3px 6px", fontSize: 11, width: 52,
            textAlign: "right", outline: "none", fontFamily: FONT,
          }}
        />
        <span style={{ fontSize: 10, color: "var(--text-dim)" }}>m</span>
      </div>

      <label style={{ display: "flex", gap: 7, alignItems: "flex-start", fontSize: 11.5, cursor: "pointer", lineHeight: 1.35 }}>
        <input type="checkbox" checked={wholeIntersections} onChange={e => onWhole(e.target.checked)}
          style={{ accentColor: "var(--accent)", marginTop: 2 }} />
        <span>Include the whole intersection when a corridor touches it</span>
      </label>
    </div>
  );
}

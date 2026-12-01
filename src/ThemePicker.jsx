import { useEffect, useRef, useState } from "react";
import { THEMES } from "./themes";

// Header button that opens a small list of colour schemes, each with a three-colour swatch.
export default function ThemePicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const current = THEMES.find(t => t.id === value) || THEMES[0];

  return (
    <div ref={box} style={{ position: "relative" }}>
      <button onClick={() => setOpen(o => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label={`Colour theme: ${current.name}`}
        title="Colour theme" data-testid="theme-button" style={{
          background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text)",
          height: "var(--ctl-h)", boxSizing: "border-box", padding: "0 10px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12,
        }}>
        <Swatch colors={current.swatch} />
        Theme
        <span aria-hidden="true" style={{ fontSize: 9, color: "var(--text-dim)" }}>▾</span>
      </button>
      {open && (
        <div role="listbox" aria-label="Colour theme" style={{
          position: "absolute", right: 0, top: "calc(var(--ctl-h) + 5px)", zIndex: 3000, minWidth: 210, padding: 4,
          background: "var(--bg-popup)", border: "1px solid var(--border-strong)", borderRadius: 8, boxShadow: "0 8px 24px var(--shadow)",
        }}>
          {THEMES.map(t => {
            const on = t.id === value;
            return (
              <button key={t.id} role="option" aria-selected={on} data-theme-option={t.id}
                onClick={() => { onChange(t.id); setOpen(false); }} style={{
                  display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", cursor: "pointer",
                  background: on ? "var(--surface-2)" : "none", border: "none", borderRadius: 6, padding: "7px 9px",
                  color: "var(--text)", fontSize: 12,
                }}>
                <Swatch colors={t.swatch} />
                <span style={{ flex: 1 }}>{t.name}</span>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{t.mode === "dark" ? "Dark" : "Light"}</span>
                <span aria-hidden="true" style={{ width: 12, color: "var(--accent)" }}>{on ? "✓" : ""}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// three overlapping dots: background, panel, accent
function Swatch({ colors }) {
  return (
    <span aria-hidden="true" style={{ display: "inline-flex" }}>
      {colors.map((c, i) => (
        <span key={i} style={{ width: 12, height: 12, borderRadius: "50%", background: c, border: "1px solid rgba(128,128,128,0.55)", marginLeft: i ? -4 : 0 }} />
      ))}
    </span>
  );
}

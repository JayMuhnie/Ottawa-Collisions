import { useEffect, useRef, useState } from "react";

const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";

// One "Share & Save" menu instead of three separate header buttons.
// message: "" | "saved" | "loaded" | "copied" | "error"  (brief confirmation shown on the button)
export default function ShareMenu({ onCopyLink, onSave, onLoad, canShare, message }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const labels = { saved: "Saved ✓", loaded: "Loaded ✓", copied: "Link copied ✓", error: "✕ Invalid file" };
  const label = labels[message] || "Share & Save";
  const color = message === "error" ? "var(--red)" : message ? "var(--green)" : "var(--text)";
  const run = (fn) => () => { setOpen(false); fn(); };

  const item = (text, hint, onClick, disabled) => (
    <button role="menuitem" onClick={run(onClick)} disabled={disabled} style={{
      display: "block", width: "100%", textAlign: "left", background: "none", border: "none",
      padding: "7px 10px", borderRadius: 5, cursor: disabled ? "default" : "pointer",
      opacity: disabled ? 0.4 : 1, fontFamily: FONT, color: "var(--text-strong)", fontSize: 12,
    }}
      onMouseEnter={e => { if (!disabled) e.currentTarget.style.background = "var(--surface-2)"; }}
      onMouseLeave={e => { e.currentTarget.style.background = "none"; }}>
      <div>{text}</div>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 1 }}>{hint}</div>
    </button>
  );

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} style={{
        background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: 6,
        color, padding: "0 10px", height: "var(--ctl-h)", boxSizing: "border-box", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap", fontFamily: FONT,
        display: "inline-flex", alignItems: "center", gap: 6,
      }}>
        {label}<span aria-hidden="true" style={{ fontSize: 8, opacity: 0.7 }}>▾</span>
      </button>
      {open && (
        <div role="menu" style={{
          position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 3000, width: 250,
          background: "var(--bg-panel)", border: "1px solid var(--border-strong)", borderRadius: 8,
          boxShadow: "0 10px 28px var(--shadow)", padding: 4,
        }}>
          {item("Copy link", "A link to this selection, filters and exclusions", onCopyLink, !canShare)}
          {item("Save settings…", "Download a settings file you can reopen later", onSave, false)}
          {item("Load settings…", "Open a saved settings file", onLoad, false)}
        </div>
      )}
    </div>
  );
}

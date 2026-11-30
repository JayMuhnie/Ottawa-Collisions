// The header's brand: a map-pin mark, the two-tone name, and where the data comes from.
// Colours come from the theme variables, so it reads in both light and dark.
export const APP_NAME = "Ottawa Collision Explorer";
export const DATA_SOURCE_LINE = "City of Ottawa Open Data";

export default function Brand() {
  return (
    <div data-testid="brand" style={{ display: "flex", alignItems: "center", gap: 12, marginRight: 8 }}>
      <div aria-hidden="true" style={{
        width: 34, height: 34, borderRadius: 8, background: "var(--accent)", color: "var(--on-accent)",
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      }}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0" />
          <path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0z" />
        </svg>
      </div>
      <div style={{ lineHeight: 1.15 }}>
        <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em", color: "var(--text-strong)", fontWeight: 400 }}>
          Ottawa <span style={{ fontWeight: 600, color: "var(--accent)" }}>Collision Explorer</span>
        </h1>
        <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 2 }}>{DATA_SOURCE_LINE}</div>
      </div>
    </div>
  );
}

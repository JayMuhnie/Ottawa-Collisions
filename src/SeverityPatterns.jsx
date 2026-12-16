// Stats tab: how serious the collisions were, by collision type and by lighting × weather,
// for all locations, intersections only or mid-block only.
import { useMemo, useState } from "react";
import {
  LOCATION_TYPES, byLocationType, severityByType, SEVERITY_SEGMENTS, SERIOUS_NOTE,
  lightWeatherGrid, LIGHT_ROWS, WEATHER_COLS, MIN_CELL_N, rampColor, textOn, pct,
} from "./severityCharts.js";

const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";
const card = { background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: 8, padding: "14px 16px", marginBottom: 10 };
const title = { fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-dim)", marginBottom: 4, fontFamily: FONT };
const note = { fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 };

export function LocationTypeSwitch({ value, onChange, counts }) {
  return (
    <div role="radiogroup" aria-label="Which locations" data-testid="location-type-switch"
      style={{ display: "flex", gap: 2, background: "var(--surface-2)", borderRadius: 6, padding: 3, marginBottom: 10 }}>
      {LOCATION_TYPES.map(t => {
        const on = value === t.id;
        return (
          <button key={t.id} role="radio" aria-checked={on} data-location-type={t.id} onClick={() => onChange(t.id)} style={{
            flex: 1, border: "none", borderRadius: 4, padding: "5px 6px", fontSize: 11, cursor: "pointer",
            background: on ? "var(--accent)" : "none", color: on ? "var(--on-accent)" : "var(--text)", fontWeight: on ? 700 : 400,
          }}>{t.label} <span style={{ opacity: 0.75 }}>({counts[t.id]})</span></button>
        );
      })}
    </div>
  );
}

function SeverityByType({ rows }) {
  const present = SEVERITY_SEGMENTS.filter(s => rows.some(r => r.counts[s.id] > 0));
  return (
    <div style={card} data-testid="severity-by-type">
      <div style={title}>Severity by Collision Type</div>
      <div style={{ ...note, marginBottom: 10 }}>Each bar is 100% of that type's collisions. The number on the right is the share that were serious.</div>
      {rows.map(r => (
        <div key={r.type} data-type={r.type} style={{ display: "grid", gridTemplateColumns: "104px 1fr 44px", alignItems: "center", gap: 6, marginBottom: 5 }}>
          <div style={{ fontSize: 10.5, color: "var(--text)", lineHeight: 1.15 }}>
            {r.type}<div style={{ fontSize: 9.5, color: "var(--text-dim)" }}>n = {r.n}</div>
          </div>
          <div style={{ display: "flex", height: 16, borderRadius: 3, overflow: "hidden", background: "var(--surface-2)" }}
            title={SEVERITY_SEGMENTS.filter(s => r.counts[s.id]).map(s => `${s.label}: ${r.counts[s.id]} (${pct(r.counts[s.id] / r.n)})`).join("\n")}>
            {/* worst on the right, like the paper's red cap */}
            {[...SEVERITY_SEGMENTS].reverse().map(s => r.counts[s.id] > 0 && (
              <div key={s.id} data-seg={s.id} style={{ width: `${(r.counts[s.id] / r.n) * 100}%`, background: s.color }} />
            ))}
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, textAlign: "right", color: r.serious ? "var(--red)" : "var(--text-dim)" }}>{pct(r.seriousRate)}</div>
        </div>
      ))}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", marginTop: 8 }}>
        {[...present].reverse().map(s => (
          <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, color: "var(--text-dim)" }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: s.color }} />{s.label}
          </span>
        ))}
      </div>
      <div style={{ ...note, marginTop: 6 }}>{SERIOUS_NOTE}</div>
    </div>
  );
}

function LightWeatherGrid({ grid }) {
  const { cells, left, maxRate } = grid;
  const shown = LIGHT_ROWS.some(r => WEATHER_COLS.some(c => cells[r.id][c.id].rate != null));
  return (
    <div style={card} data-testid="light-weather-grid">
      <div style={title}>Serious-Injury Rate by Lighting and Weather</div>
      <div style={{ ...note, marginBottom: 10 }}>Share of collisions that were serious. Darker red is higher.</div>
      <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 2, tableLayout: "fixed" }}>
        <thead>
          <tr>
            <th style={{ width: 64 }} />
            {WEATHER_COLS.map(c => <th key={c.id} style={{ fontSize: 10, fontWeight: 400, color: "var(--text-dim)", paddingBottom: 2 }}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {LIGHT_ROWS.map(r => (
            <tr key={r.id}>
              <th style={{ fontSize: 10, fontWeight: 400, color: "var(--text-dim)", textAlign: "right", paddingRight: 4 }}>{r.label}</th>
              {WEATHER_COLS.map(c => {
                const cell = cells[r.id][c.id];
                const hidden = cell.rate == null;
                const bg = hidden ? "var(--surface-2)" : rampColor(maxRate > 0 ? cell.rate / maxRate : 0);
                return (
                  <td key={c.id} data-cell={`${r.id}-${c.id}`}
                    title={hidden ? `${cell.n} collision${cell.n === 1 ? "" : "s"}: too few for a rate (under ${MIN_CELL_N})` : `${cell.serious} serious of ${cell.n}`}
                    style={{ background: bg, color: hidden ? "var(--text-dim)" : textOn(bg), textAlign: "center", borderRadius: 3, padding: "5px 2px", lineHeight: 1.2 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700 }}>{hidden ? "–" : pct(cell.rate)}</div>
                    <div style={{ fontSize: 9, opacity: 0.85 }}>n={cell.n}</div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {shown && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: 10, color: "var(--text-dim)" }}>
          <span>0%</span>
          <span style={{ flex: 1, height: 6, borderRadius: 3, background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(t => rampColor(t)).join(", ")})` }} />
          <span>{pct(maxRate)}</span>
        </div>
      )}
      <div style={{ ...note, marginTop: 6 }}>
        "–" = fewer than {MIN_CELL_N} collisions, too few for a rate.
        {left > 0 && ` ${left} collision${left === 1 ? "" : "s"} with unknown or "other" lighting, or unknown weather, not shown.`}
        {" "}The City's data has no street-lighting detail, so dark is one row.
      </div>
    </div>
  );
}

export default function SeverityPatterns({ collisions, wide = false }) {
  const [locType, setLocType] = useState("all");
  const counts = useMemo(() => ({
    all: collisions.length,
    intersection: byLocationType(collisions, "intersection").length,
    midblock: byLocationType(collisions, "midblock").length,
  }), [collisions]);
  const features = useMemo(() => byLocationType(collisions, locType), [collisions, locType]);
  const rows = useMemo(() => severityByType(features), [features]);
  const grid = useMemo(() => lightWeatherGrid(features), [features]);

  return (
    <div data-testid="severity-patterns">
      <div style={{ ...title, fontSize: 11, color: "var(--text-strong)", margin: "6px 0 6px" }}>Severity Patterns</div>
      <LocationTypeSwitch value={locType} onChange={setLocType} counts={counts} />
      {features.length === 0
        ? <div style={{ ...card, ...note }}>No {locType === "midblock" ? "mid-block" : "intersection"} collisions in this selection.</div>
        : <div data-testid="severity-charts" style={wide ? { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, alignItems: "start" } : undefined}>
            <SeverityByType rows={rows} />
            <LightWeatherGrid grid={grid} />
          </div>}
    </div>
  );
}

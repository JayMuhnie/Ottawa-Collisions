import { useMemo, useState } from "react";
import {
  screenLocations, WINDOW_CHOICES, DEFAULT_WINDOW_YEARS,
  IMPACT_GROUP, REAR_GROUP, IMPACT_THRESHOLD, REAR_THRESHOLD, SHORT_TYPE,
} from "./screening.js";
import { extractYear } from "./utils.js";

const PAGE = 60;
const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";

const CRITERIA = [
  { id: "vru", short: "VRU", color: "var(--green)", title: "Any collision involving a pedestrian or cyclist" },
  { id: "fatal", short: "Fatal", color: "var(--red)", title: "Any fatal collision" },
  { id: "impact", short: "Impact", color: "var(--orange)", title: `${IMPACT_THRESHOLD} or more head-on, angle or turning-movement collisions` },
  { id: "rear", short: "Rear/Side", color: "var(--yellow)", title: `${REAR_THRESHOLD} or more rear-end or sideswipe collisions` },
];

const selectStyle = {
  background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)",
  borderRadius: 5, fontSize: 11, padding: "3px 4px", fontFamily: FONT,
};

// "2023" / "2023 and 2024"
const yearList = (ys) => ys.length <= 1 ? ys.join("") : ys.slice(0, -1).join(", ") + " and " + ys[ys.length - 1];

function badgeText(c, result, counting) {
  if (!result.met) return c.short;
  if (c.id === "impact") return counting === "combined" ? `Impact ${result.count}` : `${SHORT_TYPE[result.label]} ${result.count}`;
  if (c.id === "rear") return counting === "combined" ? `Rear/Side ${result.count}` : `${SHORT_TYPE[result.label]} ${result.count}`;
  return `${c.short} ${result.count}`;
}

function Badge({ c, result, counting }) {
  const met = result.met;
  return (
    <span title={c.title} data-criterion={c.id} data-met={met ? "yes" : "no"} style={{
      flex: "1 1 0", minWidth: 0, textAlign: "center", fontSize: 10, padding: "3px 2px", borderRadius: 5,
      border: `1px solid ${met ? c.color : "var(--border)"}`,
      color: met ? c.color : "var(--text-dim)", fontWeight: met ? 700 : 400,
      opacity: met ? 1 : 0.6, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
    }}>{badgeText(c, result, counting)}</span>
  );
}

function TypeLine({ label, count, threshold }) {
  const hit = count >= threshold;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", color: hit ? "var(--text-strong)" : "var(--text-dim)", fontWeight: hit ? 700 : 400 }}>
      <span>{label}</span><span>{count} of {threshold}{hit ? " ✓" : ""}</span>
    </div>
  );
}

function Detail({ loc, counting }) {
  const c = loc.counts;
  const sum = (group) => group.reduce((s, t) => s + (c.types[t] || 0), 0);
  const line = { display: "flex", justifyContent: "space-between" };
  return (
    <div style={{ fontSize: 11, color: "var(--text)", padding: "8px 2px 2px", display: "grid", gap: 3 }}>
      <div style={line}><span>Collisions in window</span><span>{c.total}{loc.outside > 0 ? ` (+${loc.outside} earlier)` : ""}</span></div>
      <div style={line}><span>Pedestrian · Cyclist</span><span>{c.ped} · {c.cyc}</span></div>
      <div style={line}><span>Fatal · Non-fatal injury</span><span>{c.fatal} · {c.injury}</span></div>
      <div style={{ height: 1, background: "var(--border)", margin: "4px 0" }} />
      {counting === "combined" ? (
        <>
          <TypeLine label="Head-on + angle + turning" count={sum(IMPACT_GROUP)} threshold={IMPACT_THRESHOLD} />
          <TypeLine label="Rear-end + sideswipe" count={sum(REAR_GROUP)} threshold={REAR_THRESHOLD} />
        </>
      ) : (
        <>
          {IMPACT_GROUP.map(t => <TypeLine key={t} label={SHORT_TYPE[t]} count={c.types[t] || 0} threshold={IMPACT_THRESHOLD} />)}
          {REAR_GROUP.map(t => <TypeLine key={t} label={SHORT_TYPE[t]} count={c.types[t] || 0} threshold={REAR_THRESHOLD} />)}
        </>
      )}
    </div>
  );
}

function Row({ loc, counting, expanded, highlighted, onClick }) {
  return (
    <div data-testid="screening-row" data-flagged={loc.flagged ? "yes" : "no"} style={{
      background: "var(--surface-1)", borderRadius: 8, marginBottom: 6, padding: "8px 10px",
      border: `1px solid ${highlighted ? "var(--accent)" : "var(--border)"}`,
      opacity: loc.flagged ? 1 : 0.75,
    }}>
      <button onClick={onClick} aria-expanded={expanded} style={{
        display: "block", width: "100%", background: "none", border: "none", padding: 0, cursor: "pointer",
        textAlign: "left", color: "inherit", fontFamily: FONT,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", marginBottom: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-strong)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={loc.name}>
            {loc.name}
          </span>
          <span style={{ fontSize: 10, color: "var(--text-dim)", flexShrink: 0 }}>
            {loc.midblock ? "mid-block · " : ""}{loc.counts.total} collision{loc.counts.total === 1 ? "" : "s"}
          </span>
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          {CRITERIA.map(c => <Badge key={c.id} c={c} result={loc.criteria[c.id]} counting={counting} />)}
        </div>
      </button>
      {expanded && <Detail loc={loc} counting={counting} />}
    </div>
  );
}

// features: all collisions of the selection (not narrowed by the map filters)
export default function ScreeningPanel({ features, latestYear, filtersActive, onHighlightLocation, highlightGeoId }) {
  const [windowYears, setWindowYears] = useState(DEFAULT_WINDOW_YEARS);
  const [counting, setCounting] = useState("each");
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const [limit, setLimit] = useState(PAGE);

  // The newest year in the whole layer; if that is not known, the newest year in this selection
  const selectionLatest = useMemo(() => {
    let m = 0;
    features.forEach(f => { const y = parseInt(extractYear(f.properties || {}), 10); if (y > m) m = y; });
    return m || null;
  }, [features]);
  const latest = latestYear ?? selectionLatest;
  const fromSelection = latestYear == null;

  const result = useMemo(
    () => (latest ? screenLocations(features, { latestYear: latest, windowYears, counting }) : null),
    [features, latest, windowYears, counting]
  );

  if (!result) {
    return <div style={{ fontSize: 12, color: "var(--text-dim)", padding: 12, textAlign: "center" }}>No dated collisions to screen.</div>;
  }

  const { window: win, totals } = result;
  const shown = showAll ? result.locations : result.locations.filter(l => l.flagged);
  const visible = shown.slice(0, limit);
  const covered = win.nYears - win.missing.length;

  return (
    <div>
      <div style={{ background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: 8, padding: "12px 14px", marginBottom: 10 }}>
        <div data-testid="screening-headline" style={{ fontSize: 15, fontWeight: 700, color: "var(--text-strong)", fontFamily: FONT }}>
          {totals.flagged} of {totals.locations} locations flagged
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 3, lineHeight: 1.5 }}>
          Collisions {win.from}–{win.to}
          {win.missing.length > 0 && (
            <span data-testid="screening-gap" style={{ color: "var(--orange)" }}>
              {" "}· {yearList(win.missing)} {win.missing.length > 1 ? "are" : "is"} not in the City's data, so this covers {covered} of {win.nYears} years
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "center", fontSize: 11, color: "var(--text-dim)" }}>
          <label>Window{" "}
            <select value={windowYears} onChange={e => { setWindowYears(Number(e.target.value)); setLimit(PAGE); }} style={selectStyle} aria-label="Window length">
              {WINDOW_CHOICES.map(n => <option key={n} value={n}>{n} years</option>)}
            </select>
          </label>
          <label>Count{" "}
            <select value={counting} onChange={e => { setCounting(e.target.value); setLimit(PAGE); }} style={selectStyle} aria-label="Counting rule">
              <option value="each">Each type on its own</option>
              <option value="combined">Types added together</option>
            </select>
          </label>
        </div>
      </div>

      {(fromSelection || filtersActive || totals.undated > 0 || windowYears !== DEFAULT_WINDOW_YEARS) && (
        <div style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.6, marginBottom: 8 }}>
          {filtersActive && <div>Map filters don't apply here: screening uses every year in the window, all severities and all collision types.</div>}
          {fromSelection && <div>The latest year of data couldn't be checked for the whole City, so it is taken from this selection.</div>}
          {totals.undated > 0 && <div>{totals.undated} collision{totals.undated === 1 ? " has" : "s have"} no year and {totals.undated === 1 ? "is" : "are"} left out.</div>}
          {windowYears !== DEFAULT_WINDOW_YEARS && <div>The 5 and 10 collision thresholds are set for a {DEFAULT_WINDOW_YEARS}-year window.</div>}
        </div>
      )}

      {visible.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--text-dim)", textAlign: "center", padding: "14px 8px" }}>
          {totals.locations === 0 ? `No collisions in ${win.from}–${win.to} in this selection.` : "No locations meet any of the criteria."}
        </div>
      ) : visible.map(loc => (
        <Row key={loc.key} loc={loc} counting={counting} expanded={expanded === loc.key} highlighted={highlightGeoId === loc.key}
          onClick={() => { setExpanded(expanded === loc.key ? null : loc.key); onHighlightLocation?.(loc.key); }} />
      ))}

      {shown.length > visible.length && (
        <button onClick={() => setLimit(limit + PAGE)} style={{ ...linkBtn, display: "block", margin: "4px auto 8px" }}>
          Show {Math.min(PAGE, shown.length - visible.length)} more ({shown.length - visible.length} left)
        </button>
      )}
      {totals.locations > totals.flagged && (
        <button onClick={() => { setShowAll(!showAll); setLimit(PAGE); }} style={{ ...linkBtn, display: "block", margin: "4px auto 8px" }}>
          {showAll ? "Show flagged only" : `Show the ${totals.locations - totals.flagged} locations that didn't flag`}
        </button>
      )}

      <details style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.6, marginTop: 8, paddingBottom: 16 }}>
        <summary style={{ cursor: "pointer" }}>How locations are flagged</summary>
        <div style={{ marginTop: 6 }}>
          A location (intersection or mid-block segment, as the City classifies it) is flagged if, within the last {win.nYears} years of data, it has any of:
          <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
            <li>Any collision involving a pedestrian or cyclist (VRU)</li>
            <li>Any fatal collision. The City's data does not separate major from minor injuries, so non-fatal injuries are shown but don't flag</li>
            <li>{IMPACT_THRESHOLD} or more head-on, angle or turning-movement collisions{counting === "each" ? " of any one type" : " in total"}</li>
            <li>{REAR_THRESHOLD} or more rear-end or sideswipe collisions{counting === "each" ? " of any one type" : " in total"}</li>
          </ul>
          Head-on is the City's "approaching" impact type. Click a location to see it on the map and its counts.
        </div>
      </details>
    </div>
  );
}

const linkBtn = {
  background: "none", border: "none", color: "var(--accent)", fontSize: 11, cursor: "pointer", fontFamily: FONT, padding: "2px 4px",
};

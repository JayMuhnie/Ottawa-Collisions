import { useMemo, useState } from "react";
import { injuryDataStatus } from "./utils.js";
import {
  screenLocations, DEFAULT_WINDOW_YEARS,
  IMPACT_GROUP, REAR_GROUP, IMPACT_THRESHOLD, REAR_THRESHOLD, SHORT_TYPE,
} from "./screening.js";

const PAGE = 60;
const FONT = "'Franklin Gothic Book', 'Franklin Gothic Medium', 'ITC Franklin Gothic', 'Arial Narrow', Arial, sans-serif";

const CRITERIA = [
  { id: "vru", short: "VRU", color: "var(--green)", title: "Any collision involving a pedestrian or cyclist" },
  { id: "severe", short: "Fatal/Major", color: "var(--red)", title: "Any fatal or major-injury collision (highest injury level, Max_Injury)" },
  { id: "impact", short: "Impact", color: "var(--orange)", title: `${IMPACT_THRESHOLD} or more head-on, angle or turning-movement collisions` },
  { id: "rear", short: "Rear/Side", color: "var(--yellow)", title: `${REAR_THRESHOLD} or more rear-end or sideswipe collisions` },
];

// [2019,2020,2021,2022,2024] -> "2019–2022, 2024"
function yearRuns(years) {
  const out = [];
  for (let i = 0; i < years.length; ) {
    let j = i;
    while (j + 1 < years.length && years[j + 1] === years[j] + 1) j++;
    out.push(j > i ? `${years[i]}–${years[j]}` : `${years[i]}`);
    i = j + 1;
  }
  return out.join(", ");
}
// [2023] -> "2023" · [2020, 2023] -> "2020 and 2023"
const yearList = (ys) => ys.length <= 1 ? ys.join("") : ys.slice(0, -1).join(", ") + " and " + ys[ys.length - 1];

function badgeText(c, result, counts) {
  if (!result.met) return c.short;
  if (c.id === "severe") return counts.fatal && counts.major ? `F${counts.fatal} · M${counts.major}` : counts.fatal ? `Fatal ${counts.fatal}` : `Major ${counts.major}`;
  if (c.id === "impact" || c.id === "rear") return `${SHORT_TYPE[result.label]} ${result.count}`;
  return `${c.short} ${result.count}`;
}

function Badge({ c, result, counts }) {
  const met = result.met;
  return (
    <span title={c.title} data-criterion={c.id} data-met={met ? "yes" : "no"} style={{
      flex: "1 1 0", minWidth: 0, textAlign: "center", fontSize: 10, padding: "3px 2px", borderRadius: 5,
      border: `1px solid ${met ? c.color : "var(--border)"}`,
      color: met ? c.color : "var(--text-dim)", fontWeight: met ? 700 : 400,
      opacity: met ? 1 : 0.6, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
    }}>{badgeText(c, result, counts)}</span>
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

function Detail({ loc }) {
  const c = loc.counts;
  const line = { display: "flex", justifyContent: "space-between" };
  return (
    <div style={{ fontSize: 11, color: "var(--text)", padding: "8px 2px 2px", display: "grid", gap: 3 }}>
      <div style={line}><span>Collisions in window</span><span>{c.total}{loc.outside > 0 ? ` (+${loc.outside} earlier)` : ""}</span></div>
      <div style={line}><span>Pedestrian · Cyclist</span><span>{c.ped} · {c.cyc}</span></div>
      <div style={line}><span>Fatal · Major injury</span><span>{c.fatal} · {c.major}</span></div>
      <div style={line}><span>Minor/minimal injury</span><span>{c.minor}</span></div>
      {c.injuryUnknown > 0 && <div style={line}><span>Injury, level unknown</span><span>{c.injuryUnknown}</span></div>}
      <div style={{ height: 1, background: "var(--border)", margin: "4px 0" }} />
      {IMPACT_GROUP.map(t => <TypeLine key={t} label={SHORT_TYPE[t]} count={c.types[t] || 0} threshold={IMPACT_THRESHOLD} />)}
      {REAR_GROUP.map(t => <TypeLine key={t} label={SHORT_TYPE[t]} count={c.types[t] || 0} threshold={REAR_THRESHOLD} />)}
    </div>
  );
}

function Row({ loc, wide = false, expanded, highlighted, onClick }) {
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
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-strong)", ...(wide ? { lineHeight: 1.3 } : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }) }} title={loc.name}>
            {loc.name}
          </span>
          <span style={{ fontSize: 10, color: "var(--text-dim)", flexShrink: 0 }}>
            {loc.midblock ? "mid-block · " : ""}{loc.counts.total} collision{loc.counts.total === 1 ? "" : "s"}
          </span>
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          {CRITERIA.map(c => <Badge key={c.id} c={c} result={loc.criteria[c.id]} counts={loc.counts} />)}
        </div>
      </button>
      {expanded && <Detail loc={loc} />}
    </div>
  );
}

// features: all collisions of the selection (not narrowed by the map filters)
// dataYears: every year that has data in the layer, or null if that could not be read
// The guideline this tab checks against, shown at the top of the tab and in the criteria note.
export const TIA_STANDARD = "City of Ottawa TIA Guidelines (2026)";
export const SCREENING_TITLE = "TIA Collision Screening";
export const TIA_STANDARD_SENTENCE = "City of Ottawa's Transportation Impact Assessment (TIA) Guidelines (2026)";

export default function ScreeningPanel({ wide = false, features, dataYears, filtersActive, onHighlightLocation, highlightGeoId }) {
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const [limit, setLimit] = useState(PAGE);

  const result = useMemo(
    () => screenLocations(features, { dataYears, windowYears: DEFAULT_WINDOW_YEARS }),
    [features, dataYears]
  );
  const { window: win, totals } = result;
  const injuryStatus = useMemo(() => injuryDataStatus(features), [features]);

  if (win.years.length === 0) {
    return <div style={{ fontSize: 12, color: "var(--text-dim)", padding: 12, textAlign: "center" }}>No dated collisions to screen.</div>;
  }

  const shown = showAll ? result.locations : result.locations.filter(l => l.flagged);
  const visible = shown.slice(0, limit);

  return (
    <div>
      {/* Title block: what this tab is, the guideline, the result, and the years it covers (kept compact) */}
      <div data-testid="screening-summary" style={{ background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px", marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: "var(--text-strong)", fontFamily: FONT, display: "flex", alignItems: "center", gap: 6 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="m9 14 2 2 4-4" />
            </svg>
            {SCREENING_TITLE}
          </h3>
          <span data-testid="screening-standard" style={{ fontSize: 11, color: "var(--text-dim)" }}>{TIA_STANDARD}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "8px 0 6px" }}>
          <div data-testid="screening-headline" style={{ display: "flex", alignItems: "baseline", gap: 6, fontFamily: FONT, flexShrink: 0 }}>
            <span style={{ fontSize: 20, fontWeight: 700, color: "var(--text-strong)", lineHeight: 1 }}>{totals.flagged}</span>{" "}
            <span style={{ fontSize: 12, color: "var(--text-dim)" }}>of {totals.locations} location{totals.locations === 1 ? "" : "s"} flagged</span>
          </div>
          <div role="img" aria-label={`${totals.flagged} of ${totals.locations} locations flagged`}
            style={{ flex: 1, minWidth: 40, height: 5, borderRadius: 3, background: "var(--surface-2)", overflow: "hidden" }}>
            <div data-testid="screening-bar" style={{ width: `${totals.locations ? (totals.flagged / totals.locations) * 100 : 0}%`, height: "100%", background: "var(--accent)" }} />
          </div>
        </div>
        <div data-testid="screening-years" style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
          Last {win.years.length} years of data: {yearRuns(win.years)}
          {win.skipped.length > 0 && (
            // wide panel: on the same line after a dot; normal panel: on its own line
            <span data-testid="screening-gap" style={{ display: wide ? "inline" : "block", color: "var(--orange)" }}>
              {wide ? " · " : ""}{yearList(win.skipped)} not published by the City
            </span>
          )}
          {win.short && (
            <span data-testid="screening-short" style={{ color: "var(--orange)" }}> · only {win.years.length} of {win.nYears} years exist</span>
          )}
        </div>
      </div>

      {features.length > 0 && (!injuryStatus.hasColumn || injuryStatus.unreadable.length > 0) && (
        <div data-testid="screening-injury-warning" style={{ fontSize: 11, color: "var(--orange)", lineHeight: 1.5, marginBottom: 8 }}>
          {!injuryStatus.hasColumn
            ? "No Max_Injury column was found in this data, so major injuries can't be identified and only fatal collisions can flag on severity."
            : `Max_Injury has values this app can't read: ${injuryStatus.unreadable.slice(0, 5).map(u => `"${u.value}" (${u.count})`).join(", ")}${injuryStatus.unreadable.length > 5 ? ", …" : ""}. Those collisions are counted by their classification only.`}
        </div>
      )}

      {(!win.fromLayer || filtersActive || totals.undated > 0) && (
        <div style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.6, marginBottom: 8 }}>
          {filtersActive && <div>Map filters don't apply here: these results use every year in the window, all severities and all collision types.</div>}
          {!win.fromLayer && <div>Which years the City has data for couldn't be checked, so the years are taken from this selection.</div>}
          {totals.undated > 0 && <div>{totals.undated} collision{totals.undated === 1 ? " has" : "s have"} no year and {totals.undated === 1 ? "is" : "are"} left out.</div>}
        </div>
      )}

      {visible.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--text-dim)", textAlign: "center", padding: "14px 8px" }}>
          {totals.locations === 0 ? `No collisions in ${yearRuns(win.years)} in this selection.` : "No locations meet any of the criteria."}
        </div>
      ) : (
        // Wide panel: two columns of cards, full location names
        <div data-testid="screening-list" style={wide ? { display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 8, alignItems: "start" } : undefined}>
          {visible.map(loc => (
            <Row key={loc.key} loc={loc} wide={wide} expanded={expanded === loc.key} highlighted={highlightGeoId === loc.key}
              onClick={() => { setExpanded(expanded === loc.key ? null : loc.key); onHighlightLocation?.(loc.key); }} />
          ))}
        </div>
      )}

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
        <summary style={{ cursor: "pointer" }}>TIA collision criteria: how locations are flagged</summary>
        <div style={{ marginTop: 6 }}>
          A location (intersection or mid-block segment, as the City classifies it) is flagged if, within the last {win.years.length} years of data, it has any of:
          <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
            <li>Any collision involving a pedestrian or cyclist (VRU)</li>
            <li>Any fatal or major-injury collision, from the highest injury level recorded for the collision (Max_Injury). Minor and minimal injuries are shown but don't flag</li>
            <li>{IMPACT_THRESHOLD} or more head-on, angle or turning-movement collisions of any one type</li>
            <li>{REAR_THRESHOLD} or more rear-end or sideswipe collisions of any one type</li>
          </ul>
          Head-on is the City's "approaching" impact type. These are the collision criteria in the {TIA_STANDARD_SENTENCE}. Click a location to see it on the map and its counts.
        </div>
      </details>
    </div>
  );
}

const linkBtn = {
  background: "none", border: "none", color: "var(--accent)", fontSize: 11, cursor: "pointer", fontFamily: FONT, padding: "2px 4px",
};

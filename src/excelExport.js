// Excel export. Every number in the summary tables and charts is a formula that counts rows of the raw data,
// so anyone can click a cell and see where it comes from:
//
//   Collisions sheet  the selected collisions, one row each, as an Excel Table named "Collisions", plus
//                     calculated columns (Severity, Collision Type, Location Type, ...) that are formulas
//   Lookups sheet     the rules those formulas use, one small table per raw field: every value that appears
//                     in the data and what the app makes of it. Editing a result there changes every table.
//   Summary           severity × type and the two location tables, all COUNTIFS on the Collisions table
//   Severity Patterns severity by collision type (with native charts) and serious-injury rate by lighting
//                     and weather, for all locations, intersections and mid-block, all COUNTIFS too
//
// Every formula is saved with the app's own result, so the file shows numbers even where nothing recalculates,
// and the tests recalculate the file in LibreOffice and check that every formula gives the app's number.
import { buildCrossTab, getTypes } from "./crossTab.js";
import { summaryTables, mostFrequentLabel, dataPeriodLabel, PED_CYC_NOTE } from "./reportTables.js";
import {
  getAllLocations, featureKey, namedLocationCount, saveBlobAs, ownLocationKey,
  severityLabel, injuryLevel, maxInjuryRaw, collisionSeverity, collisionTypeLabel, environmentCondition, isInjurySeverity,
} from "./utils.js";
import {
  LOCATION_TYPES, byLocationType, locationTypeOf, severityByType, SEVERITY_SEGMENTS, SERIOUS_NOTE, SERIOUS_SEGMENTS,
  lightWeatherGrid, LIGHT_ROWS, WEATHER_COLS, MIN_CELL_N, lightGroup, weatherGroup, segmentOf,
} from "./severityCharts.js";
import { addChartsToXlsx, fixPrintAreas, sheetRef } from "./xlsxCharts.js";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const BLUE = "FF0078C8";
const GREY_LINE = "FFBBBBBB";
const GREY_TEXT = "FF555555";
const ZERO_AS_DASH = '#,##0;-#,##0;"—"';

export const SEVERITY_SHEET = "Severity Patterns";
export const DATA_SHEET = "Collisions";
export const DATA_TABLE = "Collisions";
export const LOOKUP_SHEET = "Lookups";
export const BLANK = "(blank)";
export const NOT_IN_LOOKUPS = "(not in Lookups)";
export const NOT_INCLUDED = "Not included";

export function describeBoundary(boundary) {
  if (!boundary) return "No area selected";
  if (boundary.type === "radius") {
    return `Radius ${Math.round(boundary.radiusKm * 1000)} m around ${boundary.lat.toFixed(5)}, ${boundary.lng.toFixed(5)}`;
  }
  if (boundary.type === "polygon") return `Polygon with ${boundary.vertices.length} points`;
  if (boundary.type === "corridor") {
    const n = boundary.corridors.length;
    return `Corridor: ${n} line${n === 1 ? "" : "s"}, ${Math.round(boundary.widthM)} m wide`;
  }
  return "No area selected";
}

// Column order for the Collisions sheet: every property seen in any record, in first-seen order
export function dataColumns(features) {
  const keys = [], seen = new Set();
  features.forEach(f => Object.keys(f.properties || {}).forEach(k => { if (!seen.has(k)) { seen.add(k); keys.push(k); } }));
  return keys;
}

// Text stays text (so Geo_ID "0002250" keeps its leading zeros), numbers stay numbers,
// and millisecond timestamps in date fields become real Excel dates.
export function cellValue(key, v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && /date/i.test(key) && v > 1e11) return new Date(v);
  if (typeof v === "object" && !(v instanceof Date)) return JSON.stringify(v);
  return v;
}

const border = { top: { style: "thin", color: { argb: GREY_LINE } }, left: { style: "thin", color: { argb: GREY_LINE } },
  bottom: { style: "thin", color: { argb: GREY_LINE } }, right: { style: "thin", color: { argb: GREY_LINE } } };

function styleHeader(cell, { rotate = false } = {}) {
  cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BLUE } };
  cell.border = border;
  cell.alignment = rotate
    ? { textRotation: 90, vertical: "bottom", horizontal: "center", wrapText: true }
    : { vertical: "middle", horizontal: "center", wrapText: true };
}

// A formula cell value, saved with the app's result
const fx = (formula, result) => ({ formula, result: result ?? "" });
// A text literal inside a formula
const lit = (s) => `"${String(s).replace(/"/g, '""')}"`;
// Structured references: Collisions[Severity], and Collisions[[#This Row],[Severity]] for the same row
const colName = (name) => String(name).replace(/(['#[\]])/g, "'$1");
export const col = (name) => `${DATA_TABLE}[${colName(name)}]`;
const here = (name) => `${DATA_TABLE}[[#This Row],[${colName(name)}]]`;

// ── Which raw columns hold what (the same rules the app uses to read a record) ──
const findKey = (cols, exact, loose) => cols.find(k => exact.test(k)) || cols.find(k => loose.test(k)) || null;
export function fieldMap(cols) {
  const has = (k) => (cols.includes(k) ? k : null);
  return {
    classification: has("Classification_Of_Accident"),
    injury: cols.find(k => /^max_?injury$/i.test(k)) || null,
    impact: has("Initial_Impact_Type"),
    light: has("Light"),
    env: has("Environment_Condition"),
    env1: has("Environment_Condition_1"),
    location: has("Location"),
    geoId: has("Geo_ID"),
    ped: findKey(cols, /^num_?of_?pedestrians?$/i, /pedestrian/i),
    cyc: findKey(cols, /^num_?of_?(bicycles?|cyclists?)$/i, /bicycl|cyclist/i),
  };
}

// ── The calculated columns, in order. Each: name, the app's value for a record, and the Excel formula ──
// Lookup tables: every distinct raw value (as Excel compares text: ignoring case) and the app's result for it.
const LOOKUPS = [
  { table: "LkClassification", field: "classification", title: "Classification group (from Classification_Of_Accident)",
    app: (raw) => severityLabel(raw), note: "Fatal, Non-fatal Injury, Property Damage Only, Non-Reportable or Unknown." },
  { table: "LkInjury", field: "injury", title: "Injury level (from Max_Injury)",
    app: (raw) => injuryLevel(raw) ?? "unknown", note: "fatal, major, minor, minimal, none, or unknown (blank or unreadable)." },
  { table: "LkType", field: "impact", title: "Collision type (from Initial_Impact_Type)",
    app: (raw) => collisionTypeLabel(raw), note: "The collision type shown in the app." },
  { table: "LkLight", field: "light", title: "Lighting group (from Light)",
    app: (raw) => LIGHT_ROWS.find(r => r.id === lightGroup(raw))?.label ?? NOT_INCLUDED, note: `${NOT_INCLUDED} = left out of the lighting × weather table.` },
  { table: "LkWeather", field: "weather", title: "Weather group (from Environment_Condition)",
    app: (raw) => WEATHER_COLS.find(c => c.id === weatherGroup(raw))?.label ?? NOT_INCLUDED, note: `${NOT_INCLUDED} = left out of the lighting × weather table.` },
];

// Raw value of a lookup's field for a record (weather has two possible columns, like the app)
const rawOf = (lk, p, fm) => (lk.field === "weather" ? environmentCondition(p) : lk.field === "injury" ? maxInjuryRaw(p) : p[fm[lk.field]]);

function lookupRows(lk, features, fm) {
  const rows = [[BLANK, lk.app(null)]];
  const seen = new Set();
  for (const f of features) {
    const p = f.properties || {};
    const raw = rawOf(lk, p, fm);
    const v = cellValue(lk.field, raw);
    if (v === null) continue;
    const key = typeof v === "number" ? `n:${v}` : `s:${String(v).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push([v, lk.app(raw)]);
  }
  return rows;
}

// The formula that looks a row's raw value up in a lookup table (blank -> the "(blank)" row)
function lookupFormula(lk, fm) {
  let input;
  if (lk.field === "weather") {
    input = fm.env && fm.env1 ? `IF(${here(fm.env)}="",${here(fm.env1)},${here(fm.env)})` : fm.env ? here(fm.env) : fm.env1 ? here(fm.env1) : null;
  } else input = fm[lk.field] ? here(fm[lk.field]) : null;
  // Column references (LkType[Result]), not the bare table name: Excel shows #NAME? for a bare table name
  // written into a file, although LibreOffice accepts it.
  const find = (v) => `INDEX(${lk.table}[Result],MATCH(${v},${lk.table}[Value in data],0))`;
  const blank = find(lit(BLANK));
  if (!input) return blank;
  return `IF(${input}="",${blank},IFERROR(${find(input)},${lit(NOT_IN_LOOKUPS)}))`;
}

// The collision's map point as the service returned it (the geometry, separate from any Lat/Long fields)
export const GEOMETRY_COLUMNS = ["Point Longitude", "Point Latitude"];

export const CALC_COLUMNS = [
  "Classification Group", "Injury Level", "Severity", "Injury", "Serious", "Collision Type",
  "Location Type", "Location Key", "Pedestrian", "Cyclist", "Lighting Group", "Weather Group",
];

function calcColumns(fm) {
  const lk = Object.fromEntries(LOOKUPS.map(l => [l.field, l]));
  const sev = `IF(OR(${here("Injury Level")}="fatal",${here("Classification Group")}="Fatal"),"Fatal",`
    + `IF(${here("Injury Level")}="major","Major Injury",`
    + `IF(OR(${here("Injury Level")}="minor",${here("Injury Level")}="minimal"),"Minor/Minimal Injury",`
    + `IF(${here("Classification Group")}="Non-fatal Injury","Injury (level unknown)",${here("Classification Group")}))))`;
  const yn = (cond) => `IF(${cond},"Y","N")`;
  const L = fm.location ? here(fm.location) : '""', G = fm.geoId ? here(fm.geoId) : '""';
  const count = (k) => (k ? yn(`IFERROR(VALUE(${here(k)}),0)>0`) : '"N"');
  return {
    "Classification Group": { formula: lookupFormula(lk.classification, fm), app: (p) => severityLabel(p.Classification_Of_Accident) },
    "Injury Level": { formula: lookupFormula(lk.injury, fm), app: (p) => injuryLevel(maxInjuryRaw(p)) ?? "unknown" },
    "Severity": { formula: sev, app: (p) => collisionSeverity(p) },
    "Injury": { formula: yn(`OR(${["Fatal", "Major Injury", "Minor/Minimal Injury", "Injury (level unknown)"].map(s => `${here("Severity")}=${lit(s)}`).join(",")})`),
      app: (p) => (isInjurySeverity(collisionSeverity(p)) ? "Y" : "N") },
    "Serious": { formula: yn(`OR(${here("Severity")}="Fatal",${here("Severity")}="Major Injury")`),
      app: (p) => (SERIOUS_SEGMENTS.includes(segmentOf(p)) ? "Y" : "N") },
    "Collision Type": { formula: lookupFormula(lk.impact, fm), app: (p) => collisionTypeLabel(p.Initial_Impact_Type) },
    "Location Type": {
      formula: `IF(AND(${L}="",${G}=""),"",IF(OR(ISNUMBER(SEARCH(" btwn ",${L})),LEFT(${G},2)="__"),"Mid-block","Intersection"))`,
      app: (p) => ({ intersection: "Intersection", midblock: "Mid-block" })[locationTypeOf(p)] ?? "" },
    "Location Key": {
      formula: `IF(${G}<>"","gid:"&${G},IF(${L}<>"","loc:"&${L},${here("Nearby Location")}&""))`,
      app: (p, nearby) => ownLocationKey(p) ?? nearby ?? "" },
    "Pedestrian": { formula: count(fm.ped), app: (p) => (fm.ped && parseInt(p[fm.ped]) > 0 ? "Y" : "N") },
    "Cyclist": { formula: count(fm.cyc), app: (p) => (fm.cyc && parseInt(p[fm.cyc]) > 0 ? "Y" : "N") },
    "Lighting Group": { formula: lookupFormula(lk.light, fm), app: (p) => lk.light.app(p.Light) },
    "Weather Group": { formula: lookupFormula(lk.weather, fm), app: (p) => lk.weather.app(environmentCondition(p)) },
  };
}

// ── Workbook ─────────────────────────────────────────────────────────
export async function buildWorkbook({ features, outOfAreaKeys = new Set(), boundary = null, generated = new Date() }) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ottawa Collision Explorer";
  wb.created = generated;
  wb.calcProperties = { fullCalcOnLoad: true };            // Excel recalculates every formula when the file opens

  const cols = dataColumns(features);
  const fm = fieldMap(cols);
  const locations = getAllLocations(features);

  // Sheets in reading order (filled below, data first so the formulas have something to point at)
  const wsSummary = wb.addWorksheet("Summary", { views: [{ showGridLines: false }] });
  const wsSev = wb.addWorksheet(SEVERITY_SHEET, { views: [{ showGridLines: false }] });
  const wsData = wb.addWorksheet(DATA_SHEET);
  const wsLk = wb.addWorksheet(LOOKUP_SHEET, { views: [{ showGridLines: false }] });

  addLookupSheet(wsLk, features, fm);
  addDataSheet(wsData, features, cols, fm, outOfAreaKeys, locations);
  addSummarySheet(wsSummary, features, boundary, generated, locations);
  wb.pendingCharts = addSeveritySheet(wsSev, features);
  return wb;
}

function addLookupSheet(ws, features, fm) {
  ws.getColumn(1).width = 44; ws.getColumn(2).width = 26;
  [3, 4, 5].forEach(c => { ws.getColumn(c).width = 24; });        // room for the explanation lines when printed
  let r = 1;
  const line = (text, font) => { const c = ws.getCell(r, 1); c.value = text; c.font = font; c.alignment = { wrapText: false }; r++; };
  line("Lookups: how each raw value is read", { bold: true, size: 14 });
  line("Every value of these fields that appears in the Collisions sheet, and what the app makes of it. The calculated", { color: { argb: GREY_TEXT } });
  line("columns on the Collisions sheet look values up here (INDEX/MATCH on these tables), and every summary table counts those columns. Change a", { color: { argb: GREY_TEXT } });
  line(`Result and the whole workbook follows. "${BLANK}" is used for an empty cell; a value missing from a table shows as "${NOT_IN_LOOKUPS}".`, { color: { argb: GREY_TEXT } });
  line("To move a value to another group, use a result the tables already use (e.g. change freezing rain to Rain). A new label", { color: { argb: GREY_TEXT } });
  line("has no row or column of its own in the summary tables, so those collisions would drop out of them (the totals would show it).", { color: { argb: GREY_TEXT } });
  r++;
  line("Severity (Collisions sheet) combines two lookups, worst first: Fatal if the injury level or the classification is fatal;", { color: { argb: GREY_TEXT } });
  line("then Major Injury, then Minor/Minimal Injury from the injury level; then Injury (level unknown) if classified as an injury;", { color: { argb: GREY_TEXT } });
  line("otherwise the classification group. Serious = Fatal or Major Injury. Injury = any severity where someone was hurt.", { color: { argb: GREY_TEXT } });
  line("Location Type: Mid-block if the location name contains \" btwn \" or the Geo_ID starts with \"__\"; otherwise Intersection.", { color: { argb: GREY_TEXT } });
  line("Location Key: the Geo_ID, else the location name, else the Nearby Location the app matched (within 30 m).", { color: { argb: GREY_TEXT } });
  r++;
  for (const lk of LOOKUPS) {
    ws.getCell(r, 1).value = lk.title; ws.getCell(r, 1).font = { bold: true, size: 12 }; r++;
    ws.getCell(r, 1).value = lk.note; ws.getCell(r, 1).font = { italic: true, size: 9, color: { argb: GREY_TEXT } }; r++;
    const rows = lookupRows(lk, features, fm);
    ws.addTable({ name: lk.table, ref: `A${r}`, headerRow: true, style: { theme: "TableStyleLight9", showRowStripes: true },
      columns: [{ name: "Value in data", filterButton: false }, { name: "Result", filterButton: false }], rows });
    r += rows.length + 3;
  }
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printArea: `A1:E${r}` };
}

function addDataSheet(ws, features, cols, fm, outOfAreaKeys, locations) {
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  // Unnamed collisions the app matched to a nearby location (within 30 m): which one
  const nearby = new Map();
  locations.forEach(loc => loc.features.forEach(f => { if (!ownLocationKey(f.properties || {})) nearby.set(featureKey(f), loc.key); }));

  const calc = calcColumns(fm);
  const fixed = [...GEOMETRY_COLUMNS, "Outside Selection", "Nearby Location"];
  const header = [...cols, ...fixed, ...CALC_COLUMNS];
  const rows = features.map(f => {
    const p = f.properties || {};
    const near = nearby.get(featureKey(f)) ?? null;
    const c = f.geometry?.coordinates;
    return [
      ...cols.map(k => cellValue(k, p[k])),
      Array.isArray(c) && Number.isFinite(c[0]) ? c[0] : null,
      Array.isArray(c) && Number.isFinite(c[1]) ? c[1] : null,
      outOfAreaKeys.has(featureKey(f)) ? "Yes" : null,
      near,
      ...CALC_COLUMNS.map(name => fx(calc[name].formula, calc[name].app(p, near))),
    ];
  });
  ws.addTable({ name: DATA_TABLE, ref: "A1", headerRow: true, style: { theme: "TableStyleLight9", showRowStripes: true },
    columns: header.map(name => ({ name, filterButton: true })), rows });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  // Calculated columns: a darker header, so they read as "worked out", not raw City data
  const firstCalc = cols.length + fixed.length + 1;
  for (let c = 1; c <= header.length; c++) {
    if (c >= firstCalc) {
      const h = ws.getCell(1, c);
      h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    }
    let w = String(header[c - 1]).length;
    for (let k = 0; k < Math.min(features.length, 200); k++) {
      const v = rows[k][c - 1];
      const s = v && typeof v === "object" && !(v instanceof Date) ? String(v.result) : v;
      if (s != null) w = Math.max(w, s instanceof Date ? 11 : String(s).length);
    }
    ws.getColumn(c).width = Math.min(Math.max(w + 2, 8), 40);
  }
  cols.forEach((k, i) => { if (/date/i.test(k)) ws.getColumn(i + 1).numFmt = "yyyy-mm-dd"; });
}

function addSummarySheet(ws, features, boundary, generated, locations) {
  const types = getTypes(features);
  const ct = buildCrossTab(features, types);
  const tables = summaryTables(locations);
  const nCols = types.length + 4;                         // severity + types + ped + cyc + total + %
  const lastCol = nCols + 1;

  ws.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } };
  ws.getColumn(1).width = 46;
  for (let c = 2; c <= Math.max(lastCol, 9); c++) ws.getColumn(c).width = 11;

  let r = 1;
  ws.getCell(r, 1).value = "City of Ottawa Collisions (Open Data)";
  ws.getCell(r, 1).font = { bold: true, size: 14 }; r++;
  ws.getCell(r, 1).value = "Collision Summary Report"; ws.getCell(r, 1).font = { bold: true, size: 12 }; r++;
  const meta = [
    ["Generated", generated.toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" })],
    ["Data period", dataPeriodLabel(features)],
    ["Selection", describeBoundary(boundary)],
    ["Collisions", `${features.length} across ${namedLocationCount(features)} named locations`],
  ];
  meta.forEach(([k, v]) => { ws.getCell(r, 1).value = `${k}: ${v}`; ws.getCell(r, 1).font = { color: { argb: GREY_TEXT } }; r++; });
  ws.getCell(r, 1).value = "Every number below is a formula on the Collisions sheet (see the Lookups sheet for the rules).";
  ws.getCell(r, 1).font = { italic: true, size: 9, color: { argb: GREY_TEXT } };
  r += 2;

  const sectionTitle = (text) => { ws.getCell(r, 1).value = text; ws.getCell(r, 1).font = { bold: true, size: 12 }; r++; };
  const numCell = (row, c, value, { bold = false, pct = false, italic = false } = {}) => {
    const cell = ws.getCell(row, c);
    cell.value = value; cell.border = border;
    cell.numFmt = pct ? "0%" : ZERO_AS_DASH;
    cell.alignment = { horizontal: "center" };
    cell.font = { bold, italic, color: italic ? { argb: GREY_TEXT } : undefined };
    return cell;
  };
  const labelCell = (row, text, { bold = false, italic = false } = {}) => {
    const c = ws.getCell(row, 1); c.value = text; c.border = border;
    c.font = { bold, italic, color: italic ? { argb: GREY_TEXT } : undefined };
  };
  const frac = (n, d) => (d ? n / d : 0);
  const A = (c, row, absCol = false, absRow = false) => `${absCol ? "$" : ""}${letter(c)}${absRow ? "$" : ""}${row}`;

  // ── Table 1: severity × type ──
  sectionTitle("All Locations — Summary");
  const head = ["Severity", ...types, "Pedestrian", "Cyclist", "Total", "% of Total"];
  const hr = r;
  head.forEach((h, i) => { const c = ws.getCell(r, i + 1); c.value = h; styleHeader(c, { rotate: i > 0 && i <= types.length + 2 }); });
  ws.getCell(r, 1).alignment = { vertical: "bottom", horizontal: "left" };
  ws.getRow(r).height = 125; r++;
  const cPed = 2 + types.length, cCyc = 3 + types.length, cTot = 4 + types.length, cPct = 5 + types.length;
  const totalRow = r + ct.rows.length;
  const grandRef = A(cTot, totalRow, true, true);

  ct.rows.forEach(row => {
    const sevRef = A(1, r, true);
    labelCell(r, row.sev, { bold: true });
    types.forEach((t, i) => numCell(r, 2 + i, fx(`COUNTIFS(${col("Severity")},${sevRef},${col("Collision Type")},${A(2 + i, hr, false, true)})`, row.counts[t] || 0)));
    numCell(r, cPed, fx(`COUNTIFS(${col("Severity")},${sevRef},${col("Pedestrian")},"Y")`, row.ped));
    numCell(r, cCyc, fx(`COUNTIFS(${col("Severity")},${sevRef},${col("Cyclist")},"Y")`, row.cyc));
    numCell(r, cTot, fx(`COUNTIFS(${col("Severity")},${sevRef})`, row.total), { bold: true });
    numCell(r, cPct, fx(`IFERROR(${A(cTot, r)}/${grandRef},0)`, frac(row.total, ct.grand)), { pct: true, italic: true });
    r++;
  });
  labelCell(r, "Total", { bold: true });
  types.forEach((t, i) => numCell(r, 2 + i, fx(`COUNTIFS(${col("Collision Type")},${A(2 + i, hr, false, true)})`, ct.totals.counts[t] || 0), { bold: true }));
  numCell(r, cPed, fx(`COUNTIFS(${col("Pedestrian")},"Y")`, ct.totals.ped), { bold: true });
  numCell(r, cCyc, fx(`COUNTIFS(${col("Cyclist")},"Y")`, ct.totals.cyc), { bold: true });
  numCell(r, cTot, fx(`ROWS(${col("Severity")})`, ct.grand), { bold: true });
  numCell(r, cPct, fx(`IF(${grandRef}>0,1,0)`, ct.grand ? 1 : 0), { pct: true, italic: true });
  r++;
  labelCell(r, "% of Total", { italic: true });
  types.forEach((t, i) => numCell(r, 2 + i, fx(`IFERROR(${A(2 + i, totalRow)}/${grandRef},0)`, frac(ct.totals.counts[t] || 0, ct.grand)), { pct: true, italic: true }));
  numCell(r, cPed, fx(`IFERROR(${A(cPed, totalRow)}/${grandRef},0)`, frac(ct.totals.ped, ct.grand)), { pct: true, italic: true });
  numCell(r, cCyc, fx(`IFERROR(${A(cCyc, totalRow)}/${grandRef},0)`, frac(ct.totals.cyc, ct.grand)), { pct: true, italic: true });
  numCell(r, cTot, null, { italic: true }); numCell(r, cPct, null, { italic: true });
  r += 2;

  // ── Tables 2 & 3: one row per location (identical layout) ──
  // Columns: A name | B collisions | C % injury | D ped | E cyc | F:I most frequent type, then, past the printed
  // area: the location key and one count per type (what the formulas count; kept out of the printout)
  const printCols = Math.max(lastCol, 9);
  const KEY_COL = printCols + 2, TYPE_COL0 = printCols + 3;
  ws.getColumn(KEY_COL).width = 22;
  const known = types.filter(t => t !== "Unknown");
  const unknownCol = types.includes("Unknown") ? TYPE_COL0 + types.indexOf("Unknown") : null;
  const locTable = (rows, firstHeader, title) => {
    if (!rows.length) return;
    sectionTitle(title);
    const heads = [firstHeader, "Collisions", "% Causing Injury", "Collisions with Pedestrians", "Collisions with Cyclists", "Most Frequent Type"];
    const h = r;
    heads.forEach((t, i) => { const c = ws.getCell(r, i + 1); c.value = t; styleHeader(c); });
    ws.mergeCells(r, 6, r, 9);
    for (let c = 7; c <= 9; c++) styleHeader(ws.getCell(r, c));
    ws.getCell(r, 1).alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    const kh = ws.getCell(r, KEY_COL); kh.value = "Location key"; styleHeader(kh);
    types.forEach((t, i) => { const c = ws.getCell(r, TYPE_COL0 + i); c.value = t; styleHeader(c, { rotate: true }); });
    ws.getRow(r).height = 90; r++;
    const byKey = new Map(locations.map(l => [l.key, l]));
    rows.forEach(row => {
      const key = A(KEY_COL, r, true);
      const loc = byKey.get(row.key);
      const typeCounts = {};
      loc.features.forEach(f => { const t = collisionTypeLabel((f.properties || {}).Initial_Impact_Type); typeCounts[t] = (typeCounts[t] || 0) + 1; });
      const typeText = mostFrequentLabel(row);
      const a = ws.getCell(r, 1); a.value = row.name; a.border = border; a.font = { bold: true }; a.alignment = { wrapText: true, vertical: "middle" };
      const tot = A(2, r, true);
      [[2, `COUNTIFS(${col("Location Key")},${key})`, row.total, false],
       [3, `IFERROR(COUNTIFS(${col("Location Key")},${key},${col("Injury")},"Y")/${tot},0)`, frac(row.injury, row.total), true],
       [4, `COUNTIFS(${col("Location Key")},${key},${col("Pedestrian")},"Y")`, row.ped, false],
       [5, `COUNTIFS(${col("Location Key")},${key},${col("Cyclist")},"Y")`, row.cyc, false]].forEach(([c, f, v, pct]) => {
        const cell = numCell(r, c, fx(f, v), { pct }); cell.alignment = { horizontal: "center", vertical: "middle" };
      });
      // Most frequent type: the known type(s) with the highest count, ties listed in column order (A to Z),
      // "Unknown" only if no type is known; with its share of the location's collisions. Built with IF and & only
      // (no TEXTJOIN, no array formula) so it works in every Excel version.
      const kRange = known.length ? `${A(TYPE_COL0, r, true)}:${A(TYPE_COL0 + known.length - 1, r, true)}` : null;
      const uRef = unknownCol ? A(unknownCol, r, true) : "0";
      const share = (n) => `" ("&ROUND(${n}/${tot}*100,0)&"%)"`;
      const ties = known.map((_, i) => `IF(${A(TYPE_COL0 + i, r, true)}=MAX(${kRange}),", "&${A(TYPE_COL0 + i, h, true, true)},"")`).join("&");
      const mf = kRange
        ? `IF(${tot}=0,"—",IF(MAX(${kRange})>0,MID(${ties},3,999)&${share(`MAX(${kRange})`)},"Unknown"&${share(uRef)}))`
        : `IF(${tot}=0,"—","Unknown"&${share(uRef)})`;
      const fcell = ws.getCell(r, 6);
      fcell.value = fx(mf, typeText);
      fcell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      ws.mergeCells(r, 6, r, 9);
      for (let c = 6; c <= 9; c++) ws.getCell(r, c).border = border;
      const kc = ws.getCell(r, KEY_COL); kc.value = row.key; kc.border = border; kc.font = { size: 9, color: { argb: GREY_TEXT } };
      types.forEach((t, i) => {
        const c = numCell(r, TYPE_COL0 + i, fx(`COUNTIFS(${col("Location Key")},${key},${col("Collision Type")},${A(TYPE_COL0 + i, h, false, true)})`, typeCounts[t] || 0));
        c.font = { size: 9, color: { argb: GREY_TEXT } };
      });
      const lines = Math.max(Math.ceil(row.name.length / 44), Math.ceil(typeText.length / 40), 1);
      ws.getRow(r).height = Math.max(16, lines * 15);
      r++;
    });
    const note = ws.getCell(r, 1); note.value = PED_CYC_NOTE; note.font = { italic: true, size: 9, color: { argb: GREY_TEXT } };
    note.alignment = { wrapText: true, vertical: "top" };
    ws.mergeCells(r, 1, r, 9); ws.getRow(r).height = 28;
    r += 2;
  };
  locTable(tables.intersections, "Intersection", "Summary of Collision Locations and Injury Causing Collisions");
  locTable(tables.midblocks, "Mid-Block Location", "Summary of Mid-Block Collisions and Injury Causing Collisions");
  ws.pageSetup.printArea = `A1:${letter(printCols)}${Math.max(r, 1)}`;
}

// 1-based column number -> letters
export function letter(n) {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// ── Severity Patterns sheet ──────────────────────────────────────────
// For All, Intersections and Mid-block: a severity-by-type table with a native 100% stacked bar chart beside it
// (drawn from the table's cells, so it can be edited in Excel), and the lighting × weather serious-injury rates
// with an Excel colour scale (conditional formatting, so it recolours if a value changes).
// Returns the charts for addChartsToXlsx.
const CHART_COLS = 8;                 // the chart sits in the 8 columns right of the type table
const LOC_TYPE_TEXT = { intersection: "Intersection", midblock: "Mid-block" };
export const MIN_N_CELL = "$B$5";     // the "minimum collisions for a rate" setting on the Severity Patterns sheet

export function addSeveritySheet(ws, features) {
  const sheet = ws.name;
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  ws.getColumn(1).width = 24;
  const charts = [];
  let r = 1;
  const t = (text, font) => { const c = ws.getCell(r, 1); c.value = text; c.font = font; r++; };
  t("Severity Patterns", { bold: true, size: 14 });
  t(SERIOUS_NOTE, { italic: true, size: 9, color: { argb: GREY_TEXT } });
  t("Every number is a formula on the Collisions sheet. The charts are ordinary Excel charts that read the tables beside them.", { italic: true, size: 9, color: { argb: GREY_TEXT } });
  r++;
  // r = 5: the minimum number of collisions for a rate, used by every lighting × weather table (change it here)
  ws.getCell(r, 1).value = "Minimum collisions for a rate"; ws.getCell(r, 1).font = { bold: true };
  const minCell = ws.getCell(r, 2); minCell.value = MIN_CELL_N; minCell.font = { bold: true }; minCell.border = border; minCell.alignment = { horizontal: "center" };
  r += 2;

  const segs = SEVERITY_SEGMENTS;          // table column order: worst first, like the report
  const typeHead = ["Collision type", ...segs.map(s => s.label), "Total", "Serious", "% Serious"];
  const nTypeCols = typeHead.length;
  for (let c = 2; c <= Math.max(nTypeCols, 6) + CHART_COLS + 1; c++) ws.getColumn(c).width = 12;
  ws.getColumn(7).width = 14;                                       // also the row labels of the n table

  let blocks = 0;
  for (const lt of LOCATION_TYPES) {
    const fs = byLocationType(features, lt.id);
    if (!fs.length) continue;
    if (blocks++) ws.getRow(r - 1).addPageBreak();                  // each block starts a printed page
    const crit = lt.id === "all" ? "" : `,${col("Location Type")},${lit(LOC_TYPE_TEXT[lt.id])}`;
    const blockCount = lt.id === "all" ? `ROWS(${col("Severity")})` : `COUNTIFS(${col("Location Type")},${lit(LOC_TYPE_TEXT[lt.id])})`;
    ws.getCell(r, 1).value = lt.id === "all" ? "All locations" : lt.label;
    ws.getCell(r, 1).font = { bold: true, size: 13, color: { argb: BLUE } };
    ws.getCell(r, 2).value = fx(`${blockCount}&" collisions"`, `${fs.length} collisions`);
    ws.getCell(r, 2).font = { color: { argb: GREY_TEXT } };
    r += 2;

    // Severity by collision type
    ws.getCell(r, 1).value = "Severity by collision type"; ws.getCell(r, 1).font = { bold: true, size: 11 }; r++;
    const headRow = r;
    typeHead.forEach((h, i) => { const c = ws.getCell(r, i + 1); c.value = h; styleHeader(c); });
    ws.getCell(r, 1).alignment = { vertical: "middle", horizontal: "left" };
    ws.getRow(r).height = 44; r++;
    const rows = severityByType(fs);
    const first = r;
    const cTot = 2 + segs.length, cSer = 3 + segs.length, cPct = 4 + segs.length;
    rows.forEach(row => {
      const typeRef = `$A${r}`;
      const a = ws.getCell(r, 1); a.value = row.type; a.border = border; a.font = { bold: true };
      segs.forEach((s, i) => {
        const c = ws.getCell(r, 2 + i);
        c.value = s.id === "other"
          // anything not in the five named severities (Non-Reportable, Unknown, ...)
          ? fx(`${letter(cTot)}${r}-SUM(${letter(2)}${r}:${letter(1 + segs.length - 1)}${r})`, row.counts[s.id])
          : fx(`COUNTIFS(${col("Collision Type")},${typeRef},${col("Severity")},${lit(s.of[0])}${crit})`, row.counts[s.id]);
        c.border = border; c.numFmt = ZERO_AS_DASH; c.alignment = { horizontal: "center" };
      });
      const tot = ws.getCell(r, cTot); tot.value = fx(`COUNTIFS(${col("Collision Type")},${typeRef}${crit})`, row.n);
      tot.border = border; tot.font = { bold: true }; tot.alignment = { horizontal: "center" };
      const iF = 2 + segs.findIndex(s => s.id === "fatal"), iM = 2 + segs.findIndex(s => s.id === "major");
      const ser = ws.getCell(r, cSer); ser.value = fx(`${letter(iF)}${r}+${letter(iM)}${r}`, row.serious);
      ser.border = border; ser.numFmt = ZERO_AS_DASH; ser.alignment = { horizontal: "center" };
      const pc = ws.getCell(r, cPct); pc.value = fx(`IFERROR(${letter(cSer)}${r}/${letter(cTot)}${r},0)`, row.seriousRate);
      pc.border = border; pc.numFmt = "0.0%"; pc.alignment = { horizontal: "center" };
      pc.font = { bold: true, color: { argb: row.serious ? "FFC0392B" : GREY_TEXT } };
      r++;
    });
    const last = r - 1;

    // Chart: one series per severity present, least severe first so the worst is at the right end of each bar
    const present = [...segs].reverse().filter(s => rows.some(x => x.counts[s.id] > 0));
    const chartCol = nTypeCols + 2;                                  // one empty column, then the chart
    const chartEnd = headRow + Math.max(12, Math.round(rows.length * 1.6) + 7);   // taller for more types
    charts.push({
      sheet,
      anchor: { from: { col: chartCol - 1, row: headRow - 2 }, to: { col: chartCol - 1 + CHART_COLS, row: chartEnd } },
      chart: {
        title: `Severity by collision type (${lt.id === "all" ? "all locations" : lt.label.toLowerCase()})`,
        categories: { ref: sheetRef(sheet, 1, first, 1, last), values: rows.map(x => x.type) },
        series: present.map(s => {
          const c = 2 + segs.indexOf(s);
          return { name: { ref: sheetRef(sheet, c, headRow), value: s.label },
            values: { ref: sheetRef(sheet, c, first, c, last), values: rows.map(x => x.counts[s.id]) },
            color: s.color.replace("#", "").toUpperCase() };
        }),
      },
    });
    r = Math.max(r + 2, chartEnd + 2);

    // Lighting × weather: serious-injury rate (coloured, columns A-E) and the number of collisions behind each (G-K)
    const g = lightWeatherGrid(fs);
    ws.getCell(r, 1).value = "Serious-injury rate by lighting and weather"; ws.getCell(r, 1).font = { bold: true, size: 11 };
    ws.getCell(r, 7).value = "Collisions (n)"; ws.getCell(r, 7).font = { bold: true, size: 11 };
    r++;
    const gh = r;
    ["Lighting", ...WEATHER_COLS.map(c => c.label)].forEach((h, i) => {
      const a = ws.getCell(r, 1 + i); a.value = h; styleHeader(a);
      const b = ws.getCell(r, 7 + i); b.value = h; styleHeader(b);
    });
    ws.getCell(r, 1).alignment = ws.getCell(r, 7).alignment = { vertical: "middle", horizontal: "left" };
    r++;
    const gridFirst = r;
    LIGHT_ROWS.forEach(lr => {
      [1, 7].forEach(c0 => { const a = ws.getCell(r, c0); a.value = lr.label; a.border = border; a.font = { bold: true }; });
      WEATHER_COLS.forEach((wc, i) => {
        const cell = g.cells[lr.id][wc.id];
        const nRef = `${letter(8 + i)}${r}`;
        const b = ws.getCell(r, 8 + i);
        b.value = fx(`COUNTIFS(${col("Lighting Group")},$G${r},${col("Weather Group")},${letter(8 + i)}$${gh}${crit})`, cell.n);
        b.border = border; b.numFmt = ZERO_AS_DASH; b.alignment = { horizontal: "center" };
        const a = ws.getCell(r, 2 + i);
        a.value = fx(`IF(${nRef}<${MIN_N_CELL},"–",COUNTIFS(${col("Lighting Group")},$A${r},${col("Weather Group")},${letter(2 + i)}$${gh},${col("Serious")},"Y"${crit})/${nRef})`,
          cell.rate == null ? "–" : cell.rate);
        a.numFmt = "0.0%"; a.border = border; a.alignment = { horizontal: "center" };
      });
      r++;
    });
    // Excel colour scale: pale yellow at 0% to red at the highest rate (text cells "–" are left uncoloured)
    ws.addConditionalFormatting({
      ref: `B${gridFirst}:${letter(1 + WEATHER_COLS.length)}${r - 1}`,
      rules: [{ type: "colorScale", priority: 1,
        cfvo: [{ type: "num", value: 0 }, { type: "percent", value: 50 }, { type: "max" }],
        color: [{ argb: "FFFFFFB2" }, { argb: "FFFD8D3C" }, { argb: "FFE31A1C" }] }],
    });
    // Note, with the number left out worked out from the tables
    const leftF = `(${blockCount}-SUM(H${gridFirst}:${letter(7 + WEATHER_COLS.length)}${r - 1}))`;
    const nt = ws.getCell(r, 1);
    const appNote = `"–" = fewer than ${MIN_CELL_N} collisions, too few for a rate.`
      + (g.left ? ` ${g.left} collision${g.left === 1 ? "" : "s"} with unknown or "other" lighting, or unknown weather, not included.` : "")
      + " The City's data has no street-lighting detail, so dark is one row.";
    nt.value = fx(`"""–"" = fewer than "&${MIN_N_CELL}&" collisions, too few for a rate."`
      + `&IF(${leftF}>0," "&${leftF}&IF(${leftF}=1," collision"," collisions")&" with unknown or ""other"" lighting, or unknown weather, not included.","")`
      + `&" The City's data has no street-lighting detail, so dark is one row."`, appNote);
    nt.font = { italic: true, size: 9, color: { argb: GREY_TEXT } };
    r += 3;
  }
  return charts;
}

// The finished file: ExcelJS's workbook plus the native charts it cannot write itself
export async function workbookBuffer(opts) {
  const wb = await buildWorkbook(opts);
  const buffer = await wb.xlsx.writeBuffer();
  const JSZip = (await import("jszip")).default;
  return fixPrintAreas(await addChartsToXlsx(buffer, wb.pendingCharts || [], JSZip), JSZip);
}

export async function exportToExcel(opts, filename) {
  if (!opts.features.length) return "cancelled";
  const buffer = await workbookBuffer(opts);
  const name = filename || `ottawa-collisions-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return saveBlobAs(new Blob([buffer], { type: XLSX_MIME }), name, { mime: XLSX_MIME, ext: ".xlsx", description: "Excel workbook" });
}

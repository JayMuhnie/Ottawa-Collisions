// Excel export: a "Summary" sheet with the report's tables and a "Collisions" sheet with every row.
// Everything is computed from the same functions the report uses (crossTab.js / reportTables.js).
import { buildCrossTab, getTypes } from "./crossTab.js";
import { summaryTables, mostFrequentLabel, dataPeriodLabel, PED_CYC_NOTE } from "./reportTables.js";
import { getAllLocations, featureKey, namedLocationCount, saveBlobAs } from "./utils.js";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const BLUE = "FF0078C8";
const GREY_LINE = "FFBBBBBB";
const ZERO_AS_DASH = '#,##0;-#,##0;"—"';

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

export async function buildWorkbook({ features, outOfAreaKeys = new Set(), boundary = null, generated = new Date() }) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ottawa Collisions Dashboard";
  wb.created = generated;

  // ═══ Summary sheet ═══
  const ws = wb.addWorksheet("Summary", { views: [{ showGridLines: false }] });
  const locations = getAllLocations(features);
  const types = getTypes(features);
  const ct = buildCrossTab(features, types);
  const tables = summaryTables(locations);
  const nCols = types.length + 4;                         // severity + types + ped + cyc + total + %
  const lastCol = nCols + 1;

  // Printing from Excel: fit every column on one portrait page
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
  meta.forEach(([k, v]) => { ws.getCell(r, 1).value = `${k}: ${v}`; ws.getCell(r, 1).font = { color: { argb: "FF555555" } }; r++; });
  r++;

  const sectionTitle = (text) => { ws.getCell(r, 1).value = text; ws.getCell(r, 1).font = { bold: true, size: 12 }; r++; };

  // ── Table 1: severity × type ──
  sectionTitle("All Locations — Summary");
  const head = ["Severity", ...types, "Pedestrian", "Cyclist", "Total", "% of Total"];
  head.forEach((h, i) => { const c = ws.getCell(r, i + 1); c.value = h; styleHeader(c, { rotate: i > 0 && i <= types.length + 2 }); });
  ws.getCell(r, 1).alignment = { vertical: "bottom", horizontal: "left" };
  ws.getRow(r).height = 125; r++;

  const numCell = (row, col, value, { bold = false, pct = false, italic = false } = {}) => {
    const c = ws.getCell(row, col);
    c.value = value; c.border = border;
    c.numFmt = pct ? "0%" : ZERO_AS_DASH;
    c.alignment = { horizontal: "center" };
    c.font = { bold, italic, color: italic ? { argb: "FF555555" } : undefined };
    return c;
  };
  const labelCell = (row, text, { bold = false, italic = false } = {}) => {
    const c = ws.getCell(row, 1); c.value = text; c.border = border;
    c.font = { bold, italic, color: italic ? { argb: "FF555555" } : undefined };
  };
  const frac = (n, d) => (d ? n / d : 0);

  ct.rows.forEach(row => {
    labelCell(r, row.sev, { bold: true });
    types.forEach((t, i) => numCell(r, 2 + i, row.counts[t] || 0));
    numCell(r, 2 + types.length, row.ped);
    numCell(r, 3 + types.length, row.cyc);
    numCell(r, 4 + types.length, row.total, { bold: true });
    numCell(r, 5 + types.length, frac(row.total, ct.grand), { pct: true, italic: true });
    r++;
  });
  labelCell(r, "Total", { bold: true });
  types.forEach((t, i) => numCell(r, 2 + i, ct.totals.counts[t] || 0, { bold: true }));
  numCell(r, 2 + types.length, ct.totals.ped, { bold: true });
  numCell(r, 3 + types.length, ct.totals.cyc, { bold: true });
  numCell(r, 4 + types.length, ct.grand, { bold: true });
  numCell(r, 5 + types.length, ct.grand ? 1 : 0, { pct: true, italic: true });
  r++;
  labelCell(r, "% of Total", { italic: true });
  types.forEach((t, i) => numCell(r, 2 + i, frac(ct.totals.counts[t] || 0, ct.grand), { pct: true, italic: true }));
  numCell(r, 2 + types.length, frac(ct.totals.ped, ct.grand), { pct: true, italic: true });
  numCell(r, 3 + types.length, frac(ct.totals.cyc, ct.grand), { pct: true, italic: true });
  numCell(r, 4 + types.length, null, { italic: true }); numCell(r, 5 + types.length, null, { italic: true });
  r += 2;

  // ── Tables 2 & 3: one row per location (identical layout) ──
  const locTable = (rows, firstHeader, title) => {
    if (!rows.length) return;
    sectionTitle(title);
    const heads = [firstHeader, "Collisions", "% Causing Injury", "Collisions with Pedestrians", "Collisions with Cyclists", "Most Frequent Type"];
    heads.forEach((h, i) => { const c = ws.getCell(r, i + 1); c.value = h; styleHeader(c); });
    ws.mergeCells(r, 6, r, 9);
    for (let c = 7; c <= 9; c++) styleHeader(ws.getCell(r, c));
    ws.getCell(r, 1).alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    ws.getRow(r).height = 48; r++;
    rows.forEach(row => {
      const typeText = mostFrequentLabel(row);
      const a = ws.getCell(r, 1); a.value = row.name; a.border = border; a.font = { bold: true }; a.alignment = { wrapText: true, vertical: "middle" };
      [[2, row.total, false], [3, frac(row.injury, row.total), true], [4, row.ped, false], [5, row.cyc, false]].forEach(([c, v, pct]) => {
        const cell = numCell(r, c, v, { pct }); cell.alignment = { horizontal: "center", vertical: "middle" };
      });
      const f = ws.getCell(r, 6); f.value = typeText; f.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      ws.mergeCells(r, 6, r, 9);
      for (let c = 6; c <= 9; c++) ws.getCell(r, c).border = border;
      const lines = Math.max(Math.ceil(row.name.length / 44), Math.ceil(typeText.length / 40), 1);
      ws.getRow(r).height = Math.max(16, lines * 15);
      r++;
    });
    const note = ws.getCell(r, 1); note.value = PED_CYC_NOTE; note.font = { italic: true, size: 9, color: { argb: "FF555555" } };
    note.alignment = { wrapText: true, vertical: "top" };
    ws.mergeCells(r, 1, r, 9); ws.getRow(r).height = 28;
    r += 2;
  };
  locTable(tables.intersections, "Intersection", "Summary of Collision Locations and Injury Causing Collisions");
  locTable(tables.midblocks, "Mid-Block Location", "Summary of Mid-Block Collisions and Injury Causing Collisions");

  // ═══ Collisions sheet (every row) ═══
  const wd = wb.addWorksheet("Collisions");
  wd.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  const cols = dataColumns(features);
  const header = [...cols, "Outside Selection"];
  wd.addRow(header);
  features.forEach(f => {
    const p = f.properties || {};
    wd.addRow([...cols.map(k => cellValue(k, p[k])), outOfAreaKeys.has(featureKey(f)) ? "Yes" : null]);
  });
  const hr = wd.getRow(1);
  hr.font = { bold: true, color: { argb: "FFFFFFFF" } };
  hr.eachCell(c => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BLUE } }; });
  wd.views = [{ state: "frozen", ySplit: 1 }];
  wd.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  header.forEach((h, i) => {
    let w = String(h).length;
    for (let k = 0; k < Math.min(features.length, 200); k++) {
      const v = wd.getCell(k + 2, i + 1).value;
      if (v != null) w = Math.max(w, v instanceof Date ? 11 : String(v).length);
    }
    wd.getColumn(i + 1).width = Math.min(Math.max(w + 2, 8), 40);
  });
  cols.forEach((k, i) => { if (/date/i.test(k)) wd.getColumn(i + 1).numFmt = "yyyy-mm-dd"; });
  return wb;
}

export async function exportToExcel(opts, filename) {
  if (!opts.features.length) return "cancelled";
  const wb = await buildWorkbook(opts);
  const buffer = await wb.xlsx.writeBuffer();
  const name = filename || `ottawa-collisions-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return saveBlobAs(new Blob([buffer], { type: XLSX_MIME }), name, { mime: XLSX_MIME, ext: ".xlsx", description: "Excel workbook" });
}

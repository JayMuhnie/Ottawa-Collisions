import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { writeFileSync } from "node:fs";
import { workbookBuffer, SEVERITY_SHEET } from "../src/excelExport.js";
import { stackedBarChartXml, sheetRef, colLetter, esc, absolutePrintAreas } from "../src/xlsxCharts.js";

const f = (props, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: [-75.7, 45.4] }, properties: { OBJECTID: i, Initial_Impact_Type: "02 - Angle", Max_Injury: "None", Classification_Of_Accident: "03 - P.D. only", Light: "01 - Daylight", Environment_Condition: "01 - Clear", Location: "A ST @ B ST (0001)", Geo_ID: "0001", Accident_Year: 2022, ...props } });
const features = [
  ...Array.from({ length: 30 }, (_, i) => f({}, i)),
  ...Array.from({ length: 4 }, (_, i) => f({ Max_Injury: "03 - Major", Classification_Of_Accident: "02 - Non-fatal injury", Light: "07 - Dark" }, 100 + i)),
  ...Array.from({ length: 8 }, (_, i) => f({ Max_Injury: "02 - Minor", Classification_Of_Accident: "02 - Non-fatal injury", Initial_Impact_Type: "03 - Rear end" }, 200 + i)),
  ...Array.from({ length: 12 }, (_, i) => f({ Location: "A ST btwn B & C (__9)", Geo_ID: "__9", Initial_Impact_Type: "07 - SMV other", Environment_Condition: "02 - Rain" }, 300 + i)),
];

const build = async () => {
  const buf = await workbookBuffer({ features, boundary: null, generated: new Date(2026, 11, 15) });
  writeFileSync("/tmp/sev-test.xlsx", buf);
  return { buf, zip: await JSZip.loadAsync(buf) };
};

describe("chart helpers", () => {
  it("print areas are made fully absolute (LibreOffice ignores $A1:$M50)", () => {
    expect(absolutePrintAreas(`<definedName name="_xlnm.Print_Area" localSheetId="0">&apos;Summary&apos;!$A1:$M50</definedName>`))
      .toBe(`<definedName name="_xlnm.Print_Area" localSheetId="0">&apos;Summary&apos;!$A$1:$M$50</definedName>`);
    expect(absolutePrintAreas(`<definedName name="Other">$A1</definedName>`)).toBe(`<definedName name="Other">$A1</definedName>`);
  });
  it("column letters and absolute sheet references", () => {
    expect([1, 26, 27, 52, 703].map(colLetter)).toEqual(["A", "Z", "AA", "AZ", "AAA"]);
    expect(sheetRef("Severity Patterns", 1, 5, 1, 9)).toBe("'Severity Patterns'!$A$5:$A$9");
    expect(sheetRef("Bob's", 2, 3)).toBe("'Bob''s'!$B$3");
  });
  it("escapes text in the chart XML", () => {
    expect(esc(`a<b & "c"`)).toBe("a&lt;b &amp; &quot;c&quot;");
    const xml = stackedBarChartXml({ title: "A & B", categories: { ref: "'S'!$A$1", values: ["x<y"] }, series: [{ name: { ref: "'S'!$B$1", value: "P" }, values: { ref: "'S'!$B$2", values: [3] }, color: "3498DB" }] });
    expect(xml).toContain("<a:t>A &amp; B</a:t>");
    expect(xml).toContain("<c:v>x&lt;y</c:v>");
    expect(xml).toContain('<c:grouping val="percentStacked"/>');
  });
});

describe("Excel: Severity Patterns sheet with native charts", () => {
  it("has the sheet between Summary and Collisions, with three blocks", async () => {
    const { buf } = await build();
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    expect(wb.worksheets.map(w => w.name)).toEqual(["Summary", SEVERITY_SHEET, "Collisions", "Lookups"]);
    const ws = wb.getWorksheet(SEVERITY_SHEET);
    const col1 = []; ws.getColumn(1).eachCell(c => col1.push(String(c.value)));
    expect(col1).toEqual(expect.arrayContaining(["All locations", "Intersections", "Mid-Block", "Angle", "Rear-End", "Single Vehicle", "Daylight", "Dawn or dusk", "Dark"]));
  });
  it("adds one chart per block, each linked from the sheet through a drawing", async () => {
    const { zip } = await build();
    const charts = Object.keys(zip.files).filter(n => /^xl\/charts\/chart\d+\.xml$/.test(n));
    expect(charts).toHaveLength(3);
    const types = await zip.file("[Content_Types].xml").async("string");
    charts.forEach(c => expect(types).toContain(`PartName="/${c}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"`));
    expect(types).toContain('PartName="/xl/drawings/drawing1.xml"');
    const drawing = await zip.file("xl/drawings/drawing1.xml").async("string");
    expect(drawing.match(/<xdr:twoCellAnchor/g)).toHaveLength(3);
    const drels = await zip.file("xl/drawings/_rels/drawing1.xml.rels").async("string");
    expect(drels.match(/relationships\/chart"/g)).toHaveLength(3);
    // the sheet that holds the drawing is the Severity Patterns sheet, and only it
    const sheets = Object.keys(zip.files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
    const withDrawing = [];
    for (const s of sheets) if ((await zip.file(s).async("string")).includes("<drawing r:id=")) withDrawing.push(s);
    expect(withDrawing).toEqual(["xl/worksheets/sheet2.xml"]);
    const srels = await zip.file("xl/worksheets/_rels/sheet2.xml.rels").async("string");
    expect(srels).toContain('Target="../drawings/drawing1.xml"');
  });
  it("the <drawing> element sits where the schema allows (after page setup, before table parts / extLst)", async () => {
    const { zip } = await build();
    const xml = await zip.file("xl/worksheets/sheet2.xml").async("string");
    const at = xml.indexOf("<drawing ");
    for (const before of ["<sheetData", "<conditionalFormatting", "<pageMargins", "<pageSetup"]) if (xml.includes(before)) expect(xml.indexOf(before)).toBeLessThan(at);
    for (const after of ["<legacyDrawing", "<tableParts", "<extLst"]) if (xml.includes(after)) expect(xml.indexOf(after)).toBeGreaterThan(at);
    expect(xml.slice(0, 400)).toContain('xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
  });
  it("the All chart reads the type table: one series per severity present, worst last, with the map colours", async () => {
    const { zip } = await build();
    const xml = await zip.file("xl/charts/chart1.xml").async("string");
    const names = [...xml.matchAll(/<c:tx><c:strRef><c:f>[^<]*<\/c:f><c:strCache><c:ptCount val="1"\/><c:pt idx="0"><c:v>([^<]+)/g)].map(m => m[1]);
    expect(names).toEqual(["Property damage only", "Minor/minimal injury", "Major injury"]);
    expect(xml).toContain('<a:srgbClr val="E67E22"/>');                     // major = the map's orange
    expect(xml).toMatch(/<c:cat><c:strRef><c:f>'Severity Patterns'!\$A\$\d+:\$A\$\d+<\/c:f>/);
    const cats = [...xml.matchAll(/<c:cat>[\s\S]*?<\/c:cat>/g)][0][0];
    expect([...cats.matchAll(/<c:v>([^<]+)/g)].map(m => m[1])).toEqual(["Angle", "Single Vehicle", "Rear-End"]);
  });
  it("the chart references point at the right cells", async () => {
    const { buf, zip } = await build();
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const ws = wb.getWorksheet(SEVERITY_SHEET);
    const xml = await zip.file("xl/charts/chart1.xml").async("string");
    const ref = (s) => { const m = s.match(/\$([A-Z]+)\$(\d+)(?::\$([A-Z]+)\$(\d+))?/); return { c1: m[1], r1: +m[2], c2: m[3] || m[1], r2: +(m[4] || m[2]) }; };
    const sers = [...xml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map(m => m[1]);
    for (const s of sers) {
      const name = s.match(/<c:tx><c:strRef><c:f>([^<]+)<\/c:f>[\s\S]*?<c:v>([^<]+)/);
      const n = ref(name[1]);
      expect(ws.getCell(`${n.c1}${n.r1}`).value).toBe(name[2]);                 // series name cell holds the label
      const v = ref(s.match(/<c:val><c:numRef><c:f>([^<]+)/)[1]);
      const cached = [...s.match(/<c:numCache>[\s\S]*<\/c:numCache>/)[0].matchAll(/<c:v>([^<]+)/g)].map(m => +m[1]);
      const cells = []; for (let r = v.r1; r <= v.r2; r++) { const x = ws.getCell(`${v.c1}${r}`).value; cells.push(x && typeof x === "object" ? (x.result ?? 0) : x); }   // ExcelJS reads a saved 0 back as empty
      expect(cells).toEqual(cached);                                              // the numbers come from those cells
    }
  });
  it("the Summary print area stops before the per-location breakdown columns", async () => {
    const { zip } = await build();
    const wbx = await zip.file("xl/workbook.xml").async("string");
    expect(wbx).toMatch(/_xlnm\.Print_Area" localSheetId="0">&apos;Summary&apos;!\$A\$1:\$[A-Z]+\$\d+</);
  });
  it("every formula in the file is saved with a value (so it shows numbers even without recalculating)", async () => {
    const { zip } = await build();
    for (const n of Object.keys(zip.files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      const xml = await zip.file(n).async("string");
      const withF = xml.match(/<c [^>]*>(?:(?!<\/c>).)*?<f[ >](?:(?!<\/c>).)*?<\/c>/g) || [];
      withF.forEach(c => expect(c, n).toMatch(/<v>[^<]*<\/v>/));
    }
  });
  it("the lighting × weather rates carry an Excel colour scale", async () => {
    const { zip } = await build();
    const xml = await zip.file("xl/worksheets/sheet2.xml").async("string");
    expect((xml.match(/<colorScale>/g) || []).length).toBe(3);
    expect(xml).toContain('rgb="FFFFFFB2"');
    expect(xml).toContain('rgb="FFE31A1C"');
  });
  it("a block with no collisions is left out, and so is its chart", async () => {
    const buf = await workbookBuffer({ features: features.slice(0, 30), boundary: null });
    const zip = await JSZip.loadAsync(buf);
    expect(Object.keys(zip.files).filter(n => /^xl\/charts\/chart\d+\.xml$/.test(n))).toHaveLength(2);   // All + Intersections
  });
});

describe("the Excel export holds exactly the selection the app is showing", () => {
  it("the export, the Stats tab and the report all get the same filtered list", async () => {
    const { readFileSync } = await import("node:fs");
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(app).toContain("<ExportExcelButton features={filteredCollisions}");
    expect(app.match(/collisions=\{filteredCollisions\}/g).length).toBeGreaterThanOrEqual(2);
  });
  it("the Collisions table has one row per selected collision, and every summary counts that table", async () => {
    const { zip } = await build();
    const table = Object.keys(zip.files).find(n => /^xl\/tables\/table\d+\.xml$/.test(n) && true);
    const tables = await Promise.all(Object.keys(zip.files).filter(n => /^xl\/tables\//.test(n) && n.endsWith(".xml")).map(n => zip.file(n).async("string")));
    const data = tables.find(x => /name="Collisions"/.test(x));
    const [, a, b] = data.match(/ref="([A-Z]+\d+):([A-Z]+\d+)"/);
    expect(Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0])).toBe(features.length);     // header + one row each
    expect(table).toBeTruthy();
  });
});

describe("formulas Excel accepts", () => {
  it("uses only functions every Excel since 2007 has: no newer functions, no array formulas", async () => {
    const { zip } = await build();
    for (const n of Object.keys(zip.files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      const xml = await zip.file(n).async("string");
      expect(xml, n).not.toMatch(/_xlfn\.|_xlws\./);
      expect(xml, n).not.toMatch(/<f [^>]*t="array"/);
      const used = new Set([...xml.matchAll(/<f[^>]*>([^<]*)<\/f>/g)].flatMap(m => [...m[1].matchAll(/([A-Z][A-Z0-9.]*)\(/g)].map(x => x[1])));
      const allowed = new Set(["IF", "IFERROR", "INDEX", "MATCH", "COUNTIFS", "ROWS", "SUM", "MAX", "MID", "ROUND", "OR", "AND", "ISNUMBER", "SEARCH", "LEFT", "VALUE"]);
      [...used].forEach(fn => expect(allowed.has(fn), `${n}: ${fn}`).toBe(true));
    }
  });
  it("never names a table on its own (Excel gives #NAME?), only its columns", async () => {
    const { zip } = await build();
    const names = [];
    for (const n of Object.keys(zip.files).filter(n => /^xl\/tables\/table\d+\.xml$/.test(n))) {
      names.push((await zip.file(n).async("string")).match(/ name="([^"]+)"/)[1]);
    }
    expect(names).toEqual(expect.arrayContaining(["Collisions", "LkInjury", "LkType", "LkLight", "LkWeather", "LkClassification"]));
    for (const n of Object.keys(zip.files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      const xml = await zip.file(n).async("string");
      const formulas = [...xml.matchAll(/<f[^>]*>([^<]*)<\/f>/g)].map(m => m[1]);
      for (const f of formulas) for (const t of names) {
        const bare = new RegExp(`(^|[^A-Za-z0-9_\\[])${t}(?![A-Za-z0-9_\\[])`);
        expect(bare.test(f), `${n}: ${f.slice(0, 120)}`).toBe(false);
      }
    }
  });
});

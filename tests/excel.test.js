import { describe, it, expect, beforeAll } from "vitest";
import ExcelJS from "exceljs";
import { makeDataset, makeFeature } from "./helpers/dataset.js";
import { buildWorkbook, dataColumns, cellValue, describeBoundary, GEOMETRY_COLUMNS, CALC_COLUMNS } from "../src/excelExport.js";
import { getAllLocations, featureKey } from "../src/utils.js";

const data = makeDataset(21, 60).features.slice(0, 1500);
const outKeys = new Set(data.filter((_, i) => i % 7 === 0).map(featureKey));
let wb;   // workbook after a real write + read round trip, exactly what a user's Excel would open

beforeAll(async () => {
  const built = await buildWorkbook({ features: data, outOfAreaKeys: outKeys, boundary: { type: "radius", lat: 45.4215, lng: -75.6972, radiusKm: 0.25 } });
  const buffer = await built.xlsx.writeBuffer();
  wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
});

describe("Collisions sheet", () => {
  it("has one row per record, in order, with the right IDs", () => {
    const ws = wb.getWorksheet("Collisions");
    expect(ws.rowCount).toBe(data.length + 1);
    const cols = dataColumns(data);
    const oid = cols.indexOf("OBJECTID") + 1;
    data.forEach((f, i) => expect(ws.getCell(i + 2, oid).value).toBe(f.properties.OBJECTID));
  });
  it("keeps Geo_ID as text so leading zeros survive, and every cell matches its source", () => {
    const ws = wb.getWorksheet("Collisions");
    const cols = dataColumns(data);
    const gi = cols.indexOf("Geo_ID") + 1;
    let zeros = 0;
    data.forEach((f, i) => {
      const got = ws.getCell(i + 2, gi).value;
      const want = f.properties.Geo_ID;
      if (want == null || want === "") expect(got == null).toBe(true);
      else { expect(got).toBe(want); expect(typeof got).toBe("string"); if (String(want).startsWith("0")) zeros++; }
    });
    expect(zeros).toBeGreaterThan(100);
    // every cell of every raw column, every row
    for (let i = 0; i < data.length; i++) cols.forEach((k, c) => {
      const want = cellValue(k, data[i].properties[k]);
      const got = ws.getCell(i + 2, c + 1).value;
      expect(got ?? null).toEqual(want ?? null);
    });
  });
  it("has a column for every field of every record, then the map point, then the app's columns", () => {
    const ws = wb.getWorksheet("Collisions");
    const header = ws.getRow(1).values.slice(1);
    const fields = new Set(data.flatMap(f => Object.keys(f.properties)));
    fields.forEach(k => expect(header).toContain(k));
    expect(header).toEqual([...dataColumns(data), ...GEOMETRY_COLUMNS, "Outside Selection", "Nearby Location", ...CALC_COLUMNS]);
    const lng = header.indexOf("Point Longitude") + 1, lat = header.indexOf("Point Latitude") + 1;
    data.forEach((f, i) => {
      expect(ws.getCell(i + 2, lng).value).toBe(f.geometry.coordinates[0]);
      expect(ws.getCell(i + 2, lat).value).toBe(f.geometry.coordinates[1]);
    });
  });
  it("a field present in only some records still gets its column (blank elsewhere)", async () => {
    const two = [makeFeature(1, 45.4, -75.7, {}), makeFeature(2, 45.4, -75.7, { Rare_Field: "x" })];
    const w = await buildWorkbook({ features: two });
    const ws = w.getWorksheet("Collisions");
    const c = ws.getRow(1).values.indexOf("Rare_Field");
    expect(c).toBeGreaterThan(0);
    expect(ws.getCell(2, c).value ?? null).toBeNull();
    expect(ws.getCell(3, c).value).toBe("x");
  });
  it("flags exactly the out-of-area records", () => {
    const ws = wb.getWorksheet("Collisions");
    const col = dataColumns(data).length + GEOMETRY_COLUMNS.length + 1;
    expect(ws.getCell(1, col).value).toBe("Outside Selection");
    data.forEach((f, i) => expect(ws.getCell(i + 2, col).value === "Yes").toBe(outKeys.has(featureKey(f))));
  });
  it("round-trips awkward text (quotes, commas, line breaks, accents) and epoch dates", async () => {
    const f = [makeFeature(1, 45.4, -75.7, { Geo_ID: "0000042", Location: 'A "B", C\nD éÉ (0000042)', Accident_Date: Date.UTC(2021, 5, 15) })];
    const b = await buildWorkbook({ features: f });
    const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(await b.xlsx.writeBuffer());
    const ws = w2.getWorksheet("Collisions"); const cols = dataColumns(f);
    expect(ws.getCell(2, cols.indexOf("Location") + 1).value).toBe('A "B", C\nD éÉ (0000042)');
    expect(ws.getCell(2, cols.indexOf("Geo_ID") + 1).value).toBe("0000042");
    const d = ws.getCell(2, cols.indexOf("Accident_Date") + 1).value;
    expect(d instanceof Date && d.toISOString().slice(0, 10)).toBe("2021-06-15");
  });
});

describe("Summary sheet", () => {
  const cells = () => {
    const ws = wb.getWorksheet("Summary"); const out = [];
    // formula cells hold { formula, result }: read the saved result (the recalculation test checks the formulas)
    const val = (v) => (v && typeof v === "object" && "formula" in v ? v.result : v);
    ws.eachRow({ includeEmpty: false }, (row, n) => out.push({ n, v: row.values.slice(1).map(val) }));
    return out;
  };
  const find = (rows, text) => rows.find(r => r.v[0] === text);

  it("header block states the period, selection and counts", () => {
    const flat = cells().map(r => String(r.v[0] ?? ""));
    expect(flat.some(t => t.startsWith("Data period: "))).toBe(true);
    expect(flat).toContain("Selection: Radius 250 m around 45.42150, -75.69720");
    expect(flat.some(t => t === `Collisions: ${data.length} across ${new Set(data.map(f => f.properties.Geo_ID || f.properties.Location).filter(Boolean)).size} named locations`) || flat.some(t => t.startsWith("Collisions: 15"))).toBe(true);
  });
  it("each location table has the note that pedestrian and cyclist columns do not add to the total", () => {
    const notes = cells().filter(r => String(r.v[0] ?? "").startsWith("The Pedestrians and Cyclists columns count collisions already included"));
    expect(notes.length).toBe(2);
    notes.forEach(r => expect(r.v[0]).toContain("They are not added to it."));
  });
  it("severity table totals match an independent count of the raw codes", () => {
    const rows = cells();
    // counted straight from the raw columns: Max_Injury for injuries, classification for the rest
    const cls = (re) => (f) => re.test(f.properties.Classification_Of_Accident);
    const raw = {
      Fatal: cls(/^01/),
      "Major Injury": f => cls(/^02/)(f) && /major/i.test(f.properties.Max_Injury),
      "Minor/Minimal Injury": f => cls(/^02/)(f) && /minor|minimal/i.test(f.properties.Max_Injury),
      "Property Damage Only": cls(/^03/), "Non-Reportable": cls(/^04/),
    };
    const head = rows.find(r => r.v[0] === "Severity").v;
    const ti = head.indexOf("Total");
    Object.entries(raw).forEach(([name, test]) => {
      const want = data.filter(test).length;
      const row = find(rows, name);
      if (want) expect(row.v[ti]).toBe(want); else expect(row).toBeUndefined();
    });
    expect(find(rows, "Total").v[ti]).toBe(data.length);
    const pi = head.indexOf("Pedestrian"), ci = head.indexOf("Cyclist");
    const wantPed = data.filter(f => Number(f.properties.num_of_pedestrians) > 0).length;
    const wantCyc = data.filter(f => Number(f.properties.num_of_bicycles) > 0).length;
    expect(find(rows, "Total").v[pi]).toBe(wantPed);
    expect(find(rows, "Total").v[ci]).toBe(wantCyc);
    // type columns add up to the total
    const typeCols = head.slice(1, pi);
    expect(typeCols.reduce((n, _, i) => n + find(rows, "Total").v[1 + i], 0)).toBe(data.length);
  });
  it("location tables: rows add up to the records belonging to those locations", () => {
    const rows = cells();
    const grouped = getAllLocations(data).reduce((n, l) => n + l.features.length, 0);
    const iStart = rows.findIndex(r => r.v[0] === "Intersection");
    expect(iStart).toBeGreaterThan(0);
    const mStart = rows.findIndex(r => r.v[0] === "Mid-Block Location");
    let sum = 0;
    const take = (from, to) => rows.slice(from + 1, to).forEach(r => { if (typeof r.v[1] === "number") sum += r.v[1]; });
    take(iStart, mStart > 0 ? mStart - 1 : rows.length);
    if (mStart > 0) take(mStart, rows.length);
    expect(sum).toBe(grouped);
    // both tables use the same header row
    expect(rows[iStart].v.slice(1, 5)).toEqual(rows[mStart].v.slice(1, 5));
  });
});

describe("describeBoundary", () => {
  it("describes each selection type", () => {
    expect(describeBoundary(null)).toBe("No area selected");
    expect(describeBoundary({ type: "polygon", vertices: [[0, 0], [0, 1], [1, 1]] })).toBe("Polygon with 3 points");
  });
});

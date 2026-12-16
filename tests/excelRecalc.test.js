// The strongest accuracy check of the Excel export: LibreOffice opens each file, recalculates every formula
// from scratch, and every formula cell must equal the number the app itself computed (which is what the file
// saves). Needs LibreOffice and Python with openpyxl; skipped where they are not installed.
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workbookBuffer } from "../src/excelExport.js";
import { makeDataset, makeFeature } from "./helpers/dataset.js";
import { featureKey } from "../src/utils.js";

const have = (() => {
  try { execFileSync("python3", ["-c", "import uno, openpyxl"], { stdio: "ignore" }); execFileSync("soffice", ["--version"], { stdio: "ignore" }); return true; }
  catch { return false; }
})();

// Awkward records: every severity rule, odd codes, ties, unnamed records near and far, text counts
export function edgeCases() {
  const out = []; let id = 9000;
  const add = (props, lat = 45.4215, lng = -75.6972) => out.push(makeFeature(id++, lat, lng, { Accident_Year: 2022, ...props }));
  for (let i = 0; i < 12; i++) add({ Geo_ID: "0002250", Location: "BANK ST @ SOMERSET ST (0002250)", Initial_Impact_Type: i % 2 ? "02 - Angle" : "05 - Turning movement" });
  for (let i = 0; i < 5; i++) add({ Geo_ID: "__3Z094A", Location: "BANK ST btwn GLADSTONE AVE & MACLAREN ST (__3Z094A)", Initial_Impact_Type: "03 - Rear end", Light: "07 - Dark", Environment_Condition: "03 - Snow" }, 45.4180, -75.6960);
  add({ Geo_ID: null, Location: "ELGIN ST @ GLADSTONE AVE", Initial_Impact_Type: null });
  add({ Geo_ID: null, Location: "ELGIN ST @ GLADSTONE AVE", Initial_Impact_Type: "99 - Other" });
  add({ Geo_ID: 4455, Location: null });
  add({ Geo_ID: "0007777", Location: "NO TYPE RD @ BLANK AVE (0007777)", Initial_Impact_Type: null }, 45.43, -75.68);   // only unknown types
  add({ Geo_ID: "0007777", Location: "NO TYPE RD @ BLANK AVE (0007777)", Initial_Impact_Type: "" }, 45.43, -75.68);
  add({ Geo_ID: null, Location: null, Initial_Impact_Type: "02 - Angle" }, 45.42152, -75.69722);
  add({ Geo_ID: null, Location: null }, 45.5, -75.5);
  add({ Classification_Of_Accident: "02 - Non-fatal injury", Max_Injury: null });
  add({ Classification_Of_Accident: "02 - Non-fatal injury", Max_Injury: "Garbled" });
  add({ Classification_Of_Accident: "01 - Fatal injury", Max_Injury: "03 - Major" });
  add({ Classification_Of_Accident: "03 - P.D. only", Max_Injury: "02 - Minor" });
  add({ Classification_Of_Accident: "04 - Non-reportable", Max_Injury: "None" });
  add({ Classification_Of_Accident: null, Max_Injury: null });
  add({ Classification_Of_Accident: "Weird value", Max_Injury: "MAJOR INJURY" });
  add({ Classification_Of_Accident: "03 - P.D. only", Max_Injury: "Non-fatal" });
  add({ Light: "00 - Unknown" }); add({ Light: "99 - Other" }); add({ Light: null }); add({ Light: "03 - Dawn", Environment_Condition: "04 - Freezing Rain" });
  add({ Light: "05 - Dusk", Environment_Condition: "06 - Strong wind" }); add({ Environment_Condition: "00 - Unknown" }); add({ Environment_Condition: null });
  add({ Environment_Condition: "07 - Fog, mist, smoke, dust" }); add({ Environment_Condition: "99 - Other" });
  add({ Light: "01 - DAYLIGHT", Environment_Condition: "01 - CLEAR" });
  add({ num_of_pedestrians: "2" }); add({ num_of_pedestrians: 0 }); add({ num_of_bicycles: "1" }); add({ num_of_bicycles: -1 }); add({ num_of_pedestrians: 1, num_of_bicycles: 1 });
  add({ Geo_ID: "0009999", Location: 'O\'CONNOR ST @ "LISGAR", ST (0009999)', Initial_Impact_Type: "01 - Approaching" });
  for (let i = 0; i < 14; i++) add({ Light: i % 3 ? "01 - Daylight" : "07 - Dark", Environment_Condition: "02 - Rain", Classification_Of_Accident: i % 4 ? "03 - P.D. only" : "02 - Non-fatal injury", Max_Injury: i % 4 ? "None" : "03 - Major" });
  return out;
}

function check(name, features) {
  const dir = mkdtempSync(join(tmpdir(), "xlsx-"));
  const file = join(dir, `${name}.xlsx`), json = join(dir, `${name}.json`);
  return workbookBuffer({ features, outOfAreaKeys: new Set(features.filter((_, i) => i % 9 === 0).map(featureKey)), boundary: null })
    .then(buf => {
      writeFileSync(file, buf);
      execFileSync("python3", ["tools/recalc_xlsx.py", file, json], { stdio: "ignore", timeout: 120000, env: { ...process.env, LO_PORT: String(2100 + Math.floor(Math.random() * 800)) } });
      return JSON.parse(execFileSync("python3", ["-I", "tools/compare_xlsx.py", file, json], { encoding: "utf8" }));
    });
}

describe.skipIf(!have)("Excel formulas recalculated by LibreOffice equal the app's numbers", () => {
  it("awkward records: every formula cell matches", async () => {
    const res = await check("edge", edgeCases());
    expect(res.problems).toEqual([]);
    expect(res.total).toBeGreaterThan(500);
  }, 150000);
  it("the old weather column name (Environment_Condition_1)", async () => {
    const f = edgeCases().map(x => { const p = { ...x.properties }; p.Environment_Condition_1 = p.Environment_Condition; delete p.Environment_Condition; return { ...x, properties: p }; });
    const res = await check("oldenv", f);
    expect(res.problems).toEqual([]);
  }, 150000);
  it("1,500 varied records: every formula cell matches", async () => {
    const res = await check("big", makeDataset(21, 60).features.slice(0, 1500));
    expect(res.problems).toEqual([]);
    expect(res.total).toBeGreaterThan(15000);
  }, 200000);
});

// Native Excel charts for files written by ExcelJS, which cannot make charts itself.
//
// An .xlsx file is a zip of XML parts. A chart is three more parts: the chart (xl/charts/chartN.xml), a drawing
// that places it on a sheet (xl/drawings/drawingN.xml), and the links between them and the sheet. This file
// adds those parts to ExcelJS's finished file. The charts read their numbers from cells on the sheet, so they
// are ordinary Excel charts: editing a cell, the colours or the title in Excel works as usual.
//
// Only one chart type is needed: a 100% stacked horizontal bar (severity by collision type).

const NS_C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_XDR = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
const REL_CHART = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";
const REL_DRAWING = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing";
const CT_CHART = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
const CT_DRAWING = "application/vnd.openxmlformats-officedocument.drawing+xml";

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 1-based column number -> letters (1 -> A, 27 -> AA)
export function colLetter(n) {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
// 'Sheet name'!$A$1:$A$9 (absolute, quoted, apostrophes doubled)
export function sheetRef(sheet, c1, r1, c2 = c1, r2 = r1) {
  const q = `'${String(sheet).replace(/'/g, "''")}'`;
  const a = `$${colLetter(c1)}$${r1}`, b = `$${colLetter(c2)}$${r2}`;
  return `${q}!${a === b ? a : `${a}:${b}`}`;
}

const strCache = (vals) => `<c:strCache><c:ptCount val="${vals.length}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("")}</c:strCache>`;
const numCache = (vals) => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${vals.length}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${Number(v) || 0}</c:v></c:pt>`).join("")}</c:numCache>`;
const rich = (text, size, bold) => `<c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}"/></a:pPr><a:r><a:rPr lang="en-US" sz="${size}" b="${bold ? 1 : 0}"/><a:t>${esc(text)}</a:t></a:r></a:p></c:rich>`;

// chart: { title, categories: {ref, values}, series: [{ name: {ref, value}, values: {ref, values}, color: "RRGGBB" }] }
// Categories run top to bottom in the same order as the table (the category axis is reversed for that).
export function stackedBarChartXml(chart) {
  const ser = chart.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>`
    + `<c:tx><c:strRef><c:f>${esc(s.name.ref)}</c:f>${strCache([s.name.value])}</c:strRef></c:tx>`
    + `<c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>`
    + `<c:cat><c:strRef><c:f>${esc(chart.categories.ref)}</c:f>${strCache(chart.categories.values)}</c:strRef></c:cat>`
    + `<c:val><c:numRef><c:f>${esc(s.values.ref)}</c:f>${numCache(s.values.values)}</c:numRef></c:val>`
    + `</c:ser>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:roundedCorners val="0"/>`
    + `<c:chart><c:title><c:tx>${rich(chart.title, 1200, true)}</c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    + `<c:plotArea><c:layout/><c:barChart><c:barDir val="bar"/><c:grouping val="percentStacked"/><c:varyColors val="0"/>${ser}`
    + `<c:gapWidth val="60"/><c:overlap val="100"/><c:axId val="50010"/><c:axId val="50020"/></c:barChart>`
    + `<c:catAx><c:axId val="50010"/><c:scaling><c:orientation val="maxMin"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>`
    + `<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>`
    + `<c:crossAx val="50020"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
    + `<c:valAx><c:axId val="50020"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:majorGridlines/>`
    + `<c:numFmt formatCode="0%" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>`
    + `<c:crossAx val="50010"/><c:crosses val="max"/><c:crossBetween val="between"/></c:valAx></c:plotArea>`
    + `<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}

// anchor: { from: {col,row}, to: {col,row} }, 0-based cell corners
function drawingXml(anchors) {
  const one = (a, i) => `<xdr:twoCellAnchor editAs="oneCell">`
    + `<xdr:from><xdr:col>${a.from.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.from.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:to><xdr:col>${a.to.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.to.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`
    + `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>`
    + `<a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" r:id="${a.rid}"/></a:graphicData></a:graphic></xdr:graphicFrame>`
    + `<xdr:clientData/></xdr:twoCellAnchor>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="${NS_XDR}" xmlns:a="${NS_A}" xmlns:r="${NS_R}">${anchors.map(one).join("")}</xdr:wsDr>`;
}

const relsXml = (rels) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(r => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join("")}</Relationships>`;

// Free rId / part number helpers
const nextNumber = (zip, re) => 1 + Math.max(0, ...Object.keys(zip.files).map(n => { const m = n.match(re); return m ? Number(m[1]) : 0; }));
function addRel(xml, type, target) {
  const used = [...xml.matchAll(/Id="rId(\d+)"/g)].map(m => Number(m[1]));
  const id = `rId${1 + Math.max(0, ...used)}`;
  return { id, xml: xml.replace("</Relationships>", `<Relationship Id="${id}" Type="${type}" Target="${target}"/></Relationships>`) };
}

// The worksheet's own XML file for a sheet name (e.g. "xl/worksheets/sheet2.xml")
async function sheetPath(zip, name) {
  const wb = await zip.file("xl/workbook.xml").async("string");
  const tag = [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => m[0]).find(t => (t.match(/name="([^"]*)"/) || [])[1] === esc(name));
  if (!tag) throw new Error(`Sheet not found: ${name}`);
  const rid = tag.match(/r:id="([^"]+)"/)[1];
  const rels = await zip.file("xl/_rels/workbook.xml.rels").async("string");
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => m[0]).find(t => t.includes(`Id="${rid}"`));
  const target = rel.match(/Target="([^"]+)"/)[1].replace(/^\/?xl\//, "");
  return `xl/${target}`;
}

// The <drawing> element must come after these and before the rest (the schema fixes the order)
const AFTER_DRAWING = ["<legacyDrawing", "<legacyDrawingHF", "<drawingHF", "<picture", "<oleObjects", "<controls", "<webPublishItems", "<tableParts", "<extLst", "</worksheet>"];

// charts: [{ sheet, anchor: {from,to}, chart }]. Returns the new file as a Uint8Array.
export async function addChartsToXlsx(buffer, charts, JSZip) {
  if (!charts.length) return buffer;
  const zip = await JSZip.loadAsync(buffer);
  let types = await zip.file("[Content_Types].xml").async("string");

  const bySheet = new Map();
  charts.forEach(c => { if (!bySheet.has(c.sheet)) bySheet.set(c.sheet, []); bySheet.get(c.sheet).push(c); });

  for (const [sheet, list] of bySheet) {
    const path = await sheetPath(zip, sheet);
    let sheetXml = await zip.file(path).async("string");
    if (/<drawing\b/.test(sheetXml)) throw new Error(`Sheet already has a drawing: ${sheet}`);

    const dn = nextNumber(zip, /^xl\/drawings\/drawing(\d+)\.xml$/);
    const anchors = [], drawingRels = [];
    for (const [i, c] of list.entries()) {
      const cn = nextNumber(zip, /^xl\/charts\/chart(\d+)\.xml$/);
      zip.file(`xl/charts/chart${cn}.xml`, stackedBarChartXml(c.chart));
      types = types.replace("</Types>", `<Override PartName="/xl/charts/chart${cn}.xml" ContentType="${CT_CHART}"/></Types>`);
      const rid = `rId${i + 1}`;
      drawingRels.push({ id: rid, type: REL_CHART, target: `../charts/chart${cn}.xml` });
      anchors.push({ ...c.anchor, rid });
    }
    zip.file(`xl/drawings/drawing${dn}.xml`, drawingXml(anchors));
    zip.file(`xl/drawings/_rels/drawing${dn}.xml.rels`, relsXml(drawingRels));
    types = types.replace("</Types>", `<Override PartName="/xl/drawings/drawing${dn}.xml" ContentType="${CT_DRAWING}"/></Types>`);

    // Link the sheet to the drawing
    const relsPath = path.replace(/worksheets\/([^/]+)$/, "worksheets/_rels/$1.rels");
    const relsFile = zip.file(relsPath);
    const { id, xml } = addRel(relsFile ? await relsFile.async("string") : relsXml([]), REL_DRAWING, `../drawings/drawing${dn}.xml`);
    zip.file(relsPath, xml);
    if (!/xmlns:r=/.test(sheetXml.slice(0, sheetXml.indexOf(">", sheetXml.indexOf("<worksheet"))))) {
      sheetXml = sheetXml.replace("<worksheet", `<worksheet xmlns:r="${NS_R}"`);
    }
    const at = Math.min(...AFTER_DRAWING.map(t => sheetXml.indexOf(t)).filter(i => i >= 0));
    sheetXml = sheetXml.slice(0, at) + `<drawing r:id="${id}"/>` + sheetXml.slice(at);
    zip.file(path, sheetXml);
  }
  zip.file("[Content_Types].xml", types);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

// ExcelJS writes print areas as 'Sheet'!$A1:$M50 (rows not fixed); some programs (LibreOffice) then ignore them.
// Make every print area fully absolute: 'Sheet'!$A$1:$M$50.
export function absolutePrintAreas(workbookXml) {
  return workbookXml.replace(/(<definedName name="_xlnm\.Print_Area"[^>]*>)([^<]*)(<\/definedName>)/g,
    (_, a, ref, b) => a + ref.replace(/\$([A-Z]+)\$?(\d+)/g, "$$$1$$$2") + b);
}
export async function fixPrintAreas(buffer, JSZip) {
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("xl/workbook.xml").async("string");
  const fixed = absolutePrintAreas(xml);
  if (fixed === xml) return buffer;
  zip.file("xl/workbook.xml", fixed);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

# Used by tests/excelRecalc.test.js (runs only where LibreOffice is installed).
# Compare every formula cell's saved value (the app's number) with LibreOffice's full recalculation.
# Usage: python3 compare.py file.xlsx recalc.json
import json, sys, openpyxl
path, rec = sys.argv[1], json.load(open(sys.argv[2]))
wf = openpyxl.load_workbook(path)                    # formulas
wv = openpyxl.load_workbook(path, data_only=True)    # saved values (what the app wrote)
total = bad = 0; problems = []
for ws in wf.worksheets:
    vals = wv[ws.title]; lo = rec[ws.title]
    for row in ws.iter_rows():
        for c in row:
            f = c.value
            isf = (isinstance(f, str) and f.startswith("=")) or type(f).__name__ == "ArrayFormula"
            if not isf: continue
            total += 1
            saved = vals.cell(c.row, c.column).value
            got = lo[c.row - 1][c.column - 1] if c.row - 1 < len(lo) and c.column - 1 < len(lo[c.row - 1]) else None
            if isinstance(got, dict):
                ok = False
            elif isinstance(saved, (int, float)) and not isinstance(saved, bool) and isinstance(got, (int, float)):
                ok = abs(saved - got) < 1e-9
            else:
                ok = ("" if saved is None else str(saved)) == ("" if got is None else str(got))
            if not ok:
                bad += 1
                if len(problems) < 15: problems.append((ws.title, c.coordinate, saved, got, str(f)[:140] if not hasattr(f, "text") else f.text[:140]))
print(json.dumps({"total": total, "bad": bad, "problems": [list(map(str, p)) for p in problems]}))

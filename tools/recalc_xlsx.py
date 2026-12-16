# Used by tests/excelRecalc.test.js (runs only where LibreOffice is installed).
# Open an .xlsx in LibreOffice, recalculate EVERY formula from scratch, and dump each sheet's cell values as JSON.
# Usage: python3 recalc.py in.xlsx out.json
import json, subprocess, sys, time, uno, os
from com.sun.star.beans import PropertyValue
def pv(n, v): p = PropertyValue(); p.Name = n; p.Value = v; return p
src, out = os.path.abspath(sys.argv[1]), sys.argv[2]
port = int(os.environ.get("LO_PORT", "2002"))
proc = subprocess.Popen(["soffice", "--headless", "--norestore", "--nologo", f"--accept=socket,host=localhost,port={port};urp;"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ctx = None
for _ in range(60):
    try:
        local = uno.getComponentContext()
        resolver = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
        ctx = resolver.resolve(f"uno:socket,host=localhost,port={port};urp;StarOffice.ComponentContext"); break
    except Exception: time.sleep(0.5)
desktop = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
doc = desktop.loadComponentFromURL(uno.systemPathToFileUrl(src), "_blank", 0, (pv("Hidden", True),))
doc.calculateAll()
res = {}
for sh in doc.Sheets:
    cur = sh.createCursor(); cur.gotoEndOfUsedArea(False)
    addr = cur.getRangeAddress()
    rows = []
    for r in range(addr.EndRow + 1):
        row = []
        for c in range(addr.EndColumn + 1):
            cell = sh.getCellByPosition(c, r)
            t = cell.Type.value  # EMPTY VALUE TEXT FORMULA
            if t == "EMPTY": row.append(None)
            elif t == "FORMULA":
                err = cell.getError()
                if err: row.append({"error": err, "f": cell.Formula})
                elif cell.FormulaResultType2 == 1: row.append(cell.Value)
                else: row.append(cell.String)
            elif t == "VALUE": row.append(cell.Value)
            else: row.append(cell.String)
        rows.append(row)
    res[sh.Name] = rows
json.dump(res, open(out, "w"))
doc.close(True)
try: desktop.terminate()
except Exception: pass
proc.wait(timeout=20)


import { useState } from "react";
import { exportToExcel } from "./excelExport";

// "Export Excel" button: a Summary sheet with the report tables plus a Collisions sheet with every row.
export default function ExportExcelButton({ features, outOfAreaKeys, boundary }) {
  const [state, setState] = useState(""); // "" | "working" | "saved" | "error"
  const run = async () => {
    setState("working");
    try {
      const result = await exportToExcel({ features, outOfAreaKeys: outOfAreaKeys || new Set(), boundary });
      setState(result === "cancelled" ? "" : "saved");
    } catch (err) {
      console.error(err);
      setState("error");
    }
    setTimeout(() => setState(""), 2500);
  };
  const label = state === "working" ? "Preparing…" : state === "saved" ? "Exported ✓" : state === "error" ? "Export failed" : "Export Excel";
  return (
    <button onClick={run} disabled={state === "working"}
      title="Export an Excel file: a Summary sheet with the report tables, and a Collisions sheet with every row"
      style={{
        background: "var(--surface-2)", border: "1px solid var(--border-strong)", borderRadius: 7,
        padding: "9px 14px", fontSize: 12, fontWeight: 600, letterSpacing: "0.04em", cursor: "pointer",
        whiteSpace: "nowrap", flexShrink: 0,
        color: state === "saved" ? "var(--green)" : state === "error" ? "var(--red)" : "var(--text-strong)",
        opacity: state === "working" ? 0.6 : 1,
      }}>{label}</button>
  );
}

import type { ReactNode } from "react";

export function Kpi({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return (
    <div className="admin-kpi">
      <span className="admin-kpi-label">{label}</span>
      <span className="admin-kpi-value">{typeof value === "number" ? value.toLocaleString() : value}</span>
      {note && <span className="admin-kpi-note">{note}</span>}
    </div>
  );
}

export function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="admin-empty">{empty ?? "Nothing yet."}</p>;
  return (
    <div className="admin-table-wrap">
      <table className="table admin-table">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className={i > 0 ? "right" : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={j > 0 && typeof c === "number" ? "right num" : j > 0 ? "right" : undefined}>
                  {typeof c === "number" ? c.toLocaleString() : c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

import React from "react";
import { EmptyState } from "./States";

export default function DataTable({
  columns = [],
  rows = [],
  emptyTitle = "No records found",
  emptyDescription = "",
  getRowKey = (row, idx) => row.id || idx,
}) {
  if (!rows || rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="table-responsive">
      <table className="table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key}>{col.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={getRowKey(row, idx)}>
              {columns.map((col) => (
                <td key={col.key}>{col.render ? col.render(row, idx) : row[col.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

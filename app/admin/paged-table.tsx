"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { clampPage, PageNav } from "./pagination";

/** A table whose rows are all loaded already (short histories, previews), shown one numbered page at a time. */
export default function PagedTable({ head, rows, size = 10, className = "", wrapClassName = "" }: { head: ReactNode; rows: ReactNode[]; size?: number; className?: string; wrapClassName?: string }) {
  const [requested, setRequested] = useState(1);
  const page = clampPage(requested, rows.length, size);
  return (
    <>
      <div className={`admin-table-wrap ${wrapClassName}`}>
        <table className={`admin-table ${className}`}>
          <thead>{head}</thead>
          <tbody>{rows.slice((page - 1) * size, page * size)}</tbody>
        </table>
      </div>
      <PageNav page={page} total={rows.length} size={size} renderItem={(item) => (
        <button type="button" className="pg-item" disabled={item.disabled} aria-label={item.label} aria-current={item.current ? "page" : undefined} onClick={() => setRequested(item.page)}>{item.text}</button>
      )} />
    </>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";

/** The requested page as a valid page number: past the end (e.g. after deleting the last row) shows the last page. */
export function clampPage(requested: unknown, total: number, size: number) {
  const page = Math.floor(Number(requested)) || 1;
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / size)));
}

/** First, last and the pages around the current one; "gap" where numbers are skipped. */
function pageNumbers(page: number, pages: number): (number | "gap")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  const start = Math.min(Math.max(2, page - 1), pages - 4);
  const end = Math.max(Math.min(pages - 1, page + 1), 5);
  return [1, ...(start > 2 ? ["gap" as const] : []), ...Array.from({ length: end - start + 1 }, (_, index) => start + index), ...(end < pages - 1 ? ["gap" as const] : []), pages];
}

export type PageItem = { page: number; label: string; text: ReactNode; current: boolean; disabled: boolean };

/** Row count on the left, numbered pages on the right. `renderItem` draws each page as a link or a button. */
export function PageNav({ page, total, size, renderItem }: { page: number; total: number; size: number; renderItem: (item: PageItem) => ReactNode }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const number = (value: number) => value.toLocaleString("th-TH");
  return (
    <nav className="pg" aria-label="เลือกหน้า">
      <span className="pg-info">แสดง {number(total === 0 ? 0 : (page - 1) * size + 1)}–{number(Math.min(page * size, total))} จาก {number(total)} รายการ</span>
      <ul className="pg-list">
        <li>{renderItem({ page: page - 1, label: "หน้าก่อนหน้า", text: "‹", current: false, disabled: page <= 1 })}</li>
        {pageNumbers(page, pages).map((item, index) => (
          <li key={item === "gap" ? `gap-${index}` : item}>
            {item === "gap" ? <span className="pg-gap" aria-hidden="true">…</span> : renderItem({ page: item, label: `หน้า ${item}`, text: number(item), current: item === page, disabled: false })}
          </li>
        ))}
        <li>{renderItem({ page: page + 1, label: "หน้าถัดไป", text: "›", current: false, disabled: page >= pages })}</li>
      </ul>
    </nav>
  );
}

/** Pagination through the URL, for tables that load one page from the database. */
export function Pagination({ page, total, size, href, scroll }: { page: number; total: number; size: number; href: (page: number) => string; scroll?: boolean }) {
  return (
    <PageNav page={page} total={total} size={size} renderItem={(item) => item.disabled
      ? <span className="pg-item" aria-hidden="true">{item.text}</span>
      : <Link className="pg-item" href={href(item.page)} scroll={scroll} aria-label={item.label} aria-current={item.current ? "page" : undefined}>{item.text}</Link>} />
  );
}

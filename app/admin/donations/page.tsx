import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { requireStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { STATUS_LABELS, StatusBadge, type DonationStatus } from "../admin-shell";
import { reviewItemSelect, toReviewItem } from "./review-item";
import { ExportSelectionProvider, RowCheckbox, SelectAllCheckbox } from "./export-selection";
import { ReviewButton, ReviewProvider } from "./review-modal";
import SearchBox from "./search-box";
import { STEP_PAYMENT, STEP_RD } from "./steps";

export const metadata: Metadata = { title: "ตรวจสอบรายการบริจาค | MED e-Donation" };
export const instant = false;

const PAGE_SIZE = 30;
const STATUSES = Object.keys(STATUS_LABELS) as DonationStatus[];
const TAB_STEP: Record<string, string> = { PENDING_SLIP_CHECK: STEP_PAYMENT, WAITING_TREASURY_RD: STEP_RD };
const TAB_HELP: Record<string, string> = {
  PENDING_SLIP_CHECK: `กด “ตรวจสลิป” เพื่อเทียบสลิป ชื่อ และเลขผู้เสียภาษีกับ Book Bank แล้ว${STEP_PAYMENT} จากนั้นเลือกส่งใบอนุโมทนาบัตรทางอีเมล ดาวน์โหลด PDF หรือส่งออก Excel ให้กองคลัง`,
  WAITING_TREASURY_RD: `ติ๊กเลือกรายการ (คนเดียวหรือหลายคน) แล้วส่งออก Excel หรือ PDF ให้กองคลัง เมื่อกองคลังคีย์ข้อมูลเข้าระบบ e-Donation แล้ว กด “${STEP_RD}”`,
  COMPLETED_RD: "รายการที่นำส่งข้อมูลกรมสรรพากรเรียบร้อยแล้ว",
  REJECTED: "รายการที่ตรวจแล้วไม่อนุมัติ พร้อมเหตุผล",
  ALL: "รายการบริจาคทุกสถานะ",
};
const EMAIL_TEXT = { SENT: "ส่งอีเมลแล้ว", FAILED: "ส่งอีเมลไม่สำเร็จ", PENDING: "ยังไม่ส่งอีเมล" } as const;

/** Tabs whose rows can be exported for the finance office (payment confirmed). */
const EXPORT_TABS = ["WAITING_TREASURY_RD", "COMPLETED_RD", "ALL"];
const EXPORT_FILTERS = { "": "ทั้งหมด", pending: "ยังไม่ส่งออก", done: "ส่งออกแล้ว" } as const;
type ExportFilter = keyof typeof EXPORT_FILTERS;

function buildHref(params: { status: string; q: string; page?: number; exp?: ExportFilter }) {
  const search = new URLSearchParams();
  if (params.status !== "PENDING_SLIP_CHECK") search.set("status", params.status);
  if (params.exp) search.set("export", params.exp);
  if (params.q) search.set("q", params.q);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return `/admin/donations${query ? `?${query}` : ""}`;
}

async function DonationList({ searchParams }: { searchParams: PageProps<"/admin/donations">["searchParams"] }) {
  await requireStaff();
  const params = await searchParams;
  const status = typeof params.status === "string" && (params.status === "ALL" || STATUSES.includes(params.status as DonationStatus)) ? params.status : "PENDING_SLIP_CHECK";
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const page = Math.max(1, Math.min(1000, Number(params.page) || 1));
  const showExport = EXPORT_TABS.includes(status);
  const exp: ExportFilter = showExport && (params.export === "pending" || params.export === "done") ? params.export : "";

  const base: Prisma.DonationWhereInput = {
    ...(status !== "ALL" && { verificationStatus: status as DonationStatus }),
    ...(q && { OR: [{ referenceNo: { contains: q } }, { donorName: { contains: q } }, { email: { contains: q.toLowerCase() } }, { certificate: { documentNo: { contains: q } } }] }),
  };
  // "Not exported / exported" only makes sense once the payment is confirmed.
  const confirmed: Prisma.DonationWhereInput = { ...base, verificationStatus: status === "ALL" ? { in: ["WAITING_TREASURY_RD", "COMPLETED_RD"] } : (status as DonationStatus) };
  const where: Prisma.DonationWhereInput = exp ? { ...confirmed, edonationExportStatus: exp === "done" ? "EXPORTED" : "PENDING" } : base;
  const [rows, total, counts, exportCounts] = await Promise.all([
    prisma.donation.findMany({
      where,
      // Oldest first while waiting, so the 2-week deadline is worked in order.
      orderBy: status === "PENDING_SLIP_CHECK" ? { createdAt: "asc" } : { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: reviewItemSelect,
    }),
    prisma.donation.count({ where }),
    prisma.donation.groupBy({ by: ["verificationStatus"], _count: { _all: true } }),
    showExport ? prisma.donation.groupBy({ by: ["edonationExportStatus"], where: confirmed, _count: { _all: true } }) : Promise.resolve([]),
  ]);
  const exportCount = (key: ExportFilter) => {
    const sum = (value: string) => exportCounts.find((row) => row.edonationExportStatus === value)?._count._all ?? 0;
    return key === "done" ? sum("EXPORTED") : key === "pending" ? sum("PENDING") : sum("EXPORTED") + sum("PENDING");
  };
  const items = rows.map(toReviewItem);
  const countFor = (key: string) => key === "ALL" ? counts.reduce((sum, row) => sum + row._count._all, 0) : counts.find((row) => row.verificationStatus === key)?._count._all ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const today = new Date().toISOString().slice(0, 10);

  return (
    // The provider wraps the whole page so its pop-up survives the list emptying after a confirmation.
    <ReviewProvider>
    <main className="admin-main">
      <p className="admin-eyebrow">DONATIONS</p>
      <div className="admin-welcome"><div><h1>ตรวจสอบรายการบริจาค</h1><p>{TAB_HELP[status]}</p></div></div>
      <nav className="admin-tabs" aria-label="กรองตามสถานะ">
        {[...STATUSES, "ALL"].map((key) => (
          <Link key={key} href={buildHref({ status: key, q })} aria-current={status === key ? "page" : undefined}>
            {key === "ALL" ? "ทั้งหมด" : STATUS_LABELS[key as DonationStatus]}
            {TAB_STEP[key] && <small className="admin-tab-step">{TAB_STEP[key]}</small>}
            <span>{countFor(key).toLocaleString("th-TH")}</span>
          </Link>
        ))}
      </nav>
      {typeof params.deleted === "string" && <p className="admin-form-success mg-deleted" role="status">ลบรายการ {params.deleted.slice(0, 40)} แล้ว</p>}
      <SearchBox initial={q} />
      {showExport && (
        <nav className="dx-filter" aria-label="กรองตามการส่งออก">
          <span>ส่งออกให้กองคลัง:</span>
          {(Object.keys(EXPORT_FILTERS) as ExportFilter[]).map((key) => (
            <Link key={key || "all"} href={buildHref({ status, q, exp: key })} aria-current={exp === key ? "page" : undefined} className="ex-chip">
              {EXPORT_FILTERS[key]} ({exportCount(key).toLocaleString("th-TH")})
            </Link>
          ))}
        </nav>
      )}

      {rows.length === 0 ? (
        <p className="admin-empty">{exp === "pending" ? "ไม่มีรายการที่ยังไม่ส่งออก" : q ? "ไม่พบรายการที่ตรงกับคำค้นหา" : status === "PENDING_SLIP_CHECK" ? "ไม่มีสลิปรอตรวจสอบ" : "ยังไม่มีรายการในสถานะนี้"}</p>
      ) : (
        <ExportSelectionProvider exportable={items.filter((item) => item.exportable).map((item) => item.donationId)} exported={items.filter((item) => item.exported).map((item) => item.donationId)}>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col" className="dx-col"><SelectAllCheckbox /></th>
                  <th scope="col">เลขอ้างอิง</th><th scope="col">วัน–เวลาที่โอน</th><th scope="col">ผู้บริจาค</th>
                  <th scope="col" className="admin-num">จำนวนเงิน (บาท)</th><th scope="col">สถานะ</th><th scope="col">ใบอนุโมทนาบัตร</th><th scope="col">ส่งออกกองคลัง</th><th scope="col">ดำเนินการ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const item = items[index];
                  const overdue = row.verificationStatus !== "COMPLETED_RD" && row.verificationStatus !== "REJECTED" && row.edonationSlaDueDate && row.edonationSlaDueDate.toISOString().slice(0, 10) < today;
                  const actionable = row.verificationStatus === "PENDING_SLIP_CHECK" || row.verificationStatus === "WAITING_TREASURY_RD";
                  return (
                    <tr key={row.donationId}>
                      <td className="dx-col">{item.exportable && <RowCheckbox id={row.donationId} label={`${item.donorName} ${row.referenceNo}`} />}</td>
                      <td><strong className="admin-ref">{row.referenceNo}</strong><small>ส่งเมื่อ {item.createdAt}</small></td>
                      <td>{item.transfer}</td>
                      <td>{item.donorName}<small>{row.taxIdMasked}{!row.email && " · ไม่มีอีเมล"}</small><small>{row.studentRecipientName ? `นิสิต: ${row.studentRecipientName}` : "คณะจัดสรร"}</small></td>
                      <td className="admin-num"><strong>{item.amount}</strong></td>
                      <td><StatusBadge status={row.verificationStatus} />{item.possibleDuplicate && <span className="admin-flag">สลิปอาจซ้ำ</span>}{overdue && <span className="admin-flag">เกิน 2 สัปดาห์</span>}</td>
                      <td>
                        {row.certificate ? (
                          <>
                            <span className="admin-mono">{row.certificate.documentNo}</span>
                            <small>{row.email ? EMAIL_TEXT[row.certificate.emailSentStatus] : "ไม่มีอีเมล"}</small>
                            <a className="admin-inline-link" href={`/admin/certificates/${row.donationId}?download=1`} aria-label={`ดาวน์โหลดใบอนุโมทนาบัตร ${row.referenceNo}`}>ดาวน์โหลด PDF</a>
                          </>
                        ) : <span className="admin-muted">—</span>}
                      </td>
                      <td>
                        {!item.exportable ? <span className="admin-muted">—</span>
                          : item.exported ? <><span className="dx-badge dx-badge-done">ส่งออกแล้ว</span>{item.exportedBatch && <small>{item.exportedBatch}</small>}</>
                          : <span className="dx-badge dx-badge-pending">ยังไม่ส่งออก</span>}
                      </td>
                      <td className="admin-row-actions">
                        {actionable && <ReviewButton item={item} />}
                        <Link className={actionable ? "admin-inline-link" : "admin-button admin-button-small admin-button-ghost"} href={`/admin/donations/${row.donationId}`} aria-label={`เปิดรายการ ${row.referenceNo}`}>รายละเอียด</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ExportSelectionProvider>
      )}
      {pages > 1 && (
        <nav className="admin-pager" aria-label="หน้า">
          {page > 1 ? <Link href={buildHref({ status, q, exp, page: page - 1 })}>← ก่อนหน้า</Link> : <span />}
          <span>หน้า {page} / {pages} · {total.toLocaleString("th-TH")} รายการ</span>
          {page < pages ? <Link href={buildHref({ status, q, exp, page: page + 1 })}>ถัดไป →</Link> : <span />}
        </nav>
      )}
    </main>
    </ReviewProvider>
  );
}

export default function DonationsPage(props: PageProps<"/admin/donations">) {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลดรายการ…</main>}>
      <DonationList searchParams={props.searchParams} />
    </Suspense>
  );
}

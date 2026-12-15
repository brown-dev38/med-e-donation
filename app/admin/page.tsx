import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatBaht, StatusBadge } from "./admin-shell";
import { clampPage, Pagination } from "./pagination";
import { reviewItemSelect, toReviewItem } from "./donations/review-item";
import { ReviewButton, ReviewProvider } from "./donations/review-modal";
import { STEP_PAYMENT } from "./donations/steps";
import YearlySection from "./yearly-section";

export const instant = false;

const LATEST_SIZE = 5;

async function AdminDashboard({ searchParams }: { searchParams: PageProps<"/admin">["searchParams"] }) {
  const admin = await requireStaff();
  const params = await searchParams;
  const [donations, pending, waiting, completed, funds, raised, overdue] = await Promise.all([
    prisma.donation.count(),
    prisma.donation.count({ where: { verificationStatus: "PENDING_SLIP_CHECK" } }),
    prisma.donation.count({ where: { verificationStatus: "WAITING_TREASURY_RD" } }),
    prisma.donation.count({ where: { verificationStatus: "COMPLETED_RD" } }),
    prisma.scholarshipFund.count({ where: { isActive: true } }),
    prisma.donation.aggregate({ where: { verificationStatus: { in: ["WAITING_TREASURY_RD", "COMPLETED_RD"] } }, _sum: { amount: true } }),
    prisma.donation.count({ where: { verificationStatus: { in: ["PENDING_SLIP_CHECK", "WAITING_TREASURY_RD"] }, edonationSlaDueDate: { lt: new Date() } } }),
  ]);
  const page = clampPage(params.page, donations, LATEST_SIZE);
  const latest = await prisma.donation.findMany({ orderBy: [{ createdAt: "desc" }, { donationId: "asc" }], skip: (page - 1) * LATEST_SIZE, take: LATEST_SIZE, select: reviewItemSelect });
  const basis = params.by === "calendar" ? "calendar" : "fiscal";
  // Paging the latest donations keeps the chosen year.
  const pageHref = (target: number) => {
    const query = new URLSearchParams({ ...(basis === "calendar" && { by: basis }), ...(typeof params.year === "string" && { year: params.year }), ...(target > 1 && { page: String(target) }) }).toString();
    return `/admin${query ? `?${query}` : ""}`;
  };
  const stats = [
    { label: "รอตรวจสลิป", value: pending, unit: "รายการ", href: "/admin/donations", tone: "warn" },
    { label: "รอยืนยันกองคลัง", value: waiting, unit: "รายการ", href: "/admin/donations?status=WAITING_TREASURY_RD", tone: "info" },
    { label: "นำส่งสรรพากรแล้ว", value: completed, unit: "รายการ", href: "/admin/donations?status=COMPLETED_RD", tone: "ok" },
    { label: "รายการบริจาคทั้งหมด", value: donations, unit: "รายการ", href: "/admin/donations?status=ALL", tone: "plain" },
  ];

  return (
    <ReviewProvider>
    <main className="admin-main db-stack">
      <div className="admin-welcome">
        <div><p className="admin-eyebrow">ADMIN DASHBOARD</p><h1>สวัสดี, {admin.fullName}</h1><p>ภาพรวมกองทุนและรายการบริจาคทุนการศึกษา</p></div>
      </div>
      {pending > 0 && (
        <section className="admin-account admin-pending-callout">
          <div className="admin-account-icon" aria-hidden="true">!</div>
          <div><h2>มีสลิปรอตรวจสอบ {pending.toLocaleString("th-TH")} รายการ</h2><p>ตรวจชื่อ สลิป และเลขผู้เสียภาษีให้ตรงกับ Book Bank แล้วกด{STEP_PAYMENT}</p></div>
          <Link href="/admin/donations" className="admin-button">ไปตรวจสอบ →</Link>
        </section>
      )}
      <div className="admin-stats">
        {stats.map((stat) => (
          <Link key={stat.label} href={stat.href} className={`admin-stat admin-stat-${stat.tone}`}>
            <p>{stat.label}</p>
            <strong>{stat.value.toLocaleString("th-TH")}</strong>
            <span>{stat.unit}</span>
          </Link>
        ))}
      </div>
      <div className="admin-dashboard-grid">
        <section className="admin-panel">
          <div className="admin-panel-head"><h2>ยอดบริจาคที่ตรวจสอบแล้ว (ทุกปี)</h2></div>
          <p className="admin-big-number">{formatBaht(raised._sum.amount ?? 0)} <span>บาท</span></p>
          <p className="admin-hint">รวมรายการที่ยืนยันรับเงินแล้ว · กองทุนที่เปิดรับบริจาค {funds.toLocaleString("th-TH")} กองทุน{funds === 0 && <> — <Link href="/admin/settings" className="admin-inline-link">ตั้งค่ากองทุน</Link></>}</p>
        </section>
        <section className={`admin-panel ${overdue > 0 ? "admin-panel-alert" : ""}`}>
          <div className="admin-panel-head"><h2>กรอบเวลา e-Donation 2 สัปดาห์</h2></div>
          <p className="admin-big-number">{overdue.toLocaleString("th-TH")} <span>รายการเกินกำหนด</span></p>
          <p className="admin-hint">{overdue > 0 ? "มีรายการที่ยังไม่นำส่งสรรพากรเกิน 14 วันนับจากวันโอน" : "ไม่มีรายการเกินกำหนด"}</p>
        </section>
      </div>
      <YearlySection requestedYear={Number(params.year)} basis={basis} />
      <section className="admin-panel" aria-labelledby="latest-title">
        <div className="admin-panel-head"><h2 id="latest-title">รายการบริจาคล่าสุด</h2><Link href="/admin/donations?status=ALL" className="admin-inline-link">ดูทั้งหมด →</Link></div>
        {latest.length === 0 ? <p className="admin-hint">ยังไม่มีรายการบริจาค</p> : (
          <div className="admin-table-wrap">
            <table className="admin-table db-table">
              <thead><tr><th scope="col">เลขอ้างอิง</th><th scope="col">ผู้บริจาค</th><th scope="col">วัตถุประสงค์</th><th scope="col" className="admin-num">จำนวนเงิน (บาท)</th><th scope="col">สถานะ</th><th scope="col" className="db-action">ดำเนินการ</th></tr></thead>
              <tbody>
                {latest.map((row) => {
                  const item = toReviewItem(row);
                  const actionable = row.verificationStatus === "PENDING_SLIP_CHECK" || row.verificationStatus === "WAITING_TREASURY_RD";
                  return (
                    <tr key={row.donationId}>
                      <td><strong className="admin-ref">{row.referenceNo}</strong><small>ส่งเมื่อ {item.createdAt}</small></td>
                      <td>{item.donorName}</td>
                      <td>{item.fundName}</td>
                      <td className="admin-num"><strong>{item.amount}</strong></td>
                      <td><StatusBadge status={row.verificationStatus} /></td>
                      <td className="db-action">{actionable ? <ReviewButton item={item} /> : <Link className="admin-inline-link" href={`/admin/donations/${row.donationId}`}>รายละเอียด</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {donations > 0 && <Pagination page={page} total={donations} size={LATEST_SIZE} scroll={false} href={pageHref} />}
      </section>
    </main>
    </ReviewProvider>
  );
}

export default function AdminPage(props: PageProps<"/admin">) {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลด…</main>}><AdminDashboard searchParams={props.searchParams} /></Suspense>
  );
}

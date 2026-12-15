import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import type { ReactNode } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ROLE_LABELS } from "@/lib/roles";
import { formatThaiDateTime } from "../admin-shell";
import { clampPage, Pagination } from "../pagination";
import { AUDIT_CATEGORIES, auditLabel, describeDetails, isAuditCategory, isWarning, type AuditCategory } from "./audit-format";

export const metadata: Metadata = { title: "ประวัติการใช้งานระบบ | MED e-Donation" };
export const instant = false;

const PAGE_SIZE = 20;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A Bangkok calendar day (yyyy-mm-dd) as the UTC instant it starts at. */
const bangkokDayStart = (day: string, addDays = 0) => new Date(new Date(`${day}T00:00:00+07:00`).getTime() + addDays * 86_400_000);

type Filters = { cat: AuditCategory | ""; user: number | null; from: string; to: string };

function buildHref(filters: Filters, page = 1) {
  const search = new URLSearchParams();
  if (filters.cat) search.set("cat", filters.cat);
  if (filters.user) search.set("user", String(filters.user));
  if (filters.from) search.set("from", filters.from);
  if (filters.to) search.set("to", filters.to);
  if (page > 1) search.set("page", String(page));
  const query = search.toString();
  return `/admin/audit${query ? `?${query}` : ""}`;
}

type Log = { logId: bigint; action: string; targetTable: string; targetId: string; details: Prisma.JsonValue };

/** Names for the records the logs point at, loaded in one query per table. */
async function loadTargets(logs: Log[]) {
  const ids = (table: string, numeric = false) => {
    const values = [...new Set(logs.filter((log) => log.targetTable === table).map((log) => log.targetId))];
    return numeric ? values.map(Number).filter((id) => Number.isInteger(id) && id > 0) : values;
  };
  const [donations, users, funds, students, batches] = await Promise.all([
    prisma.donation.findMany({ where: { donationId: { in: ids("donations") as string[] } }, select: { donationId: true, referenceNo: true } }),
    prisma.adminUser.findMany({ where: { userId: { in: ids("admin_users", true) as number[] } }, select: { userId: true, fullName: true } }),
    prisma.scholarshipFund.findMany({ where: { fundId: { in: ids("scholarship_funds", true) as number[] } }, select: { fundId: true, fundCode: true } }),
    prisma.scholarshipStudent.findMany({ where: { studentId: { in: ids("scholarship_students", true) as number[] } }, select: { studentId: true, fullName: true } }),
    prisma.edonationExportBatch.findMany({ where: { batchId: { in: ids("edonation_export_batches", true) as number[] } }, select: { batchId: true, batchNo: true } }),
  ]);
  const donationRef = new Map(donations.map((row) => [row.donationId, row.referenceNo]));
  const userName = new Map(users.map((row) => [String(row.userId), row.fullName]));
  const fundCode = new Map(funds.map((row) => [String(row.fundId), row.fundCode]));
  const studentName = new Map(students.map((row) => [String(row.studentId), row.fullName]));
  const batchNo = new Map(batches.map((row) => [String(row.batchId), row.batchNo]));

  return function describeTarget(log: Log): ReactNode {
    const gone = (text: string) => <span className="al-gone" title="ถูกลบไปแล้ว">{text} (ลบแล้ว)</span>;
    switch (log.targetTable) {
      case "donations": {
        const ref = donationRef.get(log.targetId);
        if (ref) return <Link className="admin-inline-link" href={`/admin/donations/${log.targetId}`}>{ref}</Link>;
        const details = log.details as { referenceNo?: string } | null;
        return gone(details?.referenceNo ?? "รายการบริจาค");
      }
      case "admin_users": return userName.get(log.targetId) ?? gone("ผู้ใช้งาน");
      case "scholarship_funds": return fundCode.get(log.targetId) ?? gone(`ทุน #${log.targetId}`);
      case "scholarship_students": return log.targetId === "bulk" ? "รายชื่อนิสิต" : studentName.get(log.targetId) ?? gone("นิสิต");
      case "edonation_export_batches": return batchNo.get(log.targetId) ?? gone(`ชุดส่งออก #${log.targetId}`);
      case "payment_settings": return "บัญชีรับเงินรวม";
      case "certificate_settings": return "ใบอนุโมทนาบัตรและอีเมล";
      default: return `${log.targetTable} #${log.targetId}`;
    }
  };
}

async function AuditLogList({ searchParams }: { searchParams: PageProps<"/admin/audit">["searchParams"] }) {
  await requireAdmin();
  const params = await searchParams;
  const filters: Filters = {
    cat: isAuditCategory(params.cat) ? params.cat : "",
    user: Number.isInteger(Number(params.user)) && Number(params.user) > 0 ? Number(params.user) : null,
    from: typeof params.from === "string" && DATE.test(params.from) ? params.from : "",
    to: typeof params.to === "string" && DATE.test(params.to) ? params.to : "",
  };
  const where: Prisma.AuditLogWhereInput = {
    ...(filters.cat && AUDIT_CATEGORIES[filters.cat].where),
    ...(filters.user && { userId: filters.user }),
    ...((filters.from || filters.to) && {
      createdAt: { ...(filters.from && { gte: bangkokDayStart(filters.from) }), ...(filters.to && { lt: bangkokDayStart(filters.to, 1) }) },
    }),
  };
  const total = await prisma.auditLog.count({ where });
  const page = clampPage(params.page, total, PAGE_SIZE);
  const [logs, staff] = await Promise.all([
    // log_id grows with time and is the primary key, so this order needs no extra index.
    prisma.auditLog.findMany({ where, orderBy: { logId: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { user: { select: { fullName: true, role: true } } } }),
    prisma.adminUser.findMany({ orderBy: [{ isActive: "desc" }, { fullName: "asc" }], select: { userId: true, fullName: true, isActive: true } }),
  ]);
  const target = await loadTargets(logs);
  const filtered = !!(filters.cat || filters.user || filters.from || filters.to);

  return (
    <main className="admin-main">
      <p className="admin-eyebrow">AUDIT LOG</p>
      <div className="admin-welcome"><div><h1>ประวัติการใช้งานระบบ</h1><p>บันทึกทุกการกระทำของผู้ใช้งาน เช่น เข้าสู่ระบบ ยืนยันรับเงิน ดูเลขผู้เสียภาษี ส่งออกข้อมูล และแก้ไขการตั้งค่า เรียงจากล่าสุด</p></div></div>

      <nav className="admin-tabs" aria-label="กรองตามประเภท">
        <Link href={buildHref({ ...filters, cat: "" })} aria-current={!filters.cat ? "page" : undefined}>ทั้งหมด</Link>
        {(Object.keys(AUDIT_CATEGORIES) as AuditCategory[]).map((key) => (
          <Link key={key} href={buildHref({ ...filters, cat: key })} aria-current={filters.cat === key ? "page" : undefined}>{AUDIT_CATEGORIES[key].label}</Link>
        ))}
      </nav>

      <Form action="/admin/audit" className="admin-panel al-filters" aria-label="กรองประวัติ">
        {filters.cat && <input type="hidden" name="cat" value={filters.cat} />}
        <div className="admin-field-block">
          <label className="admin-field" htmlFor="al-user">ผู้ดำเนินการ</label>
          <select className="admin-input" id="al-user" name="user" defaultValue={filters.user ?? ""}>
            <option value="">ทุกคน</option>
            {staff.map((user) => <option key={user.userId} value={user.userId}>{user.fullName}{user.isActive ? "" : " (ปิดใช้งาน)"}</option>)}
          </select>
        </div>
        <div className="admin-field-block"><label className="admin-field" htmlFor="al-from">ตั้งแต่วันที่</label><input className="admin-input" id="al-from" name="from" type="date" defaultValue={filters.from} /></div>
        <div className="admin-field-block"><label className="admin-field" htmlFor="al-to">ถึงวันที่</label><input className="admin-input" id="al-to" name="to" type="date" defaultValue={filters.to} /></div>
        <div className="al-filter-actions">
          <button type="submit" className="admin-button">กรอง</button>
          {filtered && <Link href="/admin/audit" className="admin-button admin-button-ghost">ล้างตัวกรอง</Link>}
        </div>
      </Form>

      {logs.length === 0 ? (
        <p className="admin-empty">{filtered ? "ไม่พบประวัติที่ตรงกับตัวกรอง" : "ยังไม่มีประวัติการใช้งาน"}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table al-table">
            <caption className="admin-sr-only">ประวัติการใช้งานระบบ</caption>
            <thead><tr><th scope="col">เวลา</th><th scope="col">ผู้ดำเนินการ</th><th scope="col">การดำเนินการ</th><th scope="col">รายการที่เกี่ยวข้อง</th><th scope="col">รายละเอียด</th><th scope="col">IP</th></tr></thead>
            <tbody>
              {logs.map((log) => {
                const details = describeDetails(log.action, log.details);
                return (
                  <tr key={String(log.logId)} className={isWarning(log.action) ? "al-warn" : undefined}>
                    <td className="admin-nowrap">{formatThaiDateTime(log.createdAt)}</td>
                    <td>{log.user ? <>{log.user.fullName}<small>{ROLE_LABELS[log.user.role]}</small></> : <span className="admin-muted">ระบบ / บัญชีที่ถูกลบ</span>}</td>
                    <td><span className="al-action">{auditLabel(log.action)}</span></td>
                    <td>{target(log)}</td>
                    <td className="al-details">{details || <span className="admin-muted">—</span>}</td>
                    <td className="admin-mono al-ip">{log.ipAddress ?? <span className="admin-muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {total > 0 && <Pagination page={page} total={total} size={PAGE_SIZE} href={(target) => buildHref(filters, target)} />}
    </main>
  );
}

export default function AuditPage(props: PageProps<"/admin/audit">) {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลดประวัติ…</main>}>
      <AuditLogList searchParams={props.searchParams} />
    </Suspense>
  );
}

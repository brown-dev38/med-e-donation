import type { Metadata } from "next";
import { Suspense } from "react";
import { otherSessionsWhere, requireStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { nameInitial } from "@/lib/initial";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/roles";
import { formatThaiDateTime } from "../admin-shell";
import PagedTable from "../paged-table";
import { auditLabel, describeDetails, isWarning } from "../audit/audit-format";
import { PasswordForm, ProfileForm, SignOutOthersButton } from "./account-forms";

export const metadata: Metadata = { title: "บัญชีของฉัน | MED e-Donation" };
export const instant = false;

async function Account() {
  const me = await requireStaff(); // every role manages its own account
  const now = new Date();
  const [user, others, previousLogin, activity] = await Promise.all([
    prisma.adminUser.findUniqueOrThrow({ where: { userId: me.userId }, select: { createdAt: true } }),
    prisma.adminSession.count({ where: { ...(await otherSessionsWhere(me.userId)), expiresAt: { gt: now } } }),
    // The newest login is this one; the one before it is "last time".
    prisma.auditLog.findFirst({ where: { userId: me.userId, action: "ADMIN_LOGIN" }, orderBy: { logId: "desc" }, skip: 1, select: { createdAt: true, ipAddress: true } }),
    prisma.auditLog.findMany({ where: { userId: me.userId }, orderBy: { logId: "desc" }, take: 100, select: { logId: true, action: true, details: true, ipAddress: true, createdAt: true } }),
  ]);

  return (
    <main className="admin-main">
      <p className="admin-eyebrow">MY ACCOUNT</p>
      <div className="admin-welcome"><div><h1>บัญชีของฉัน</h1><p>แก้ไขชื่อ อีเมลที่ใช้เข้าสู่ระบบ และรหัสผ่านของคุณเอง</p></div></div>

      <section className="admin-panel ac-summary" aria-label="สรุปบัญชี">
        <span className="ac-avatar" aria-hidden="true">{nameInitial(me.fullName)}</span>
        <div className="ac-summary-text">
          <strong>{me.fullName}</strong>
          <span>{me.email} · {me.username}</span>
          <span className="ac-role"><span className={`admin-role-badge admin-role-${me.role.toLowerCase()}`}>{ROLE_LABELS[me.role]}</span>{ROLE_DESCRIPTIONS[me.role]}</span>
        </div>
        <dl className="ac-facts">
          <div><dt>เข้าสู่ระบบครั้งก่อน</dt><dd>{previousLogin ? `${formatThaiDateTime(previousLogin.createdAt)}${previousLogin.ipAddress ? ` · ${previousLogin.ipAddress}` : ""}` : "—"}</dd></div>
          <div><dt>สร้างบัญชีเมื่อ</dt><dd>{formatThaiDateTime(user.createdAt)}</dd></div>
        </dl>
      </section>

      <div className="ac-grid">
        <ProfileForm user={{ fullName: me.fullName, email: me.email, username: me.username }} />
        <PasswordForm />
      </div>

      <section className="admin-panel ac-sessions" aria-labelledby="ac-sessions-title">
        <div className="admin-panel-head"><h2 id="ac-sessions-title">อุปกรณ์ที่เข้าสู่ระบบ</h2></div>
        <div className="ac-sessions-row">
          <p>{others > 0 ? <>นอกจากอุปกรณ์นี้ ยังเข้าสู่ระบบอยู่อีก <strong>{others.toLocaleString("th-TH")} เครื่อง</strong> ถ้าไม่ใช่คุณ ให้ออกจากระบบอุปกรณ์อื่นแล้วเปลี่ยนรหัสผ่าน</> : "เข้าสู่ระบบอยู่ที่อุปกรณ์นี้เท่านั้น"}</p>
          <SignOutOthersButton others={others} />
        </div>
        <p className="admin-hint">ระบบจะออกจากระบบให้อัตโนมัติเมื่อครบ 8 ชั่วโมงหลังเข้าสู่ระบบ</p>
      </section>

      <section className="admin-panel" aria-labelledby="ac-activity-title">
        <div className="admin-panel-head"><h2 id="ac-activity-title">การใช้งานล่าสุดของฉัน</h2><span className="admin-hint">ไม่เกิน 100 รายการล่าสุด</span></div>
        {activity.length === 0 ? <p className="admin-empty">ยังไม่มีประวัติ</p> : (
          <PagedTable
            className="al-table"
            head={<tr><th scope="col">เวลา</th><th scope="col">การดำเนินการ</th><th scope="col">รายละเอียด</th><th scope="col">IP</th></tr>}
            rows={activity.map((log) => (
                  <tr key={String(log.logId)} className={isWarning(log.action) ? "al-warn" : undefined}>
                    <td className="admin-nowrap">{formatThaiDateTime(log.createdAt)}</td>
                    <td><span className="al-action">{auditLabel(log.action)}</span></td>
                    <td className="al-details">{describeDetails(log.action, log.details) || <span className="admin-muted">—</span>}</td>
                    <td className="admin-mono al-ip">{log.ipAddress ?? <span className="admin-muted">—</span>}</td>
                  </tr>
                ))}
          />
        )}
      </section>
    </main>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลด…</main>}><Account /></Suspense>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatThaiDateTime, STATUS_LABELS, StatusBadge, type DonationStatus } from "../../admin-shell";
import { reviewItemSelect, toReviewItem } from "../review-item";
import { ReviewButton, ReviewProvider } from "../review-modal";
import { STEP_PAYMENT, STEP_RD } from "../steps";
import MailtoButton from "../mailto-button";
import ManagePanel from "./manage-panel";
import { SendEmail, TaxIdReveal } from "./review-panel";

export const metadata: Metadata = { title: "รายละเอียดรายการบริจาค | MED e-Donation" };
export const instant = false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUDIT_LABELS: Record<string, string> = {
  APPROVE_SLIP: STEP_PAYMENT,
  REJECT_SLIP: "ไม่อนุมัติ",
  VIEW_TAX_ID: "ดูเลขผู้เสียภาษีเต็ม",
  APPROVE_RD_SUBMISSION: STEP_RD,
  SEND_CERTIFICATE_EMAIL: "ส่งอีเมลใบอนุโมทนาบัตร",
  SEND_RD_EMAIL: "ส่งข้อความยืนยันสรรพากร",
  RESEND_CERTIFICATE_EMAIL: "ส่งอีเมลใบอนุโมทนาบัตรอีกครั้ง",
  RESEND_RD_EMAIL: "ส่งอีเมลยืนยันสรรพากรอีกครั้ง",
  DOWNLOAD_CERTIFICATE: "ดาวน์โหลดใบอนุโมทนาบัตร",
  SEND_CERTIFICATE_EMAIL_MANUAL: "ส่งอีเมลใบอนุโมทนาบัตรจากโปรแกรมอีเมล",
  SEND_RD_EMAIL_MANUAL: "ส่งข้อความยืนยันจากโปรแกรมอีเมล",
  CHANGE_STATUS: "ผู้ดูแลเปลี่ยนสถานะ",
};
const EMAIL_STATUS = { SENT: "ส่งแล้ว", FAILED: "ส่งไม่สำเร็จ", PENDING: "ยังไม่ได้ส่ง" } as const;

/** A two-column table of label / value rows. */
function FactTable({ caption, rows }: { caption: string; rows: [string, ReactNode, boolean?][] }) {
  return (
    <table className="admin-table rv-facts">
      <caption className="admin-sr-only">{caption}</caption>
      <tbody>{rows.map(([label, value, strong]) => <tr key={label} className={strong ? "rv-strong" : undefined}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody>
    </table>
  );
}

async function DonationDetail({ params }: { params: PageProps<"/admin/donations/[id]">["params"] }) {
  const staff = await requireStaff();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const donation = await prisma.donation.findUnique({
    where: { donationId: id },
    select: {
      ...reviewItemSelect,
      slipFileHash: true, slipVerifiedAt: true, rdSubmittedAt: true, rejectionReason: true,
      certificate: { select: { documentNo: true, emailSentStatus: true, emailSentAt: true } },
      slipVerifier: { select: { fullName: true } },
      rdSubmitter: { select: { fullName: true } },
    },
  });
  if (!donation) notFound();
  const item = toReviewItem(donation);

  const [duplicates, history] = await Promise.all([
    prisma.donation.findMany({
      where: {
        donationId: { not: donation.donationId },
        OR: [...(donation.slipFileHash ? [{ slipFileHash: donation.slipFileHash }] : []), { transferDate: donation.transferDate, transferTime: donation.transferTime, amount: donation.amount }],
      },
      select: { donationId: true, referenceNo: true, donorName: true, verificationStatus: true, slipFileHash: true },
      take: 10,
    }),
    prisma.auditLog.findMany({ where: { targetTable: "donations", targetId: donation.donationId }, orderBy: { createdAt: "desc" }, take: 30, include: { user: { select: { fullName: true } } } }),
  ]);
  const slipUrl = `/admin/slips/${donation.donationId}`;
  const status = donation.verificationStatus;
  const actionable = status === "PENDING_SLIP_CHECK" || status === "WAITING_TREASURY_RD";
  const certificate = donation.certificate;

  const resultRows: [string, ReactNode, boolean?][] = status === "REJECTED"
    ? [["เหตุผลที่ไม่อนุมัติ", donation.rejectionReason]]
    : [
        [`${STEP_PAYMENT}โดย`, donation.slipVerifier ? `${donation.slipVerifier.fullName}${donation.slipVerifiedAt ? ` · ${formatThaiDateTime(donation.slipVerifiedAt)}` : ""}` : "—"],
        ...(certificate ? [
          ["เลขที่ใบอนุโมทนาบัตร", <>{certificate.documentNo} · <a className="admin-inline-link" href={`/admin/certificates/${donation.donationId}`} target="_blank" rel="noopener noreferrer">เปิด PDF ↗</a> · <a className="admin-inline-link" href={`/admin/certificates/${donation.donationId}?download=1`}>ดาวน์โหลด</a></>, true] as [string, ReactNode, boolean],
          ["อีเมลใบอนุโมทนาบัตร", donation.email ? (
            <>
              <span className={`admin-email admin-email-${certificate.emailSentStatus.toLowerCase()}`}>{EMAIL_STATUS[certificate.emailSentStatus]}</span>
              {certificate.emailSentAt && ` · ${formatThaiDateTime(certificate.emailSentAt)}`}
              <SendEmail donationId={donation.donationId} kind="certificate" label={certificate.emailSentStatus === "SENT" ? "ส่งอีเมลอีกครั้ง" : "ส่งอีเมลใบอนุโมทนาบัตร"} allowRegenerate />
              <MailtoButton donationId={donation.donationId} kind="certificate" />
            </>
          ) : "ผู้บริจาคไม่ได้ระบุอีเมล — ดาวน์โหลด PDF แล้วส่งทางช่องทางอื่น"] as [string, ReactNode],
        ] : []),
        ...(status === "COMPLETED_RD" ? [
          [`${STEP_RD}โดย`, donation.rdSubmitter ? `${donation.rdSubmitter.fullName}${donation.rdSubmittedAt ? ` · ${formatThaiDateTime(donation.rdSubmittedAt)}` : ""}` : "—"] as [string, ReactNode],
          ["ข้อความยืนยันสรรพากร", !donation.needTaxDeduction ? "ไม่ต้องส่ง (ไม่ประสงค์ลดหย่อนภาษี)" : !donation.email ? "ผู้บริจาคไม่ได้ระบุอีเมล" : (
            <>
              {donation.rdConfirmEmailSentAt ? <span className="admin-email admin-email-sent">ส่งแล้ว</span> : <span className="admin-email admin-email-failed">ยังไม่ได้ส่ง</span>}
              <SendEmail donationId={donation.donationId} kind="rd" label={donation.rdConfirmEmailSentAt ? "ส่งอีกครั้ง" : "ส่งข้อความยืนยัน"} />
              <MailtoButton donationId={donation.donationId} kind="rd" />
            </>
          )] as [string, ReactNode],
        ] : []),
      ];

  return (
    <ReviewProvider>
      <main className="admin-main">
        <Link href="/admin/donations" className="admin-back">← กลับรายการบริจาค</Link>
        <div className="admin-welcome admin-detail-title">
          <div><p className="admin-eyebrow">DONATION</p><h1>{donation.referenceNo}</h1><p>ส่งเมื่อ {item.createdAt}{donation.edonationSlaDueDate && ` · ครบกำหนด e-Donation ${donation.edonationSlaDueDate.toLocaleDateString("th-TH", { timeZone: "UTC", dateStyle: "medium" })}`}</p></div>
          <StatusBadge status={status} />
        </div>

        {duplicates.length > 0 && (
          <section className="admin-warning" role="note" aria-labelledby="dup-title">
            <strong id="dup-title">ตรวจสอบเป็นพิเศษ: อาจเป็นสลิปซ้ำ</strong>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th scope="col">เลขอ้างอิง</th><th scope="col">ผู้บริจาค</th><th scope="col">ตรงกันที่</th><th scope="col">สถานะ</th></tr></thead>
                <tbody>{duplicates.map((dup) => (
                  <tr key={dup.donationId}>
                    <td><Link className="admin-inline-link" href={`/admin/donations/${dup.donationId}`}>{dup.referenceNo}</Link></td>
                    <td>{dup.donorName}</td>
                    <td>{dup.slipFileHash === donation.slipFileHash ? "ไฟล์สลิปเดียวกัน" : "วันเวลาและยอดเงินตรงกัน"}</td>
                    <td><StatusBadge status={dup.verificationStatus} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}

        <div className="admin-detail">
          <section className="admin-panel admin-slip" aria-labelledby="slip-title">
            <div className="admin-panel-head"><h2 id="slip-title">สลิปโอนเงิน</h2><a href={slipUrl} target="_blank" rel="noopener noreferrer">เปิดภาพเต็ม ↗</a></div>
            {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated image; must not go through the image optimizer cache */}
            <img src={slipUrl} alt={`สลิปโอนเงินของรายการ ${donation.referenceNo}`} />
          </section>

          <div className="admin-detail-side">
            {actionable && (
              <section className="admin-panel admin-review" aria-labelledby="step-title">
                <div className="admin-panel-head"><h2 id="step-title">{status === "PENDING_SLIP_CHECK" ? `ขั้นตอนถัดไป: ${STEP_PAYMENT}` : `ขั้นตอนถัดไป: ${STEP_RD}`}</h2></div>
                <p className="admin-review-note admin-review-lead">
                  {status === "PENDING_SLIP_CHECK" ? "เปิดหน้าต่างตรวจสลิปเพื่อยืนยันรับเงินหรือไม่อนุมัติ" : "เมื่อกองคลังคีย์ข้อมูลเข้าระบบ e-Donation แล้ว ให้กดยืนยัน"}
                </p>
                <ReviewButton item={item} className="admin-button admin-button-block" />
              </section>
            )}
            <section className="admin-panel" aria-labelledby="compare-title">
              <div className="admin-panel-head"><h2 id="compare-title">ข้อมูลที่ต้องตรงกับสลิปและ Book Bank</h2></div>
              <FactTable caption="ข้อมูลที่ต้องตรงกับสลิปและ Book Bank" rows={[
                ["จำนวนเงิน", `${item.amount} บาท`, true],
                ["วัน–เวลาที่โอน", item.transfer, true],
                ["ชื่อผู้บริจาค", item.donorName],
                ["ประเภท", item.donorType],
                ["เลขประจำตัวผู้เสียภาษี", <TaxIdReveal key="tax" donationId={donation.donationId} masked={donation.taxIdMasked} />],
                ["บัญชีรับเงิน", item.bankAccount || "—"],
              ]} />
            </section>
            <section className="admin-panel" aria-labelledby="donor-title">
              <div className="admin-panel-head"><h2 id="donor-title">รายละเอียดการบริจาค</h2></div>
              <FactTable caption="รายละเอียดการบริจาค" rows={[
                ["วัตถุประสงค์", item.fundName],
                ...(item.studentName ? [["นิสิตผู้รับทุน", item.studentName] as [string, string]] : []),
                ["อีเมล", item.email ?? "ไม่ได้ระบุ"],
                ["โทรศัพท์", item.phone],
                ["ลดหย่อนภาษี e-Donation", item.needTaxDeduction ? "ต้องการ" : "ไม่ต้องการ"],
                ["ส่งออก Excel", item.exported ? "ส่งออกแล้ว" : "ยังไม่ส่งออก"],
              ]} />
            </section>

            {status !== "PENDING_SLIP_CHECK" && (
              <section className="admin-panel" aria-labelledby="result-title">
                <div className="admin-panel-head"><h2 id="result-title">ผลการตรวจสอบ</h2></div>
                <FactTable caption="ผลการตรวจสอบ" rows={resultRows} />
              </section>
            )}

            {staff.role === "ADMIN" && <ManagePanel donationId={donation.donationId} referenceNo={donation.referenceNo} status={status} hasCertificate={!!certificate} />}

            {history.length > 0 && (
              <section className="admin-panel" aria-labelledby="history-title">
                <div className="admin-panel-head"><h2 id="history-title">ประวัติการดำเนินการ</h2></div>
                <table className="admin-table">
                  <thead><tr><th scope="col">การดำเนินการ</th><th scope="col">ผู้ดำเนินการ</th><th scope="col">เวลา</th></tr></thead>
                  <tbody>{history.map((log) => (
                    <tr key={String(log.logId)}><td>{AUDIT_LABELS[log.action] ?? log.action}{log.action === "CHANGE_STATUS" && typeof log.details === "object" && log.details && "reason" in log.details && <small>{STATUS_LABELS[(log.details as { to: DonationStatus }).to]} — {String((log.details as { reason: unknown }).reason)}</small>}</td><td>{log.user?.fullName ?? "ระบบ"}</td><td>{formatThaiDateTime(log.createdAt)}</td></tr>
                  ))}</tbody>
                </table>
              </section>
            )}
          </div>
        </div>
      </main>
    </ReviewProvider>
  );
}

export default function DonationDetailPage(props: PageProps<"/admin/donations/[id]">) {
  return (
    <Suspense fallback={<main className="admin-main" role="status">กำลังโหลดรายการ…</main>}>
      <DonationDetail params={props.params} />
    </Suspense>
  );
}

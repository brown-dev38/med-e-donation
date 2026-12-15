"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { Prisma } from "@/generated/prisma/client";
import { requireStaff } from "@/lib/auth";
import { getCertificateSettings } from "@/lib/certificate-settings";
import { fiscalYearBe, formatDocumentNo } from "@/lib/certificate-number";
import { decryptTaxId } from "@/lib/donor-crypto";
import { emailDraft, generateCertificatePdf, markEmailSentManually, NO_EMAIL, sendCertificateEmail, sendRdConfirmationEmail, type EmailDraft, type EmailResult } from "@/lib/donor-notifications";
import { prisma } from "@/lib/prisma";

export type ReviewState = null | { status: "error"; message: string } | { status: "success"; message: string; documentNo?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALREADY_PROCESSED = "รายการนี้ถูกดำเนินการไปแล้ว กรุณาโหลดหน้าใหม่";

class AlreadyProcessed extends Error {}

async function clientIp() {
  const list = await headers();
  return (list.get("x-forwarded-for")?.split(",")[0] ?? list.get("x-real-ip") ?? "").trim().slice(0, 45) || null;
}

function donationIdFrom(formData: FormData) {
  const id = formData.get("donationId");
  return typeof id === "string" && UUID.test(id) ? id : null;
}

/**
 * Step 1 "ยืนยันรับเงิน": slip, name and tax ID match the bank book. Issues the certificate number and
 * renders the PDF. Nothing is emailed here: the pop-up that follows lets staff email it, download it
 * (donors without email) or export the row to Excel for the finance office.
 */
export async function approveSlip(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const admin = await requireStaff();
  const donationId = donationIdFrom(formData);
  if (!donationId) return { status: "error", message: "ไม่พบรายการบริจาค" };
  const checks = ["checkSlip", "checkName", "checkTaxId"].every((name) => formData.get(name) === "on");
  if (!checks) return { status: "error", message: "กรุณายืนยันการตรวจสอบให้ครบทั้ง 3 ข้อก่อนยืนยันรับเงิน" };
  const ipAddress = await clientIp();

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const documentNo = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const updated = await tx.donation.updateMany({
          where: { donationId, verificationStatus: "PENDING_SLIP_CHECK" },
          data: { verificationStatus: "WAITING_TREASURY_RD", slipVerifiedBy: admin.userId, slipVerifiedAt: now, rejectionReason: null },
        });
        if (updated.count !== 1) throw new AlreadyProcessed();

        // An admin may have moved a confirmed donation back to "รอตรวจสลิป": keep its certificate number.
        const existing = await tx.acknowledgementCertificate.findUnique({ where: { donationId }, select: { documentNo: true } });
        const fiscalYear = fiscalYearBe(now);
        const last = existing ? null : await tx.acknowledgementCertificate.findFirst({ where: { fiscalYearBe: fiscalYear }, orderBy: { runningSeq: "desc" }, select: { runningSeq: true } });
        const runningSeq = (last?.runningSeq ?? 0) + 1;
        const certificate = existing ?? await tx.acknowledgementCertificate.create({
          data: { donationId, fiscalYearBe: fiscalYear, runningSeq, documentNo: formatDocumentNo(fiscalYear, runningSeq), issuedBy: admin.userId, issuedAt: now },
          select: { documentNo: true },
        });
        await tx.adminNotification.updateMany({ where: { donationId, isRead: false }, data: { isRead: true, readBy: admin.userId, readAt: now } });
        await tx.auditLog.create({
          data: { userId: admin.userId, action: "APPROVE_SLIP", targetTable: "donations", targetId: donationId, details: { documentNo: certificate.documentNo, checks: ["slip", "name", "taxId"] }, ipAddress },
        });
        return certificate.documentNo;
      });
      // The confirmation is committed; a PDF problem must not undo it (the download route renders it again).
      await generateCertificatePdf(donationId).catch((error: unknown) => console.error("Certificate PDF generation failed", error instanceof Error ? error.message : "unknown error"));
      refresh();
      return { status: "success", message: `ยืนยันรับเงินแล้ว ออกเลขที่ใบอนุโมทนาบัตร ${documentNo}`, documentNo };
    } catch (error) {
      if (error instanceof AlreadyProcessed) return { status: "error", message: ALREADY_PROCESSED };
      // Two confirmations took the same running number at once; retry with the next number.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 4) continue;
      console.error("Slip approval failed", error instanceof Error ? error.message : "unknown error");
      return { status: "error", message: "ยืนยันไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
    }
  }
  return { status: "error", message: "ยืนยันไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
}

export async function rejectSlip(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const admin = await requireStaff();
  const donationId = donationIdFrom(formData);
  if (!donationId) return { status: "error", message: "ไม่พบรายการบริจาค" };
  const raw = formData.get("reason");
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (reason.length < 5 || reason.length > 1000) return { status: "error", message: "กรุณาระบุเหตุผลที่ไม่อนุมัติ 5–1,000 ตัวอักษร" };
  const ipAddress = await clientIp();
  try {
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.donation.updateMany({ where: { donationId, verificationStatus: "PENDING_SLIP_CHECK" }, data: { verificationStatus: "REJECTED", rejectionReason: reason } });
      if (updated.count !== 1) throw new AlreadyProcessed();
      await tx.adminNotification.updateMany({ where: { donationId, isRead: false }, data: { isRead: true, readBy: admin.userId, readAt: now } });
      await tx.auditLog.create({ data: { userId: admin.userId, action: "REJECT_SLIP", targetTable: "donations", targetId: donationId, details: { reason }, ipAddress } });
    });
  } catch (error) {
    if (error instanceof AlreadyProcessed) return { status: "error", message: ALREADY_PROCESSED };
    console.error("Slip rejection failed", error instanceof Error ? error.message : "unknown error");
    return { status: "error", message: "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
  }
  refresh();
  return { status: "success", message: "บันทึกว่าไม่อนุมัติแล้ว" };
}

/** Shows the full tax ID to compare with the donor's documents. Every view is audited (PDPA). */
export async function revealTaxId(donationId: string): Promise<{ taxId: string } | { error: string }> {
  const admin = await requireStaff();
  if (!UUID.test(donationId)) return { error: "ไม่พบรายการบริจาค" };
  const donation = await prisma.donation.findUnique({ where: { donationId }, select: { taxIdEncrypted: true } });
  if (!donation) return { error: "ไม่พบรายการบริจาค" };
  try {
    const taxId = decryptTaxId(donation.taxIdEncrypted);
    await prisma.auditLog.create({ data: { userId: admin.userId, action: "VIEW_TAX_ID", targetTable: "donations", targetId: donationId, ipAddress: await clientIp() } });
    return { taxId };
  } catch {
    return { error: "ถอดรหัสเลขผู้เสียภาษีไม่ได้ ตรวจสอบ TAX_ID_ENCRYPTION_KEY" };
  }
}

const emailNote = (result: EmailResult) => (result.ok && result.delivery === "outbox" ? " (โหมดทดสอบ: บันทึกไว้ใน storage/outbox)" : "");

/** Step 2 "ยืนยันนำส่งสรรพากร": the finance office keyed the donation into the RD e-Donation system. The pop-up then offers the email. */
export async function approveRdSubmission(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const admin = await requireStaff();
  const donationId = donationIdFrom(formData);
  if (!donationId) return { status: "error", message: "ไม่พบรายการบริจาค" };
  if (formData.get("checkKeyed") !== "on") return { status: "error", message: "กรุณายืนยันว่ากองคลังดำเนินการแล้ว" };
  const ipAddress = await clientIp();
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.donation.updateMany({
        where: { donationId, verificationStatus: "WAITING_TREASURY_RD" },
        data: { verificationStatus: "COMPLETED_RD", rdSubmittedBy: admin.userId, rdSubmittedAt: new Date() },
      });
      if (updated.count !== 1) throw new AlreadyProcessed();
      await tx.auditLog.create({ data: { userId: admin.userId, action: "APPROVE_RD_SUBMISSION", targetTable: "donations", targetId: donationId, ipAddress } });
    });
  } catch (error) {
    if (error instanceof AlreadyProcessed) return { status: "error", message: ALREADY_PROCESSED };
    console.error("RD approval failed", error instanceof Error ? error.message : "unknown error");
    return { status: "error", message: "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
  }
  refresh();
  return { status: "success", message: "ยืนยันนำส่งสรรพากรแล้ว" };
}

/** The server sends (or resends) email 1 (certificate) or email 2 (RD confirmation). Only when automatic sending is turned on. */
export async function sendDonorEmail(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const admin = await requireStaff();
  const donationId = donationIdFrom(formData);
  const kind = formData.get("kind");
  if (!(await getCertificateSettings()).emailAutoSend) return { status: "error", message: "ยังไม่เปิดใช้การส่งอีเมลอัตโนมัติ" };
  if (!donationId || (kind !== "certificate" && kind !== "rd")) return { status: "error", message: "ไม่พบรายการบริจาค" };
  const donation = await prisma.donation.findUnique({ where: { donationId }, select: { verificationStatus: true, email: true, certificate: { select: { certificateId: true } } } });
  if (!donation?.certificate || (kind === "rd" && donation.verificationStatus !== "COMPLETED_RD")) return { status: "error", message: "รายการนี้ยังส่งอีเมลประเภทนี้ไม่ได้" };
  if (!donation.email) return { status: "error", message: NO_EMAIL };
  const result = kind === "certificate" ? await sendCertificateEmail(donationId) : await sendRdConfirmationEmail(donationId);
  await prisma.auditLog.create({ data: { userId: admin.userId, action: kind === "certificate" ? "SEND_CERTIFICATE_EMAIL" : "SEND_RD_EMAIL", targetTable: "donations", targetId: donationId, details: { ok: result.ok }, ipAddress: await clientIp() } });
  refresh();
  return result.ok ? { status: "success", message: `ส่งอีเมลถึง ${donation.email} แล้ว${emailNote(result)}` } : { status: "error", message: result.error };
}

/** Re-renders the certificate PDF with the current settings, keeping its number. */
export async function regenerateCertificate(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const admin = await requireStaff();
  const donationId = donationIdFrom(formData);
  if (!donationId) return { status: "error", message: "ไม่พบรายการบริจาค" };
  try {
    await generateCertificatePdf(donationId);
  } catch (error) {
    console.error("Certificate PDF generation failed", error instanceof Error ? error.message : "unknown error");
    return { status: "error", message: "สร้าง PDF ไม่สำเร็จ" };
  }
  await prisma.auditLog.create({ data: { userId: admin.userId, action: "REGENERATE_CERTIFICATE", targetTable: "donations", targetId: donationId, ipAddress: await clientIp() } });
  return { status: "success", message: "สร้าง PDF ใหม่แล้ว" };
}

/** Recipient, subject and body for the email dialog. */
export async function getEmailDraft(donationId: string, kind: "certificate" | "rd"): Promise<EmailDraft | { error: string }> {
  await requireStaff();
  if (!UUID.test(donationId) || (kind !== "certificate" && kind !== "rd")) return { error: "ไม่พบรายการบริจาค" };
  return emailDraft(donationId, kind).catch(() => ({ error: "ไม่พบรายการบริจาค" }));
}

/** Staff record that they sent the copied email themselves. */
export async function confirmManualEmail(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const admin = await requireStaff();
  const donationId = donationIdFrom(formData);
  const kind = formData.get("kind");
  if (!donationId || (kind !== "certificate" && kind !== "rd")) return { status: "error", message: "ไม่พบรายการบริจาค" };
  const donation = await prisma.donation.findUnique({ where: { donationId }, select: { verificationStatus: true, certificate: { select: { certificateId: true } } } });
  if (!donation?.certificate || (kind === "rd" && donation.verificationStatus !== "COMPLETED_RD")) return { status: "error", message: "รายการนี้ยังส่งอีเมลประเภทนี้ไม่ได้" };
  await markEmailSentManually(donationId, kind);
  await prisma.auditLog.create({ data: { userId: admin.userId, action: kind === "certificate" ? "SEND_CERTIFICATE_EMAIL_MANUAL" : "SEND_RD_EMAIL_MANUAL", targetTable: "donations", targetId: donationId, ipAddress: await clientIp() } });
  refresh();
  return { status: "success", message: "บันทึกว่าส่งอีเมลแล้ว" };
}

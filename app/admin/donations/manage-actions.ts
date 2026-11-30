"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deleteSlip } from "@/lib/slip-storage";
import type { ReviewState } from "./actions";

// ADMIN-only corrections: change a donation's status or delete it. Every change keeps a reason and
// a snapshot in audit_logs, because these bypass the normal review steps.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ["PENDING_SLIP_CHECK", "WAITING_TREASURY_RD", "COMPLETED_RD", "REJECTED"] as const;
type Status = (typeof STATUSES)[number];

async function clientIp() {
  return ((await headers()).get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 45) || null;
}

function readReason(formData: FormData) {
  const raw = formData.get("reason");
  const reason = typeof raw === "string" ? raw.trim() : "";
  return reason.length >= 5 && reason.length <= 1000 ? reason : null;
}

/**
 * Sets the status directly. Side effects keep the record consistent:
 * - "รอตรวจสลิป" clears the review fields; the certificate number is kept and reused when confirmed again;
 * - "รอยืนยันกองคลัง" / "ส่งสรรพากรแล้ว" need an issued certificate (confirm the payment normally first);
 * - "ไม่อนุมัติ" stores the reason as the rejection reason.
 */
export async function changeDonationStatus(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const admin = await requireAdmin();
  const donationId = formData.get("donationId");
  const status = formData.get("status") as Status;
  if (typeof donationId !== "string" || !UUID.test(donationId) || !STATUSES.includes(status)) return { status: "error", message: "ข้อมูลไม่ถูกต้อง" };
  const reason = readReason(formData);
  if (!reason) return { status: "error", message: "กรุณาระบุเหตุผล 5–1,000 ตัวอักษร" };

  const donation = await prisma.donation.findUnique({ where: { donationId }, select: { verificationStatus: true, certificate: { select: { documentNo: true } } } });
  if (!donation) return { status: "error", message: "ไม่พบรายการบริจาค" };
  if (donation.verificationStatus === status) return { status: "error", message: "สถานะเดิมอยู่แล้ว" };
  if ((status === "WAITING_TREASURY_RD" || status === "COMPLETED_RD") && !donation.certificate) {
    return { status: "error", message: "รายการนี้ยังไม่มีใบอนุโมทนาบัตร ให้เปลี่ยนเป็น “รอตรวจสลิป” แล้วกดตรวจสลิปเพื่อยืนยันรับเงินตามปกติ" };
  }
  const now = new Date();
  const data: Prisma.DonationUncheckedUpdateInput =
    status === "PENDING_SLIP_CHECK" ? { verificationStatus: status, slipVerifiedBy: null, slipVerifiedAt: null, rdSubmittedBy: null, rdSubmittedAt: null, rejectionReason: null }
    : status === "WAITING_TREASURY_RD" ? { verificationStatus: status, rdSubmittedBy: null, rdSubmittedAt: null, rejectionReason: null }
    : status === "COMPLETED_RD" ? { verificationStatus: status, rdSubmittedBy: admin.userId, rdSubmittedAt: now, rejectionReason: null }
    : { verificationStatus: status, rejectionReason: reason };

  await prisma.$transaction([
    prisma.donation.update({ where: { donationId }, data }),
    prisma.auditLog.create({ data: { userId: admin.userId, action: "CHANGE_STATUS", targetTable: "donations", targetId: donationId, details: { from: donation.verificationStatus, to: status, reason }, ipAddress: await clientIp() } }),
  ]);
  refresh();
  return { status: "success", message: "เปลี่ยนสถานะแล้ว" };
}

/**
 * Deletes a donation with its certificate, export rows and notifications, then its slip and PDF files.
 * Export batches that contained it are reduced accordingly. The certificate number is not reused.
 * Returns an error message, or the deleted reference number.
 */
async function removeDonation(formData: FormData): Promise<{ error: string } | { referenceNo: string }> {
  const admin = await requireAdmin();
  const donationId = formData.get("donationId");
  if (typeof donationId !== "string" || !UUID.test(donationId)) return { error: "ไม่พบรายการบริจาค" };
  const reason = readReason(formData);
  if (!reason) return { error: "กรุณาระบุเหตุผล 5–1,000 ตัวอักษร" };

  const donation = await prisma.donation.findUnique({
    where: { donationId },
    select: {
      referenceNo: true, donorPrefix: true, donorName: true, amount: true, verificationStatus: true, slipFilePath: true,
      certificate: { select: { documentNo: true, pdfFilePath: true } },
      exportItems: { select: { batchId: true } },
    },
  });
  if (!donation) return { error: "ไม่พบรายการบริจาค (อาจถูกลบไปแล้ว)" };
  if (String(formData.get("confirmReference") ?? "").trim() !== donation.referenceNo) return { error: "เลขอ้างอิงที่พิมพ์ยืนยันไม่ตรงกับรายการ" };

  try {
    await prisma.$transaction(async (tx) => {
      for (const { batchId } of donation.exportItems) {
        await tx.edonationExportBatch.update({ where: { batchId }, data: { totalRecords: { decrement: 1 }, totalAmount: { decrement: donation.amount } } });
      }
      await tx.edonationExportItem.deleteMany({ where: { donationId } });
      await tx.adminNotification.deleteMany({ where: { donationId } });
      await tx.acknowledgementCertificate.deleteMany({ where: { donationId } });
      await tx.donation.delete({ where: { donationId } });
      await tx.auditLog.create({
        data: {
          userId: admin.userId, action: "DELETE_DONATION", targetTable: "donations", targetId: donationId, ipAddress: await clientIp(),
          details: {
            reason, referenceNo: donation.referenceNo, donor: `${donation.donorPrefix} ${donation.donorName}`.trim(), amount: donation.amount.toFixed(2),
            status: donation.verificationStatus, documentNo: donation.certificate?.documentNo ?? null, exportBatches: donation.exportItems.map((item) => item.batchId),
          },
        },
      });
    });
  } catch (error) {
    console.error("Donation delete failed", error instanceof Error ? error.message : "unknown error");
    return { error: "ลบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
  }
  // Files go after the rows, so a failed delete never leaves a record without its slip.
  await deleteSlip(donation.slipFilePath).catch(() => {});
  if (donation.certificate?.pdfFilePath) await deleteSlip(donation.certificate.pdfFilePath).catch(() => {});
  return { referenceNo: donation.referenceNo };
}

/** From the detail page: delete, then go back to the list (the detail page no longer exists). */
export async function deleteDonation(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const result = await removeDonation(formData);
  if ("error" in result) return { status: "error", message: result.error };
  redirect("/admin/donations?deleted=" + encodeURIComponent(result.referenceNo));
}

/** From the list: delete and stay on the same tab, filters and page. */
export async function deleteDonationFromList(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const result = await removeDonation(formData);
  if ("error" in result) return { status: "error", message: result.error };
  refresh();
  return { status: "success", message: `ลบรายการ ${result.referenceNo} แล้ว` };
}

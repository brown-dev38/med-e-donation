import type { Prisma } from "@/generated/prisma/client";
import { formatBaht, formatThaiDateTime, formatTransfer, type DonationStatus } from "../admin-shell";

/** Everything the review modal shows, already formatted, so it can be passed to a client component. */
export type ReviewItem = {
  donationId: string;
  referenceNo: string;
  status: DonationStatus;
  createdAt: string;
  donorName: string;
  donorType: string;
  taxIdMasked: string;
  amount: string;
  transfer: string;
  fundName: string;
  studentName: string | null;
  email: string | null;
  phone: string;
  needTaxDeduction: boolean;
  bankAccount: string;
  documentNo: string | null;
  certificateEmail: "SENT" | "FAILED" | "PENDING" | null;
  rdEmailSent: boolean;
  exported: boolean;
  /** Latest export batch, e.g. "EXP-202611-03 · 29 พ.ย. 2569 14:26". */
  exportedBatch: string | null;
  /** Payment confirmed: can be exported for the finance office. */
  exportable: boolean;
  possibleDuplicate: boolean;
};

export const reviewItemSelect = {
  donationId: true, referenceNo: true, verificationStatus: true, createdAt: true, donorType: true, donorPrefix: true, donorName: true, taxIdMasked: true,
  amount: true, transferDate: true, transferTime: true, studentRecipientName: true, studentRecipientCode: true, email: true, phone: true,
  needTaxDeduction: true, rdConfirmEmailSentAt: true, edonationExportStatus: true, edonationSlaDueDate: true,
  fund: { select: { fundCode: true, fundNameTh: true, bankName: true, bankAccountNo: true } },
  certificate: { select: { documentNo: true, emailSentStatus: true } },
  notifications: { where: { notifyType: "POSSIBLE_DUPLICATE_SLIP" }, select: { notificationId: true }, take: 1 },
  exportItems: { orderBy: { batch: { exportedAt: "desc" } }, take: 1, select: { batch: { select: { batchNo: true, exportedAt: true } } } },
} satisfies Prisma.DonationSelect;

export type ReviewRow = Prisma.DonationGetPayload<{ select: typeof reviewItemSelect }>;

export function toReviewItem(row: ReviewRow): ReviewItem {
  return {
    donationId: row.donationId,
    referenceNo: row.referenceNo,
    status: row.verificationStatus,
    createdAt: formatThaiDateTime(row.createdAt),
    donorName: `${row.donorPrefix} ${row.donorName}`.trim(),
    donorType: row.donorType === "CORPORATE" ? "นิติบุคคล" : "บุคคลธรรมดา",
    taxIdMasked: row.taxIdMasked,
    amount: formatBaht(row.amount),
    transfer: formatTransfer(row.transferDate, row.transferTime),
    fundName: row.fund.fundNameTh,
    studentName: row.studentRecipientName ? `${row.studentRecipientName}${row.studentRecipientCode ? ` (${row.studentRecipientCode})` : ""}` : null,
    email: row.email,
    phone: row.phone,
    needTaxDeduction: row.needTaxDeduction,
    bankAccount: [row.fund.bankName, row.fund.bankAccountNo].filter(Boolean).join(" "),
    documentNo: row.certificate?.documentNo ?? null,
    certificateEmail: row.certificate?.emailSentStatus ?? null,
    rdEmailSent: !!row.rdConfirmEmailSentAt,
    exported: row.edonationExportStatus === "EXPORTED",
    exportedBatch: row.exportItems[0] ? `${row.exportItems[0].batch.batchNo} · ${formatThaiDateTime(row.exportItems[0].batch.exportedAt)}` : null,
    exportable: row.verificationStatus === "WAITING_TREASURY_RD" || row.verificationStatus === "COMPLETED_RD",
    possibleDuplicate: row.notifications.length > 0,
  };
}

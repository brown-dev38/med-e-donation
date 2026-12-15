import "server-only";
import ExcelJS from "exceljs";
import type { Prisma } from "@/generated/prisma/client";
import { tryDecryptTaxId } from "./donor-crypto";
import { prisma } from "./prisma";

// Files for the finance office (กองคลัง), exported from the donation list after the payment is
// confirmed: one donor or several ticked rows. The finance office keys name + 13-digit tax ID into
// the Revenue Department's e-Donation system. Each export is saved as a batch, so the list can show
// which donations were already sent and the same file can be downloaded again.

export const MAX_EXPORT = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Statuses that can be exported: the payment has been confirmed. */
export const EXPORTABLE_STATUSES = ["WAITING_TREASURY_RD", "COMPLETED_RD"] as const;

/** Distinct valid donation IDs from repeated `donationId` form fields. */
export function parseDonationIds(values: unknown[]) {
  return [...new Set(values.filter((id): id is string => typeof id === "string" && UUID.test(id)))].slice(0, MAX_EXPORT);
}

export function exportableWhere(donationIds: string[]): Prisma.DonationWhereInput {
  return { donationId: { in: donationIds }, verificationStatus: { in: [...EXPORTABLE_STATUSES] } };
}

export const EXPORT_ORDER: Prisma.DonationOrderByWithRelationInput[] = [{ transferDate: "asc" }, { transferTime: "asc" }, { referenceNo: "asc" }];

export const STATUS_TEXT: Record<string, string> = { WAITING_TREASURY_RD: "รอยืนยันกองคลัง", COMPLETED_RD: "ส่งสรรพากรแล้ว" };

/**
 * A saved batch with its donations in transfer order and tax IDs decrypted. Callers must audit the download.
 * A tax ID encrypted with an earlier key cannot be read: that row keeps the masked number and is flagged,
 * so one old donation does not make the whole file fail.
 */
export async function loadExportBatch(batchId: number) {
  const batch = await prisma.edonationExportBatch.findUnique({
    where: { batchId },
    include: {
      exporter: { select: { fullName: true } },
      items: { include: { donation: { include: { fund: { select: { fundNameTh: true } }, certificate: { select: { documentNo: true } } } } } },
    },
  });
  if (!batch) return null;
  const donations = batch.items.map((item) => item.donation).sort((a, b) =>
    a.transferDate.getTime() - b.transferDate.getTime() || a.transferTime.getTime() - b.transferTime.getTime() || a.referenceNo.localeCompare(b.referenceNo));
  const rows = donations.map((donation, index) => {
    const taxId = tryDecryptTaxId(donation.taxIdEncrypted);
    return {
      no: index + 1,
      taxId: taxId ?? donation.taxIdMasked,
      taxIdUnreadable: taxId === null,
      donorType: donation.donorType === "CORPORATE" ? "นิติบุคคล" : "บุคคลธรรมดา",
      prefix: donation.donorPrefix,
      name: donation.donorName,
      amount: Number(donation.amount.toString()),
      transferDate: donation.transferDate,
      transferTime: donation.transferTime.toISOString().slice(11, 16),
      documentNo: donation.certificate?.documentNo ?? "",
      referenceNo: donation.referenceNo,
      fund: donation.fund.fundNameTh,
      student: donation.studentRecipientName ?? "",
      phone: donation.phone,
      email: donation.email ?? "",
      taxDeduction: donation.needTaxDeduction ? "ต้องการ" : "ไม่ต้องการ",
      dueDate: donation.edonationSlaDueDate,
      status: STATUS_TEXT[donation.verificationStatus] ?? donation.verificationStatus,
    };
  });
  return { batch, rows, unreadable: rows.filter((row) => row.taxIdUnreadable).length };
}

export type ExportBatch = NonNullable<Awaited<ReturnType<typeof loadExportBatch>>>;

const COLUMNS: { header: string; key: keyof ExportBatch["rows"][number]; width: number; numFmt?: string }[] = [
  { header: "ลำดับ", key: "no", width: 7 },
  { header: "เลขประจำตัวผู้เสียภาษี 13 หลัก", key: "taxId", width: 20 },
  { header: "ประเภทผู้บริจาค", key: "donorType", width: 14 },
  { header: "คำนำหน้า", key: "prefix", width: 12 },
  { header: "ชื่อ–นามสกุล / ชื่อนิติบุคคล", key: "name", width: 32 },
  { header: "จำนวนเงินบริจาค (บาท)", key: "amount", width: 18, numFmt: "#,##0.00" },
  { header: "วันที่โอน", key: "transferDate", width: 13, numFmt: "dd/mm/yyyy" },
  { header: "เวลาที่โอน", key: "transferTime", width: 10 },
  { header: "ประสงค์ลดหย่อนภาษี", key: "taxDeduction", width: 14 },
  { header: "เลขที่ใบอนุโมทนาบัตร", key: "documentNo", width: 18 },
  { header: "เลขอ้างอิงรายการ", key: "referenceNo", width: 22 },
  { header: "วัตถุประสงค์การบริจาค", key: "fund", width: 40 },
  { header: "ชื่อนิสิตผู้รับทุน", key: "student", width: 24 },
  { header: "เบอร์โทรศัพท์", key: "phone", width: 14 },
  { header: "อีเมล", key: "email", width: 28 },
  { header: "ครบกำหนด 2 สัปดาห์", key: "dueDate", width: 16, numFmt: "dd/mm/yyyy" },
  { header: "สถานะ", key: "status", width: 18 },
];

/** Shown in both files when some tax IDs are only available masked. */
export const unreadableNote = (count: number) => `คำเตือน: มี ${count} รายการที่ระบบอ่านเลขผู้เสียภาษีเต็มไม่ได้ (แสดงแบบปกปิดและเน้นสีแดง) ต้องขอเลขจากผู้บริจาคก่อนคีย์ e-Donation`;

export async function buildExportWorkbook({ batch, rows, unreadable }: ExportBatch) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MED UP e-Donation";
  workbook.created = batch.exportedAt;
  const sheet = workbook.addWorksheet("e-Donation", { views: [{ state: "frozen", ySplit: 4 }] });

  sheet.mergeCells(1, 1, 1, COLUMNS.length);
  sheet.getCell(1, 1).value = `ข้อมูลผู้บริจาคสำหรับกองคลัง / ระบบ e-Donation — ชุด ${batch.batchNo}`;
  sheet.getCell(1, 1).font = { bold: true, size: 14 };
  sheet.mergeCells(2, 1, 2, COLUMNS.length);
  sheet.getCell(2, 1).value = `คณะแพทยศาสตร์ มหาวิทยาลัยพะเยา · ส่งออกโดย ${batch.exporter.fullName} · ${batch.exportedAt.toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })} · ${batch.totalRecords} รายการ`;
  sheet.getCell(2, 1).font = { color: { argb: "FF5E6E62" } };

  if (unreadable > 0) {
    sheet.mergeCells(3, 1, 3, COLUMNS.length);
    sheet.getCell(3, 1).value = unreadableNote(unreadable);
    sheet.getCell(3, 1).font = { bold: true, color: { argb: "FFB8432A" } };
  }

  const headerRow = sheet.getRow(4);
  COLUMNS.forEach((column, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = column.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF32745B" } };
    cell.alignment = { vertical: "middle", wrapText: true };
    sheet.getColumn(index + 1).width = column.width;
  });
  headerRow.height = 30;

  rows.forEach((values, index) => {
    const row = sheet.getRow(5 + index);
    COLUMNS.forEach((column, columnIndex) => {
      const cell = row.getCell(columnIndex + 1);
      cell.value = (values[column.key] ?? null) as ExcelJS.CellValue;
      if (column.numFmt) cell.numFmt = column.numFmt;
      // Keep IDs and phone numbers as text so Excel does not drop leading zeros or use scientific notation.
      if (column.key === "taxId" || column.key === "phone") cell.numFmt = "@";
      if (column.key === "taxId" && values.taxIdUnreadable) {
        cell.font = { bold: true, color: { argb: "FFB8432A" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFBE6E1" } };
      }
    });
  });

  const amountColumn = COLUMNS.findIndex((column) => column.key === "amount") + 1;
  const totalRow = sheet.getRow(5 + rows.length);
  totalRow.getCell(amountColumn - 1).value = "รวม";
  totalRow.getCell(amountColumn).value = Number(batch.totalAmount.toString());
  totalRow.getCell(amountColumn).numFmt = "#,##0.00";
  totalRow.font = { bold: true };
  sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rows.length, column: COLUMNS.length } };

  return { buffer: Buffer.from(await workbook.xlsx.writeBuffer()), fileName: `e-donation-${batch.batchNo}.xlsx` };
}

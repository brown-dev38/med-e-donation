"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { Prisma } from "@/generated/prisma/client";
import { requireStaff } from "@/lib/auth";
import { bangkokNow } from "@/lib/donation-form";
import { EXPORT_ORDER, exportableWhere, MAX_EXPORT, parseDonationIds } from "@/lib/edonation-export";
import { prisma } from "@/lib/prisma";

export type ExportState = null | { status: "error"; message: string } | { status: "success"; batchId: number; batchNo: string; count: number; reexported: number };

/**
 * Saves the chosen donations (one or many, payment confirmed) as an export batch and marks them
 * EXPORTED. The browser then downloads the batch as Excel or PDF. Donations exported before may be
 * exported again; the result says how many.
 */
export async function exportDonations(_previous: ExportState, formData: FormData): Promise<ExportState> {
  const admin = await requireStaff();
  const donationIds = parseDonationIds(formData.getAll("donationId"));
  if (donationIds.length === 0) return { status: "error", message: "กรุณาเลือกรายการที่จะส่งออก" };
  const ipAddress = ((await headers()).get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 45) || null;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const batch = await prisma.$transaction(async (tx) => {
        const rows = await tx.donation.findMany({ where: exportableWhere(donationIds), orderBy: EXPORT_ORDER, select: { donationId: true, amount: true, transferDate: true, edonationExportStatus: true } });
        if (rows.length === 0) return null;
        const month = bangkokNow().date.slice(0, 7).replace("-", "");
        const prefix = `EXP-${month}-`;
        const existing = await tx.edonationExportBatch.findMany({ where: { batchNo: { startsWith: prefix } }, select: { batchNo: true } });
        const seq = existing.reduce((max, row) => Math.max(max, Number(row.batchNo.slice(prefix.length)) || 0), 0) + 1;
        const total = rows.reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0));
        const reexported = rows.filter((row) => row.edonationExportStatus === "EXPORTED").length;
        const created = await tx.edonationExportBatch.create({
          data: {
            batchNo: `${prefix}${String(seq).padStart(2, "0")}`,
            dateFrom: rows[0].transferDate,
            dateTo: rows[rows.length - 1].transferDate,
            totalRecords: rows.length,
            totalAmount: total,
            exportedBy: admin.userId,
            remarks: reexported > 0 ? `รวมรายการที่เคยส่งออกแล้ว ${reexported} รายการ` : null,
          },
        });
        await tx.edonationExportItem.createMany({ data: rows.map((row) => ({ batchId: created.batchId, donationId: row.donationId })) });
        await tx.donation.updateMany({ where: { donationId: { in: rows.map((row) => row.donationId) } }, data: { edonationExportStatus: "EXPORTED" } });
        await tx.auditLog.create({
          data: {
            userId: admin.userId, action: "EXPORT_EXCEL_EDONATION", targetTable: "edonation_export_batches", targetId: String(created.batchId),
            details: { batchNo: created.batchNo, records: rows.length, reexported, totalAmount: total.toFixed(2) }, ipAddress,
          },
        });
        return { ...created, reexported };
      });
      if (!batch) return { status: "error", message: "รายการที่เลือกยังไม่ได้ยืนยันรับเงิน จึงส่งออกไม่ได้" };
      refresh();
      return { status: "success", batchId: batch.batchId, batchNo: batch.batchNo, count: batch.totalRecords, reexported: batch.reexported };
    } catch (error) {
      // Two exports took the same batch number at once; retry with the next one.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 4) continue;
      console.error("Export failed", error instanceof Error ? error.message : "unknown error");
      return { status: "error", message: "สร้างไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
    }
  }
  return { status: "error", message: `สร้างไฟล์ไม่สำเร็จ (เลือกได้ไม่เกิน ${MAX_EXPORT.toLocaleString("th-TH")} รายการ)` };
}
